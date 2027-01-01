"""LLM gateway: one `chat()` over OpenRouter, OpenAI, Ollama (OpenAI-compatible) and Anthropic (Messages API).

Every call checks the key (KEY REQUIRED), the price and the daily spend cap before any network call, then streams
`Event`s and adds the real cost to today's spend. Prompts and outputs are never logged; error text is redacted.
"""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import AsyncIterator

import aiosqlite
import httpx
import orjson

from .. import keys as keystore
from ..errors import DataError
from ..redact import redact
from . import anthropic, openai_compat, spend
from .events import Event
from .sse import SSEParser

KEYED = (*openai_compat.HOSTED[:2], "anthropic", *openai_compat.HOSTED[2:])  # keeps the old order, new ones after
PROVIDERS = (*KEYED, "ollama")
OLLAMA = "http://127.0.0.1:11434"
TIMEOUT = httpx.Timeout(60.0, connect=5.0)  # read: 60 s between chunks
MODELS_TTL = 3600.0
# Providers paid by a flat subscription, not per token: a call costs US$0, so they count as priced at 0/0 and the daily
# spend cap never refuses them for "PRICE UNKNOWN" (owner decision 2026-11-07, after a real OpenCode Go run was refused).
# A price set in config.yaml llm.prices still wins, e.g. to make SWARM's estimate show a notional cost.
FLAT_FEE = ("opencodego",)
OLLAMA_TTL = 10.0


def _clean(ev: Event) -> Event:
    """A provider's own error text (it can echo the key it was sent) goes through redact() like every other error text."""
    if ev.type == "error":
        ev.text = redact(ev.text)
    return ev


# Words in the names of models that do not chat (they make speech, pictures or vectors). The user can still type any name.
NOT_CHAT = re.compile(r"embed|whisper|tts|dall-e|moderation|transcri|realtime|image|audio|imagen|veo|rerank|guard", re.IGNORECASE)
MODEL_ID = re.compile(r"^[A-Za-z0-9._:/-]{1,80}$")  # what the setting accepts (settings_store.py)


def plan(provider: str) -> str:
    """How a service is paid: "local" (Ollama, nothing to pay), "subscription" (a flat fee) or "key" (every call costs)."""
    return "local" if provider == "ollama" else "subscription" if provider in FLAT_FEE else "key"


def _listed_price(m: dict) -> tuple[float | None, float | None]:
    """US$ per million tokens (in, out) from OpenRouter's list; None when it gives none (-1 marks a router: its price depends on its pick)."""
    p = m.get("pricing")
    try:
        inp, outp = float(p["prompt"]) * 1e6, float(p["completion"]) * 1e6
    except (KeyError, TypeError, ValueError):
        return None, None
    return (inp, outp) if inp >= 0 and outp >= 0 else (None, None)


def _sees(m: dict) -> bool | None:
    """Can it read a picture? None = the service does not say."""
    if isinstance(kinds := (m.get("architecture") or {}).get("input_modalities") if isinstance(m.get("architecture"), dict) else None, list):
        return "image" in kinds
    can = m.get("capabilities")
    return can["vision"] if isinstance(can, dict) and isinstance(can.get("vision"), bool) else None


def model_rows(provider: str, body: object, prices: dict | None = None) -> list[dict]:
    """A service's own model list as [{id, name, free, input, output, sees}]; input and output are US$ per million tokens, None = not known.
    `prices` are the owner's own for this service (config.yaml), which win. OpenRouter also says which models can use tools: the AI screen needs them."""
    rows = body if isinstance(body, list) else (body.get("data") or body.get("models") or []) if isinstance(body, dict) else []
    out = []
    for m in rows:
        if not isinstance(m, dict):
            continue
        mid = str(m.get("id") or m.get("name") or "").removeprefix("models/")
        if not MODEL_ID.match(mid) or NOT_CHAT.search(mid):
            continue
        if provider == "openrouter" and "tools" not in (m.get("supported_parameters") or []):
            continue
        own = (prices or {}).get(mid)
        inp, outp = (float(own.get("input", 0.0)), float(own.get("output", 0.0))) if own is not None else \
            _listed_price(m) if provider == "openrouter" else (None, None)
        out.append({"id": mid, "name": str(m.get("display_name") or m.get("name") or mid).removeprefix("models/")[:80],
                    "free": provider == "ollama" or (provider == "openrouter" and mid.endswith(":free")),
                    "input": inp, "output": outp, "sees": _sees(m)})
    return sorted(out, key=lambda x: x["name"].lower())


