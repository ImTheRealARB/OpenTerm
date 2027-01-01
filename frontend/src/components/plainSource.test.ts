import { expect, it } from "vitest";
import { plainPublisher, plainSource, sourceOf } from "./plainSource";

const nodeFs = (globalThis as unknown as { process: { getBuiltinModule(id: string): { readFileSync(p: URL, enc: string): string; readdirSync(p: URL): string[] } } }).process.getBuiltinModule("node:fs");

it("has a name for every provider of the server", () => {
  const dir = new URL("../../../backend/openterm/providers/", import.meta.url);
  const ids = nodeFs.readdirSync(dir).filter((f) => f.endsWith(".py")).flatMap((f) => [...nodeFs.readFileSync(new URL(f, dir), "utf8").matchAll(/^ {4}name = "([a-z_0-9]+)"/gm)].map((m) => m[1]));
  expect(ids.length).toBeGreaterThan(80); // the pattern still finds them
  expect(ids.filter((id) => !sourceOf(id))).toEqual([]);
});

it("names sources and publishers, and leaves what is written normally", () => {
  const want: [string, string][] = [["yahoo", "Yahoo"], ["fred_csv+ECB", "FRED, ECB"], ["fred_csv + fred", "FRED"], ["CNBC+MARKETWATCH", "CNBC, MarketWatch"], ["my own file", "my own file"], ["", ""]];
  for (const [from, to] of want) expect(plainSource(from)).toBe(to);
  expect(plainPublisher("TIMES OF INDIA BUSINESS")).toBe("Times of India Business");
  expect(plainPublisher("CNBC-TV18 MARKETS")).toBe("CNBC-TV18 Markets");
  expect(plainPublisher("Simply Wall St.")).toBe("Simply Wall St.");
});
