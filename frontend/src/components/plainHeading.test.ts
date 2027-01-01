import { expect, it } from "vitest";
import { plainHeading } from "./plainHeading";

it("writes ordinary words small and leaves abbreviations, figures and field names", () => {
  const pairs: [string, string][] = [
    ["SECURITY", "Security"], ["DAY HIGH", "Day high"], ["P/E", "P/E"], ["IV", "IV"], ["52W LOW", "52W low"], ["1M CHG BP", "1M chg BP"], ["%CHG", "%Chg"], ["ISIN", "ISIN"],
    ["NET USD", "Net USD"], ["SEEN_UTC", "SEEN_UTC"], ["Price change", "Price change"], ["TIME (UTC)", "Time (UTC)"], ["P&L", "P&L"], ["", ""],
  ];
  for (const [from, to] of pairs) expect(plainHeading(from)).toBe(to);
});
it("never changes the length, which the column widths are made for", () => {
  for (const t of ["HEADLINE THAT FIRED IT", "%CHG", "MKT CAP", "DAYS TO EXPIRY"]) expect(plainHeading(t)).toHaveLength(t.length);
});
