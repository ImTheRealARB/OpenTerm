/** Plain English end to end in Node: the real needsNatural + resolveNatural with a small company list and a scripted Yahoo search. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const HITS: Record<string, [string, string][]> = {
  "trent": [["TRENT.NS", "Trent Limited"], ["SVT.L", "Severn Trent PLC"], ["TRENT.BO", "Trent Limited"]],
  "vodafone idea": [["IDEA.NS", "Vodafone Idea Limited"], ["IDEA.BO", "Vodafone Idea Limited"]],
  "nestle": [["NESN.SW", "Nestlé S.A."], ["NSRGY", "Nestlé S.A."], ["NESTLEIND.NS", "Nestlé India Limited"]],
  "samsung": [["005930.KS", "Samsung Electronics Co., Ltd."], ["SMSN.IL", "Samsung Electronics Co., Ltd."], ["009150.KS", "Samsung Electro-Mechanics Co., Ltd."]],
};
const net = vi.hoisted(() => ({ down: false, asked: [] as string[] }));
vi.mock("../gui/suggestData", () => ({
  loadUniverse: async () =>
    (
      [
        ["AAPL", "Apple Inc. Common Stock", 3e12], ["MSFT", "Microsoft Corporation Common Stock", 3e12], ["GOOGL", "Alphabet Inc. Class A Common Stock", 2e12],
        ["TSLA", "Tesla, Inc. Common Stock", 8e11], ["NVDA", "NVIDIA Corporation Common Stock", 4e12], ["HD", "Home Depot, Inc. (The) Common Stock", 4e11],
        ["VOD", "Vodafone Group Plc American Depositary Shares", 3e10], ["MTAK", "Market Access Holdings Inc. Common Stock", 2e9],
        ["CCEL", "Cryo-Cell International, Inc. Common Stock", 5e7], ["CTNT", "Cheetah Net Supply Chain Service Inc. Common Stock", 1e7],
      ] as [string, string, number][]
    ).map(([symbol, name, mcap]) => ({ symbol, name, mcap, volume: 1e6 })),
  remoteSearch: async (q: string) => {
    net.asked.push(q);
    if (net.down) throw new Error("503");
    return (HITS[q] ?? []).map(([symbol, name]) => ({ symbol, name, via: "name" as const }));
  },
}));

import { FUNCTIONS, isFunction } from "../functions/registry";
import { fallbackChoices, noteOf } from "./nlFallback";
import { resolveNatural } from "./nlResolve";
import { TAKES_SECURITY } from "./nlRoute";
import { USES_STICKY, needsNatural } from "./nlRun";
import { TOPICS, parseAction, topicCore } from "./nlTopics";

/** What Enter does with the text: the command it becomes, "RAW" when it runs exactly as typed, "?" + choices, or "ERR" + message. */
async function enter(text: string): Promise<string> {
  if (!needsNatural(text)) return "RAW";
  const r = await resolveNatural(text);
  if (r.kind === "command") return r.command;
  if (r.kind === "choices") return `? ${r.choices.map((c) => c.command).join(" | ")}`;
  return r.kind === "error" ? `ERR ${r.message}` : "RAW";
}
const table = (rows: [string, string][]) => it.each(rows)("%s -> %s", async (text, want) => expect(await enter(text)).toBe(want));

beforeEach(() => {
  net.down = false;
  net.asked.length = 0;
});

describe("market-wide and app phrases never reach the company search", () => {
  table([
    ["show me the top gainers today", "MOV GAINERS"], ["biggest losers", "MOV LOSERS"], ["most active stocks", "MOV ACTIVE"],
    ["how is the market doing today", "WEI"], ["crypto", "CRYP"], ["economic calendar", "ECO"], ["upcoming earnings", "ERN"],
    ["us inflation rate", "ECST US CPI"], ["gdp of india", "ECST INDIA GDP"], ["inflation", "WECO"], ["interest rates", "CENB"],
    ["10 year treasury yield", "RATES"], ["fed rate cut odds", "WIRP"], ["next fed meeting", "FOMC"], ["my portfolio", "PORT"], ["my watchlist", "WL"],
    ["open settings", "SETTINGS"], ["dark mode", "THEME AMBER"], ["weather in new york", "WETR NEW YORK"], ["election odds", "PRED ELECTION"],
    ["crypto news", "N CRYPTO"], ["market news", "N MARKETS"], ["how do i use this", "HELP"], ["2: top gainers", "2: MOV GAINERS"],
  ]);
  it("every row runs a registered function", () => {
    for (const [re, cmd] of TOPICS) expect(isFunction(cmd.split(" ")[0]), `${re} -> ${cmd}`).toBe(true);
  });
  it("keeps the country in 'us inflation' but drops polite words", () => {
    expect(topicCore("Show me the US inflation today?")).toBe("us inflation");
  });
});

describe("a company name where the grammar wants a ticker", () => {
  table([
    ["apple dcf", "AAPL DCF"], ["APPLE DCF", "AAPL DCF"], ["dcf of apple", "AAPL DCF"], ["apple beta", "AAPL BETA"], ["gp tesla 5y", "TSLA GP 5y"],
    ["apple gp 5y", "AAPL GP 5y"], ["calculate wacc for microsoft", "MSFT WACC"], ["home depot chart", "HD GP"], ["HOME DEPOT", "HD"],
    ["trade apple", "AAPL"], ["risk of apple", "AAPL BETA"], ["RELIANCE", "RELIANCE.NS"], ["NIFTY", "^NSEI"], ["sp500", "^GSPC"],
    ["reliance.ns news", "RELIANCE.NS N"], ["spy holdings", "SPY ETF"],
  ]);
});

