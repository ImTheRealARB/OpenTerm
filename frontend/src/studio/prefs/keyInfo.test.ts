import { describe, expect, it } from "vitest";
import { SECTIONS } from "../../functions/apikeysSections";
import { fieldWords, KEY_INFO } from "./keyInfo";

describe("the words for the keys", () => {
  // apikeysSections.test.ts proves that SECTIONS names every key of the backend, so this covers them all.
  it("has an entry for every key, and none for a key that is gone", () => {
    expect(Object.keys(KEY_INFO).sort()).toEqual(SECTIONS.flatMap((s) => s.names).sort());
  });
  it("names the fields of one key differently", () => {
    for (const fields of [["ALPACA_KEY_ID", "ALPACA_SECRET_KEY"], ["KITE_API_KEY", "KITE_API_SECRET"], ["OPENSKY_CLIENT_ID", "OPENSKY_CLIENT_SECRET"], ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD"]])
      expect(new Set(fields.map(fieldWords)).size).toBe(fields.length);
  });
});
