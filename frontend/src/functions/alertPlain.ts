import type { Alert, NewsAlert, SmartAlert } from "../net/types";

/**
 * GUI wording for one alert, a plain sentence instead of command syntax (pure, unit-tested):
 * "Alert when AAPL goes above 200", "Alert when TSLA moves down more than 3% in a day", "Alert when news mentions "recall" for AAPL".
 */
export function plainAlert(a: Alert | null, n: NewsAlert | null): string {
  if (n) return `Alert when news mentions "${n.word}" ${n.symbol ? `for ${n.symbol}` : "in the top stories"}`;
  if (!a) return "";
  if (a.unit === "pct") return `Alert when ${a.symbol} moves ${a.op === ">" ? "up" : "down"} more than ${Math.abs(a.value)}% in a day`;
  return `Alert when ${a.symbol} goes ${a.op === ">" ? "above" : "below"} ${a.value}`;
}


const DRAWN: Record<string, string> = { TREND: "trend line", RAY: "ray", XLINE: "extended line", HLINE: "horizontal line", PCHAN: "channel" };
/** The same for an indicator alert ("Alert when RSI14<30 on AAPL, daily candles") or a drawing alert ("Alert when AAPL crosses your trend line"). */
export function plainSmart(s: SmartAlert): string {
  if (s.type === "ind") return `Alert when ${s.rule} on ${s.symbol}, daily candles`;
  return `Alert when ${s.symbol} ${s.kind === "PCHAN" ? "leaves" : "crosses"} your ${DRAWN[s.kind ?? ""] ?? "drawing"}`;
}
