/** Which AI answers: the service, its key, the model (from the service's own list), the daily limit and what it may do. */
import { useState, type FormEvent } from "react";
import type { ApiError } from "../../net/core";
import { keysApi } from "../../net/keysApi";
import { parseCap } from "../../functions/spendCap";
import { AI_MODEL_CHOICES, AI_PROVIDERS, AI_VISION_CHOICES, AI_WEB_PROVIDERS, type Settings } from "../../settings/schema";
import { run } from "../actions";
import { Icon } from "../icons";
import { KeyCard, setSpend, useFresh, useKeys } from "./keys";
import { KEY_INFO } from "./keyInfo";
import { costOf, OLD_SERVER, serviceName, type Provider } from "./modelInfo";
import { ModelPicker, useOffers } from "./models";
import { change, Check, Do, Line, Pick, Row, useSettings } from "./parts";

/** The model in use as a button: its name, and under it where it comes from. A click opens the list of all models. */
function ModelButton({ name, from, label, onClick }: { name: string; from: string; label: string; onClick: () => void }) {
  return <button type="button" className="st-mo-now" aria-label={label} onClick={onClick}><span><b>{name}</b><small>{from}</small></span><Icon name="caret" size={18} /></button>;
}

export function AiPart() {
  const s = useSettings();
  const ai = s.ai;
  const { data } = useKeys();
  useFresh(data, AI_PROVIDERS);
  const set = (patch: Partial<Settings["ai"]>) => change({ ai: { ...s.ai, ...patch } });
  const key = data?.keys.find((k) => k.name === ai.provider);
  const web = data?.keys.find((k) => k.name === ai.webProvider);
  const got = useOffers([ai.provider], data?.keys);
  const offer = got[ai.provider];
  const [open, setOpen] = useState<"chat" | "pictures" | null>(null);
  const [adding, setAdding] = useState<Provider | null>(null); // the service whose key is being typed in
  const extra = adding && adding !== ai.provider ? data?.keys.find((k) => k.name === adding) : undefined;
  const find = (id: string) => offer?.rows?.find((m) => m.id === id);
  const now = find(ai.model);
  const cost = now && offer?.plan ? costOf(now, offer.plan) : null;
  const service = serviceName(ai.provider);
  const gone = (id: string) => !!offer?.rows && !offer.rows.some((m) => m.id === id);
  const ready = (ai.provider === "ollama" ? !!offer?.rows?.length : key?.state === "OK" || (key?.present && key.state === "UNTESTED")) && !gone(ai.model) && !cost?.blocked;
  const from = (id: string) => {
    const m = find(id);
    return [service, m && offer?.plan ? costOf(m, offer.plan).text : "", ai.provider !== "ollama" && key && !key.present ? "no key yet" : ""].filter(Boolean).join(" · ");
  };
  const [note, setNote] = useState("");
  const saveCap = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cap = parseCap((e.currentTarget.elements.namedItem("cap") as HTMLInputElement).value);
    if (cap === null) return setNote("Type an amount from 0 to 1000, such as 2.50.");
    keysApi.putLlmCap(cap).then((x) => { setSpend(x); setNote(`Saved. The AI stops at US$${x.cap.toFixed(2)} a day.`); }, (x: ApiError) => setNote(x.message));
  };
  return (
    <>
      <section>
        <h2>Which AI answers</h2>
        <Line name="Model" words="ai provider service llm chatgpt claude gemini plan subscription" note={gone(ai.model) ? `${service} does not offer “${ai.model}”. Choose one from the list.` : cost?.blocked ? "OpenTerm does not know its price, so the daily limit stops it. Choose another, or write its price in config.yaml." : "Your question goes to the service that runs it."}>
          <ModelButton label="Choose the model" name={now?.name ?? ai.model} from={from(ai.model)} onClick={() => setOpen("chat")} />
        </Line>
        <Line name="Model for pictures" words="ai vision chart" note={gone(ai.visionModel) ? `${service} does not offer “${ai.visionModel}”. Choose one from the list.` : find(ai.visionModel)?.sees === false ? "This one cannot read pictures. Choose another." : "Reads a picture of your chart. It comes from the same service."}>
          <ModelButton label="Choose the model for pictures" name={find(ai.visionModel)?.name ?? ai.visionModel} from={from(ai.visionModel)} onClick={() => setOpen("pictures")} />
        </Line>
        {key && <KeyCard key={key.name} row={key} open={!key.present} />}
        {extra && <KeyCard key={extra.name} row={extra} open={!extra.present} />}
        {extra?.present && extra.state === "OK" && <p role="status">{serviceName(adding!)} is ready. <button type="button" className="st-link" onClick={() => setOpen("chat")}>Choose one of its models</button></p>}
        {ai.provider === "ollama" && offer?.error && offer.error !== OLD_SERVER && <p role="status">Ollama does not answer. Install it from ollama.com, start it and get a model. Then come back here.</p>}
        {open && data && (
          <ModelPicker
            title={open === "chat" ? "Choose a model" : "Choose a model for pictures"} keys={data.keys} provider={ai.provider} model={open === "chat" ? ai.model : ai.visionModel}
            good={open === "chat" ? AI_MODEL_CHOICES : AI_VISION_CHOICES} only={open === "pictures" ? ai.provider : undefined} sees={open === "pictures"}
            onPick={(provider, id) => set(open === "chat" ? { provider, model: id } : { visionModel: id })} onAdd={setAdding} onClose={() => setOpen(null)}
          />
        )}
        <Line name="Try it" words="ai test" note={ready ? "Opens the AI with a first question." : key?.present && key.state !== "OK" ? "The key must work first." : "Add a key and choose a model first."}><Do main={ready} disabled={!ready} onClick={() => run("AI what can you help me with?")}>Ask the AI</Do></Line>
      </section>
      <section>
        <h2>Limits and privacy</h2>
        <form onSubmit={saveCap}>
          <Row name="Most to spend in a day" words="ai cap cost money" note={data ? `US dollars. Used today: US$${data.spend.today.toFixed(2)}. The AI stops at the limit.` : "US dollars."}>
            <input key={data?.spend.cap} name="cap" type="text" inputMode="decimal" className="short" defaultValue={data?.spend.cap.toFixed(2)} onBlur={(e) => data && e.target.value !== data.spend.cap.toFixed(2) && e.target.form?.requestSubmit()} />
          </Row>
        </form>
        {note && <p role="status">{note}</p>}
        <Row name="Let it read web pages" words="ai internet" note="Strangers write these pages and can mislead it."><Check on={ai.web} set={(x) => set({ web: x })} /></Row>
        {ai.web && <Row name="Search the web with"><Pick value={ai.webProvider} of={AI_WEB_PROVIDERS.map((p) => [p, KEY_INFO[p].title] as const)} onPick={(webProvider) => set({ webProvider })} /></Row>}
        {ai.web && web && <KeyCard key={web.name} row={web} open={!web.present} />}
        <Row name="Keep questions and answers" words="ai history privacy" note="Only on this computer, with keys removed."><Check on={ai.storeText} set={(x) => set({ storeText: x })} /></Row>
      </section>
    </>
  );
}
