/** What the model picker says about a service and its models. No React here, so the tests can read it. */
import type { AiModel, AiPlan } from "../../net/aiApi";
import type { KeyRow } from "../../net/types";
import { AI_PROVIDERS, type Settings } from "../../settings/schema";
import { KEY_INFO } from "./keyInfo";

export type Provider = Settings["ai"]["provider"];
export const serviceName = (p: Provider): string => (p === "ollama" ? "Ollama" : KEY_INFO[p].title);

/** What a service's own list said, kept while the page is open. `stamp` is the state of its key then: another key, another list. */
export interface Offer { stamp: string; rows: AiModel[] | null; plan: AiPlan | null; error: string | null }

/** The services that can answer now: a key is there, or (Ollama) the program runs on this computer. */
export const connected = (keys: readonly KeyRow[] | undefined, got: Partial<Record<Provider, Offer>>): Provider[] =>
  AI_PROVIDERS.filter((p) => (p === "ollama" ? !!got.ollama?.rows?.length : keys?.find((k) => k.name === p)?.present));

export const PLAN: Record<AiPlan, string> = { key: "Pay per use", subscription: "Subscription", local: "Free, on this computer" };
/** "0.27", "15", "0.075": two decimals, three for the cheapest, none for whole dollars. */
const usd = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(v < 0.1 ? 3 : 2));

/** What one model costs. A pay-per-use model without a known price cannot be kept under the daily limit, so the server refuses it. */
export function costOf(m: AiModel, plan: AiPlan): { text: string; blocked?: boolean; title?: string } {
  if (m.free) return { text: "Free" };
  if (plan === "subscription" && !m.input && !m.output) return { text: "Included" };
  if (m.input === null || m.output === null) return { text: "No price known", blocked: true, title: "The daily limit cannot be kept without a price, so OpenTerm does not use this model" };
  return { text: `$${usd(m.input)} in, $${usd(m.output)} out`, title: "US dollars for a million tokens: what you send (in) and what it answers (out). A token is about three quarters of a word" };
}

/** The models of one service that fit the search: the good ones to start with first, then the free ones. */
export function fitting(rows: readonly AiModel[], q: string, good: readonly string[]): AiModel[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rank = (m: AiModel) => (good.includes(m.id) ? 0 : m.free ? 1 : 2);
  return rows.filter((m) => words.every((w) => `${m.name} ${m.id}${m.free ? " free" : ""}`.toLowerCase().includes(w))).sort((a, b) => rank(a) - rank(b));
}