describe("real commands stay exactly as typed", () => {
  table([
    ["AAPL GP", "RAW"], ["aapl gp", "RAW"], ["aapl beta", "RAW"], ["MSFT", "RAW"], ["GOOGL GP", "RAW"], ["VTSAX GP", "RAW"], ["vtsax gp", "RAW"], ["gp 5y", "RAW"],
    ["gp candle", "RAW"], ["fa q is", "RAW"], ["wl tech", "RAW"], ["fund btc", "RAW"], ["map ports", "RAW"], ["risk myport", "RAW"], ["trade india china", "RAW"],
  ]);
  it("a ticker with a mistyped code keeps the code error, also when the name search is down", async () => {
    for (const down of [false, true]) {
      net.down = down;
      expect(await enter("AAPL GPP")).toBe("RAW");
      expect(await enter("AAPL XYZ")).toBe("RAW");
    }
    net.down = false;
    expect(await enter("VODAFONE IDEA")).toBe("IDEA.NS"); // capitals, but every word is part of a listed name
    expect(await enter("AAPL PRICE")).toBe("AAPL GP");
  });
  it("a plain command does not even start the plain-English path (no company list download)", () => {
    for (const t of ["AAPL GP", "aapl gp 5y", "MSFT DES", "wl tech", "eco us", "2: AAPL GP"]) expect(needsNatural(t), t).toBe(false);
  });
});

describe("never the wrong company", () => {
  table([
    ["vodafone idea share price", "IDEA.NS GP"], ["trent", "TRENT.NS"], ["nestle", "NESN.SW"], ["apple supply chain", "AAPL"], ["hdfc life share price", "HDFCLIFE.NS GP"],
    ["samsung chart", "? 005930.KS GP | 009150.KS GP"], ["compare apple microsoft and google", "AAPL GP VS MSFT GOOGL"], ["tesla robotaxi news", "TSLA N"],
  ]);
  it("when the name search is down, a partial match is a question and an unknown name says why", async () => {
    net.down = true;
    expect(await enter("vodafone idea share price")).toBe("? VOD GP");
    expect(await enter("krafton share price")).toBe('ERR NAME SEARCH IS DOWN, COULD NOT LOOK UP "KRAFTON": TRY AGAIN OR TYPE THE TICKER');
  });
  it("a name that is fully understood asks nobody", async () => {
    await enter("apple stock price past 5 years");
    expect(net.asked).toEqual([]);
  });
});

describe("company questions open the right screen", () => {
  table([
    ["who is the ceo of apple", "AAPL MGMT"], ["apple short interest", "AAPL SI"], ["apple stock split", "AAPL SPLT"], ["why is tesla down today", "TSLA N"],
    ["should i buy apple", "AAPL ANR"], ["apple shareholders", "AAPL HDS"], ["apple annual report", "AAPL FIL"], ["intrinsic value of apple", "AAPL DCF"],
    ["correlation between apple and microsoft", "CORR AAPL MSFT"],
  ]);
});

describe("actions", () => {
  table([
    ["set an alert for apple above 300", "ALRT AAPL > 300"], ["alert me when apple drops below 1,200.50", "ALRT AAPL < 1200.5"],
    ["alert me when tesla hits 500", "? ALRT TSLA > 500 | ALRT TSLA < 500"], ["add apple to my tech watchlist", "WL TECH ADD AAPL"],
    ["add apple to my watchlist", "ERR WHICH WATCHLIST? NAME IT, E.G. WL TECH ADD AAPL"], ["backtest apple", "? BT | AI BT apple"],
  ]);
  it("a sentence without a price is not an alert", () => expect(parseAction("price alerts")).toBeNull());
});

describe("nothing understood", () => {
  it("a sentence gets places to go; nonsense keeps the normal error", async () => {
    expect(await enter("explain options")).toMatch(/^\? OMON .*\| AI explain options$/);
    expect(await enter("xyzzy blorp")).toBe("RAW");
    expect(fallbackChoices("xyzzy blorp", [...FUNCTIONS.values()])).toEqual([]);
  });
  it("the status line repeats what could not be done", async () => {
    const r = await resolveNatural("apple earnings date");
    expect(r.kind === "command" && noteOf(r.why)).toContain("NO SCREEN SHOWS A COMPANY'S NEXT EARNINGS DATE YET");
    expect(noteOf("AAPL GP")).toBe("");
  });
});

it("the two lists of codes that use the panel's security are equal (one is in the startup bundle, one is lazy)", () => {
  expect([...USES_STICKY].sort()).toEqual([...TAKES_SECURITY].sort());
});

describe("screens added in the India build", () => {
  table([
    ["my calendar", "CAL"], ["show my upcoming earnings", "CAL"], ["my files", "LIB"], ["upload an annual report", "LIB"], ["search my documents", "LIB"],
    ["my portfolio", "PORT"], ["capital gains report", "JRNL TAX"], ["my capital gains", "JRNL TAX"], ["best small cap funds", "MF RANK SMALL CAP"],
    ["mutual fund rankings", "MF RANK"], ["what is trending", "N TRENDS"], ["compare apple and microsoft side by side", "AAPL COMP MSFT"],
    ["apple forecast model", "AAPL MODEL"], ["trent earnings call", "TRENT.NS AI CALL"],
  ]);
});
