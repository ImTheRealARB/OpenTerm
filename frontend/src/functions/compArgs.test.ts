import { describe, expect, it } from "vitest";
import { compCompanies } from "./compArgs";

describe("the companies of COMP", () => {
  it("skips VS and commas", () => {
    expect(compCompanies(["tcs.ns", "VS", "infy.ns,", "WIPRO.NS"])).toEqual(["TCS.NS", "INFY.NS", "WIPRO.NS"]);
    expect(compCompanies(["AAPL,MSFT"])).toEqual(["AAPL", "MSFT"]);
    expect(compCompanies([])).toEqual([]);
  });
});
