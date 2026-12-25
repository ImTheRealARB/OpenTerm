/** `AI [question...]`, `AI BT <idea>`, `AI BT CODE <idea>`, `AI AUTO <hypothesis>`, `AI CHART [hint]`, `AI FILING <SYMBOL> [10-K|10-Q] <question | DRIVERS | GUIDANCE | CHAIN>`, `AI FILING <SYMBOL> EARNINGS` (pure, unit-tested).
 * Only the first word picks a mode. */
export type AiArgs =
  | { mode: "ask" | "bt" | "btcode" | "chart" | "doc" | "docoff" | "auto"; text: string }
  | { mode: "files"; text: string }
  | { mode: "call"; text: string; symbol: string }
  | { mode: "docfiling"; text: string; symbol: string; form: string }
  | { mode: "filing"; text: string; symbol: string; form: string | null; drivers: boolean; preset?: "guidance" | "chain" | "earnings" }
  | { mode: "bad"; text: string; error: string };

/**
 * `AI CALL TCS` typed with nothing in front: the first word is the company, whatever company the panel showed before. Only Indian
 * companies file their calls with NSE, so a plain code gets `.NS`. (`TCS.NS AI CALL margins?` names it in front: every word is the question.)
 */
export function callCompany(args: string[]): string[] {
  if ((args[0] ?? "").toUpperCase() !== "CALL" || !args[1] || args[1].includes(".")) return args;
  return [args[0], `${args[1].toUpperCase()}.NS`, ...args.slice(2)];
}

/** `symbol` = the security in front of the command (`TCS.NS AI CALL`), used when AI CALL names none itself. */
export function aiArgs(args: string[], symbol?: string): AiArgs {
  const first = (args[0] ?? "").toUpperCase();
  if (first === "BT" && (args[1] ?? "").toUpperCase() === "CODE") {
    const text = args.slice(2).join(" ").trim();
    return text ? { mode: "btcode", text } : { mode: "bad", text: "", error: "USAGE: AI BT CODE <strategy idea in words>" };
  }
  if (first === "BT") {
    const text = args.slice(1).join(" ").trim();
    return text ? { mode: "bt", text } : { mode: "bad", text: "", error: "USAGE: AI BT <strategy idea in words>" };
  }
  if (first === "AUTO") {
    const text = args.slice(1).join(" ").trim();
    return text ? { mode: "auto", text } : { mode: "bad", text: "", error: "USAGE: AI AUTO <hypothesis in words>" };
  }
  if (first === "FILING") return filingArgs(args.slice(1));
  if (first === "FILES") {
    const text = args.slice(1).join(" ").trim();
    return text ? { mode: "files", text } : { mode: "bad", text: "", error: "USAGE: AI FILES <question about your own documents>. LIB SHOWS AND ADDS THEM" };
  }
  if (first === "CALL") {
    const own = /\.(NS|BO)$/i.test(args[1] ?? "") || !symbol; // else every word after CALL is the question
    const company = own ? (args[1] ?? "").toUpperCase() : symbol;
    if (!/^[A-Z0-9&.-]{1,20}$/.test(company)) return { mode: "bad", text: "", error: "USAGE: AI CALL <SYMBOL> [question] (INDIAN COMPANIES, E.G. AI CALL TCS.NS)" };
    return { mode: "call", text: args.slice(own ? 2 : 1).join(" ").trim(), symbol: company };
  }
  if (first === "DOC") {
    const sub = (args[1] ?? "").toUpperCase();
    if (!sub) return { mode: "doc", text: "" };
    if (sub === "OFF" && args.length === 2) return { mode: "docoff", text: "" };
    if (sub === "FILING" && args[2] && args.length <= 4) return { mode: "docfiling", text: "", symbol: args[2].toUpperCase(), form: (args[3] ?? "10-K").toUpperCase() };
    return { mode: "bad", text: "", error: "USAGE: AI DOC [FILING <SYMBOL> [FORM]] | AI DOC OFF (U uploads a file)" };
  }
  if (first === "CHART") return { mode: "chart", text: args.slice(1).join(" ").trim() };
  return { mode: "ask", text: args.join(" ").trim() };
}

const FILING_USAGE = "USAGE: AI FILING <SYMBOL> [10-K|10-Q] <question> | AI FILING <SYMBOL> DRIVERS|GUIDANCE|CHAIN|EARNINGS (US FILERS ONLY)";

/** `AAPL [10-K|10-Q] DRIVERS|GUIDANCE|CHAIN` or `AAPL [10-K|10-Q] <question words>`. The form is optional: without it the newest 10-K or 10-Q is used. */
function filingArgs(rest: string[]): AiArgs {
  const symbol = (rest[0] ?? "").toUpperCase();
  if (!/^[A-Z0-9.^=-]{1,12}$/.test(symbol)) return { mode: "bad", text: "", error: FILING_USAGE };
  let words = rest.slice(1);
  const f = (words[0] ?? "").toUpperCase();
  const form = f === "10-K" || f === "10-Q" ? f : null;
  if (form) words = words.slice(1);
  if (words.length === 1 && words[0].toUpperCase() === "DRIVERS") return { mode: "filing", text: "DRIVERS", symbol, form, drivers: true };
  // EARNINGS (Phase 32, the ERN card) reads the newest results 8-K's Exhibit 99.1 press release, so a 10-K / 10-Q form makes no sense with it.
  if (words.length === 1 && words[0].toUpperCase() === "EARNINGS") {
    return form ? { mode: "bad", text: "", error: FILING_USAGE } : { mode: "filing", text: "EARNINGS", symbol, form: null, drivers: false, preset: "earnings" };
  }
  if (words.length === 1 && ["GUIDANCE", "CHAIN"].includes(words[0].toUpperCase())) {
    const w = words[0].toUpperCase();
    return { mode: "filing", text: w, symbol, form, drivers: false, preset: w === "GUIDANCE" ? "guidance" : "chain" };
  }
  const text = words.join(" ").trim();
  return text ? { mode: "filing", text, symbol, form, drivers: false } : { mode: "bad", text: "", error: FILING_USAGE };
}
