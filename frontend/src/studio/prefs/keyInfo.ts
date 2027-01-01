import type { KeyRow } from "../../net/types";

/** What each key gives, in plain words. The backend's own text (keys.py) names function codes; a beginner reads this one. keyInfo.test.ts fails when a key has none. */
export interface KeyInfo {
  title: string;
  /** What works once the key is there. */
  gives: string;
  /** What it costs, as the service itself says; left out when it depends on use. */
  cost?: "Free" | "Free to start" | "Paid";
}

export const KEY_INFO: Record<string, KeyInfo> = {
  openrouter: { title: "OpenRouter", gives: "Most AI models with one key. Some of them are free.", cost: "Free to start" },
  openai: { title: "OpenAI", gives: "The GPT models." },
  anthropic: { title: "Anthropic", gives: "The Claude models." },
  opencodego: { title: "OpenCode Go", gives: "Open models through your subscription." },
  deepseek: { title: "DeepSeek", gives: "The DeepSeek models." },
  groq: { title: "Groq", gives: "Open models that answer very fast." },
  mistral: { title: "Mistral", gives: "The Mistral models." },
  xai: { title: "xAI", gives: "The Grok models." },
  together: { title: "Together", gives: "Many open models." },
  fireworks: { title: "Fireworks", gives: "Many open models." },
  gemini: { title: "Google Gemini", gives: "The Gemini models." },
  finnhub: { title: "Finnhub", gives: "Live US prices, analyst estimates, IPOs and company news.", cost: "Free to start" },
  alpaca: { title: "Alpaca data", gives: "Live US prices and news.", cost: "Free to start" },
  fmp: { title: "Financial Modeling Prep", gives: "Analyst estimates and the members of an index.", cost: "Free to start" },
  twelvedata: { title: "Twelve Data", gives: "A spare source for prices, also outside the US.", cost: "Free to start" },
  alphavantage: { title: "Alpha Vantage", gives: "A spare source for US prices and accounts.", cost: "Free to start" },
  polygon: { title: "Polygon (Massive)", gives: "A spare source for US prices.", cost: "Free to start" },
  tradier: { title: "Tradier", gives: "A spare source for US options." },
  openfigi: { title: "OpenFIGI", gives: "Finds a security by its ID number, more often per minute.", cost: "Free" },
  marketaux: { title: "Marketaux", gives: "Headlines marked as good or bad for a company.", cost: "Free to start" },
  fred: { title: "FRED, US central bank data", gives: "Search in thousands of economic figures.", cost: "Free" },
  eia: { title: "EIA, US energy data", gives: "Oil and gas in storage, every week.", cost: "Free" },
  bls: { title: "BLS, US labour data", gives: "US inflation, jobs and wages.", cost: "Free" },
  bea: { title: "BEA, US growth data", gives: "US growth and trade.", cost: "Free" },
  census: { title: "US Census", gives: "US shop sales and trade by country.", cost: "Free" },
  comtrade: { title: "UN Comtrade", gives: "Trade between two countries, by product.", cost: "Free" },
  companies_house: { title: "Companies House", gives: "UK companies: officers and filings.", cost: "Free" },
  openfec: { title: "OpenFEC", gives: "Money given to US election campaigns.", cost: "Free" },
  congressgov: { title: "Congress.gov", gives: "US bills and who wrote them.", cost: "Free" },
  courtlistener: { title: "CourtListener", gives: "US court cases that name a company.", cost: "Free" },
  nass: { title: "USDA NASS", gives: "How US crops are doing, every week.", cost: "Free" },
  kite: { title: "Kite Connect app", gives: "Live Indian prices and options through your own developer app.", cost: "Paid" },
  etherscan: { title: "Etherscan", gives: "What an Ethereum address holds and sent.", cost: "Free to start" },
  aisstream: { title: "AISstream", gives: "Live ships on the map.", cost: "Free" },
  opensky: { title: "OpenSky", gives: "More live aircraft per day. The map works without it.", cost: "Free" },
  telegram: { title: "Telegram", gives: "Alerts on your phone, from your own Telegram bot.", cost: "Free" },
  smtp: { title: "Email", gives: "Alerts by email. Use an app password, not your normal one." },
  webhook: { title: "Slack or Discord", gives: "Alerts in a channel. Paste the channel's webhook address." },
  alpaca_paper: { title: "Alpaca paper account", gives: "Practise US trades with play money in your Alpaca paper account.", cost: "Free" },
  brave: { title: "Brave Search", gives: "Lets the AI search the web.", cost: "Free to start" },
  tavily: { title: "Tavily", gives: "Lets the AI search the web.", cost: "Free to start" },
  searxng: { title: "SearXNG", gives: "Lets the AI search the web through your own server.", cost: "Free" },
};

const FIELD: [RegExp, string][] = [
  [/CLIENT_ID$/, "Client ID"], [/KEY_ID$/, "Key ID"], [/SECRET/, "Secret"], [/PASSWORD$/, "Password"], [/HOST$/, "Mail server"], [/PORT$/, "Port"],
  [/USER$/, "User name"], [/URL$/, "Address"], [/TOKEN$/, "Token"], [/KEY$/, "Key"],
];
/** "ALPACA_SECRET_KEY" is "Secret" to a reader. */
export const fieldWords = (name: string): string => FIELD.find(([re]) => re.test(name))?.[1] ?? name;

/** Where a key is kept, in words. */
export const origin = (r: KeyRow): string => (r.source === "env" ? "set on this computer" : r.source === "dotenv" ? "from the .env file" : r.source === "keyring" ? "saved in OpenTerm" : "no key yet");

/** The state of a key in words. "ERROR" is the service or the connection, not the key. */
export function keyState(r: KeyRow): { kind: "ok" | "bad" | "wait" | ""; text: string } {
  if (!r.present) return { kind: "", text: "No key" };
  if (r.state === "OK") return { kind: "ok", text: "Works" };
  if (r.state === "INVALID") return { kind: "bad", text: "Refused" };
  if (r.state === "QUOTA") return { kind: "wait", text: "Used up for now" };
  return r.state === "ERROR" ? { kind: "wait", text: "No answer" } : { kind: "wait", text: "Not tested" };
}
/** "3 work, 1 refused": the keys that are there, counted by their state. */
export function tally(rows: readonly KeyRow[]): string {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.state, (n.get(r.state) ?? 0) + 1);
  const words: [string, (k: number) => string][] = [["OK", (k) => (k === 1 ? "1 works" : `${k} work`)], ["INVALID", (k) => `${k} refused`], ["QUOTA", (k) => `${k} used up for now`], ["ERROR", (k) => `${k} without an answer`], ["UNTESTED", (k) => `${k} not tested`]];
  return words.flatMap(([s, say]) => (n.has(s) ? [say(n.get(s)!)] : [])).join(", ");
}
