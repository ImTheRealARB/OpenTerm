/** The rows of the Indicators dialog (pure data; `indicatorList.test.ts` checks that nothing of GP's own list is missing). */
import type { IndicatorName } from "../chart/indicators";
import { CATALOG } from "../chart/library/catalog";

export const GROUPS = ["All", "Trend", "Momentum", "Volatility", "Volume", "Other", "Patterns", "Profiles and VWAP", "Quick picks"] as const;
export type GroupName = (typeof GROUPS)[number];

export interface IndicatorRow {
  id: string;
  name: string;
  category: string;
  plain: string;
  group: GroupName;
  /** One of GP's own fixed indicators (no settings). Absent = from the library. */
  builtin?: IndicatorName;
}

const own = (group: GroupName, list: [IndicatorName, string, string][]): IndicatorRow[] => list.map(([id, name, plain]) => ({ id, name, category: group.toLowerCase(), plain, group, builtin: id }));

export const OWN: IndicatorRow[] = [
  ...own("Quick picks", [
    ["SMA20", "Moving average, 20", "The average close of the last 20 bars."], ["SMA50", "Moving average, 50", "The average close of the last 50 bars."], ["SMA100", "Moving average, 100", "The average close of the last 100 bars."], ["SMA200", "Moving average, 200", "The average close of the last 200 bars."],
    ["EMA20", "Exponential average, 20", "An average of 20 bars that follows recent prices more closely."], ["EMA50", "Exponential average, 50", "An average of 50 bars that follows recent prices more closely."], ["EMA200", "Exponential average, 200", "An average of 200 bars that follows recent prices more closely."],
    ["BB", "Bollinger Bands", "A 20-bar average with a band two standard deviations wide on each side."], ["RSI", "RSI", "How strong recent rises are against falls, from 0 to 100."], ["MACD", "MACD", "The gap between a fast and a slow average, with its own average."], ["ATR", "Average true range", "The usual size of one bar's move."],
    ["STOCH", "Stochastic", "Where the close sits inside the recent high-low range."], ["ADX", "ADX", "How strong a trend is, whichever way it goes."], ["OBV", "On-balance volume", "Volume added on up days and taken off on down days."], ["CCI", "Commodity channel index", "How far price is from its usual level."], ["WILLR", "Williams %R", "Where the close sits in the recent range, from 0 to -100."],
    ["MFI", "Money flow index", "Like RSI, but weighted by volume."], ["KELT", "Keltner channels", "An average with bands sized by the average true range."], ["DONCH", "Donchian channels", "The highest high and lowest low of recent bars."], ["SUPERTREND", "Supertrend", "A line that flips sides when the trend turns."], ["PSAR", "Parabolic SAR", "Dots that trail the price and flip when it turns."], ["ICHIMOKU", "Ichimoku cloud", "Five lines that show trend and support areas."],
  ]),
  ...own("Patterns", [["PAT:CANDLE", "Candlestick patterns", "Marks known candle shapes. A pattern rule, not a signal."], ["PAT:SMC", "Market structure", "Marks swings, breaks of structure and order zones. A pattern rule, not a signal."], ["PAT:GEO", "Chart shapes", "Outlines triangles, wedges and similar shapes. A pattern rule, not a signal."]]),
  ...own("Profiles and VWAP", [
    ["VWAP", "VWAP", "The average price of the day, weighted by volume."], ["AVWAP", "VWAP bands, session", "VWAP of each session with one to three standard deviation bands."], ["AVWAP:W", "VWAP bands, week", "The same, starting again each week."], ["AVWAP:M", "VWAP bands, month", "The same, starting again each month."], ["AVWAP:A", "VWAP from a drawing", "VWAP that starts at a drawing you placed."],
    ["VP", "Volume profile, visible range", "Volume traded at each price of the bars on screen."], ["VP:S", "Volume profile, sessions", "One profile for each session."], ["VP:A", "Volume profile, from a drawing", "A profile for the bars a drawing covers."],
  ]),
];

const cap = (s: string) => (s[0].toUpperCase() + s.slice(1)) as GroupName;
export const ROWS: IndicatorRow[] = [...CATALOG.map((d) => ({ id: d.id, name: d.name, category: d.category, plain: d.plain, group: cap(d.category) })), ...OWN];
