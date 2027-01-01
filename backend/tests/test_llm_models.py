"""The list of models in the settings: what a service offers, asked from the service itself."""

from __future__ import annotations

import httpx
import pytest

from openterm.errors import DataError
from openterm.llm.client import Gateway, plan
from openterm.llm.client import model_rows as all_rows


def model_rows(provider, body):
    return [{k: m[k] for k in ("id", "name", "free")} for m in all_rows(provider, body)]


def test_a_row_says_what_it_costs_and_whether_it_reads_pictures():
    body = {"data": [{"id": "a/one", "pricing": {"prompt": "0.0000005", "completion": "0.000002"}, "supported_parameters": ["tools"],
                      "architecture": {"input_modalities": ["text", "image"]}},
                     {"id": "a/router", "pricing": {"prompt": "-1", "completion": "-1"}, "supported_parameters": ["tools"]}]}
    one, router = all_rows("openrouter", body)
    assert (round(one["input"], 6), round(one["output"], 6), one["sees"]) == (0.5, 2.0, True)
    assert (router["input"], router["output"], router["sees"]) == (None, None, None)
    # Another service gives no prices: only the owner's own count, and no price is never shown as free.
    gpt = {"data": [{"id": "gpt-x", "pricing": {"prompt": "1", "completion": "1"}}]}
    assert all_rows("openai", gpt)[0]["input"] is None and all_rows("openai", gpt)[0]["free"] is False
    assert all_rows("openai", gpt, {"gpt-x": {"input": 1, "output": 4}})[0]["output"] == 4.0
    assert all_rows("mistral", {"data": [{"id": "m", "capabilities": {"vision": False}}]})[0]["sees"] is False


def test_every_service_has_a_plan():
    assert (plan("ollama"), plan("opencodego"), plan("openrouter"), plan("openai")) == ("local", "subscription", "key", "key")


def test_only_chat_models_with_tools_are_listed_and_free_ones_are_marked():
    body = {"data": [{"id": "b/two:free", "name": "Two", "supported_parameters": ["tools"]}, {"id": "a/one", "name": "One", "supported_parameters": ["tools"]},
                     {"id": "c/no-tools", "name": "Plain", "supported_parameters": []}, {"id": "d/embed-3", "name": "Vectors", "supported_parameters": ["tools"]}]}
    assert model_rows("openrouter", body) == [{"id": "a/one", "name": "One", "free": False}, {"id": "b/two:free", "name": "Two", "free": True}]


def test_every_shape_the_services_use_is_read():
    assert model_rows("gemini", {"data": [{"id": "models/gemini-x"}]}) == [{"id": "gemini-x", "name": "gemini-x", "free": False}]
    assert model_rows("together", [{"id": "org/m", "display_name": "M"}])[0]["name"] == "M"
    assert model_rows("ollama", {"models": [{"name": "llama3:8b"}]}) == [{"id": "llama3:8b", "name": "llama3:8b", "free": True}]
    assert model_rows("openai", {"data": [{"id": "bad id; drop"}, 3]}) == [] == model_rows("openai", "nonsense")


async def test_no_key_a_refusal_and_a_dead_service_say_so():
    answers = {"api.groq.com": httpx.Response(401, text="bad key gsk_secret"), "127.0.0.1": httpx.ConnectError("no")}
    seen = []

    def handler(req):
        seen.append(req)
        a = answers[req.url.host]
        if isinstance(a, Exception):
            raise a
        return a

    values = {"groq": {"GROQ_API_KEY": "gsk_secret"}}
    keys = type("Keys", (), {"get": staticmethod(values.get)})()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
        g = Gateway(keys, http, None)
        with pytest.raises(DataError) as e:
            await g.models("openai")
        assert e.value.kind == "key_required" and not seen
        with pytest.raises(DataError, match="GROQ ANSWERED HTTP 401") as e:
            await g.models("groq")
        assert "secret" not in str(e.value)
        with pytest.raises(DataError, match="OLLAMA GAVE NO MODEL LIST"):
            await g.models("ollama")
        with pytest.raises(DataError) as e:
            await g.models("made-up")
        assert e.value.kind == "bad_request"