class Gateway:
    def __init__(self, keys: keystore.KeyStore, http: httpx.AsyncClient, db: aiosqlite.Connection,
                 config: dict | None = None):
        config = config or {}
        self.keys = keys
        self.http = http
        self.db = db
        self.prices: dict = config.get("prices") or {}
        self.ollama = str(config.get("ollama_url") or OLLAMA).rstrip("/")
        self._or_prices: dict[str, dict] = {}
        self._or_at = 0.0
        self._ollama: tuple[float, str, str | None] = (0.0, "DOWN", None)
        self._reserved = 0.0  # US$ the calls still streaming may yet cost (see `chat`, audit C-12)

    # --- prices ---
    async def _openrouter_prices(self) -> dict[str, dict]:
        if time.monotonic() - self._or_at < MODELS_TTL and self._or_prices:
            return self._or_prices
        try:
            r = await self.http.get("https://openrouter.ai/api/v1/models", timeout=10.0)
            r.raise_for_status()
            out = {}
            for m in r.json().get("data") or []:
                p = m.get("pricing") or {}
                try:
                    inp, outp = float(p["prompt"]), float(p["completion"])
                except (KeyError, TypeError, ValueError):
                    continue
                if inp >= 0 and outp >= 0:  # -1 marks a router whose price depends on the model it picks
                    out[m.get("id")] = {"input": inp * 1e6, "output": outp * 1e6}
            self._or_prices, self._or_at = out, time.monotonic()
        except (httpx.HTTPError, ValueError):
            pass  # keep the last list; an unknown model is then refused under the cap
        return self._or_prices

    async def price(self, provider: str, model: str) -> dict | None:
        """US$ per million tokens {input, output}; None = unknown. Ollama is local and free; FLAT_FEE providers cost 0 per call."""
        if provider == "ollama":
            return {"input": 0.0, "output": 0.0}
        if model.endswith(":free") and provider == "openrouter":
            return {"input": 0.0, "output": 0.0}
        if (p := (self.prices.get(provider) or {}).get(model)) is not None:
            return {"input": float(p.get("input", 0.0)), "output": float(p.get("output", 0.0))}
        if provider in FLAT_FEE:
            return {"input": 0.0, "output": 0.0}
        if provider == "openrouter":
            return (await self._openrouter_prices()).get(model)
        return None

    # --- what a service offers ---
    async def models(self, provider: str) -> list[dict]:
        """The chat models a service offers right now, asked from the service itself (see `model_rows`). Raises DataError with the reason."""
        if provider not in PROVIDERS:
            raise DataError("bad_request", f"UNKNOWN LLM PROVIDER {provider.upper()[:20]}")
        if provider == "ollama":
            url, headers = f"{self.ollama}/api/tags", {}
        elif provider == "openrouter":  # this list is public, so it can be read before there is a key
            url, headers = "https://openrouter.ai/api/v1/models", {}
        else:
            values = await asyncio.to_thread(self.keys.get, provider)
            if values is None:
                raise DataError("key_required", f"KEY REQUIRED: set {keystore.KEY_SPECS[provider].fields[0]} in APIKEYS")
            _method, url, _params, headers, _body = keystore.TESTS[provider](values)  # the key test of these services reads the same list
        try:
            r = await self.http.get(url, headers=headers, params={"limit": 1000} if provider == "anthropic" else None, timeout=10.0)
            r.raise_for_status()
            return model_rows(provider, r.json(), self.prices.get(provider))
        except httpx.HTTPStatusError as e:
            raise DataError("unavailable", f"{provider.upper()} ANSWERED HTTP {e.response.status_code}") from None
        except (httpx.HTTPError, ValueError) as e:
            raise DataError("unavailable", f"{provider.upper()} GAVE NO MODEL LIST ({type(e).__name__})") from None

    # --- chat ---
    async def chat(self, messages: list[dict], model: str, provider: str = "openrouter", tools: list[dict] | None = None,
                   max_tokens: int = 1024, temperature: float | None = None) -> AsyncIterator[Event]:
        if provider not in PROVIDERS:
            yield Event("error", kind="provider", text=f"UNKNOWN LLM PROVIDER {provider.upper()}")
            return
        key = None
        if provider in KEYED:
            values = await asyncio.to_thread(self.keys.get, provider)
            if values is None:
                label = keystore.KEY_SPECS[provider].label
                yield Event("error", kind="key_required", text=f"KEY REQUIRED: set {label} in APIKEYS")
                return
            key = next(iter(values.values()))
        local = provider == "ollama"
        price = await self.price(provider, model)
        spent, cap = await spend.today(self.db), await spend.get_cap(self.db)
        # The prompt counts too (audit C-12): ~3 characters a token over-estimates on purpose, a cap should err on the safe side.
        prompt_tokens = len(orjson.dumps([messages, tools])) // 3
        if refusal := spend.check(spent, cap, max_tokens, price, local, self._reserved, prompt_tokens):
            yield Event("error", kind="spend_cap" if refusal == "SPEND CAP REACHED" else "price_unknown",
                        text=f"{refusal}: US${spent:.2f} of US${cap:.2f} today" if refusal == "SPEND CAP REACHED"
                        else f"{refusal}: {provider}/{model} has no price in config.yaml llm.prices")
            return
        # Reserve this call's worst case until it ends, so a call that starts while this one streams sees it. Nothing awaits
        # between the check above and this line, so two calls cannot both pass on the same numbers.
        reserve = 0.0 if local or price is None else spend.worst_case(max_tokens, price, prompt_tokens)
        self._reserved += reserve

        charged = streaming = False
        try:
            if provider == "anthropic":
                url, headers, body = anthropic.request(key, messages, model, tools, max_tokens, temperature)
                stream = anthropic.AnthropicStream()
            else:
                url, headers, body = openai_compat.request(provider, key, messages, model, tools, max_tokens, temperature,
                                                           base=f"{self.ollama}/v1" if local else None)
                stream = openai_compat.OpenAIStream()

            async with self.http.stream("POST", url, headers=headers, json=body, timeout=TIMEOUT) as r:
                if r.status_code != 200:
                    text = (await r.aread()).decode("utf-8", errors="replace")
                    state = keystore.classify(r.status_code, text)
                    yield Event("error", kind={"INVALID": "invalid", "QUOTA": "quota"}.get(state, "provider"),
                                text=redact(f"{provider.upper()} HTTP {r.status_code}: {text[:200]}"))
                    return
                streaming = True
                parser = SSEParser()
                async for chunk in r.aiter_bytes():
                    for payload in parser.feed(chunk):
                        for ev in stream.feed(payload):
                            if ev.type == "usage":
                                ev = await self._charge(ev, price)
                                charged = True
                            yield _clean(ev)
                for payload in parser.close():
                    for ev in stream.feed(payload):
                        yield _clean(ev)
            for ev in stream.finish():
                if ev.type == "usage" and not charged:
                    ev = await self._charge(ev, price)
                    charged = True
                yield _clean(ev)
        except httpx.HTTPError as e:
            yield Event("error", kind="provider", text=f"{provider.upper()} {type(e).__name__}")
        finally:
            if streaming and not charged and not local and price is not None:
                # No usage arrived (cut off or stopped early): charge the worst case so the cap holds.
                await spend.add(self.db, max_tokens * price["output"] / 1e6)
            self._reserved = max(0.0, self._reserved - reserve)  # the real cost is in the day's spend now

    async def _charge(self, ev: Event, price: dict | None) -> Event:
        if ev.cost is None and price is not None:
            ev.cost = spend.cost(ev.prompt_tokens, ev.completion_tokens, price)
        await spend.add(self.db, ev.cost or 0.0)
        return ev

    # --- health ---
    async def ollama_status(self) -> tuple[str, str | None]:
        at, state, detail = self._ollama
        if time.monotonic() - at < OLLAMA_TTL:
            return state, detail
        try:
            r = await self.http.get(f"{self.ollama}/api/tags", timeout=0.3)
            r.raise_for_status()
            n = len(r.json().get("models") or [])
            state, detail = "OK", f"{n} MODEL{'S' if n != 1 else ''} AT {self.ollama}"
        except (httpx.HTTPError, ValueError):
            state, detail = "DOWN", f"NOTHING ANSWERS AT {self.ollama} (start Ollama to use local models)"
        self._ollama = (time.monotonic(), state, detail)
        return state, detail

    async def spend_status(self) -> dict:
        return {"today": round(await spend.today(self.db), 6), "cap": await spend.get_cap(self.db)}

    async def health(self) -> dict:
        rows = []
        for name in KEYED:
            st = await asyncio.to_thread(self.keys.status, name)
            rows.append({"name": name, "state": st["state"] if st["present"] else "KEY REQUIRED",
                         "detail": st["detail"] if st["present"] else
                         f"Set {keystore.KEY_SPECS[name].label} in APIKEYS"})
        state, detail = await self.ollama_status()
        rows.append({"name": "ollama", "state": state, "detail": detail})
        return {"providers": rows, "spend": await self.spend_status()}
