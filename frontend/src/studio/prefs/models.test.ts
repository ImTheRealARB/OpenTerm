import { describe, expect, it } from "vitest";
import type { AiModel } from "../../net/aiApi";
import type { KeyRow } from "../../net/types";
import { tally } from "./keyInfo";
import { connected, costOf, fitting, offerOf, OLD_SERVER } from "./modelInfo";

const model = (id: string, more: Partial<AiModel> = {}): AiModel => ({ id, name: id, free: false, input: null, output: null, sees: null, ...more });
const key = (name: string, state: KeyRow["state"], present = true) => ({ name, state, present, source: "keyring", fields: [name], checked_at: 1, detail: null }) as unknown as KeyRow;

describe("the model picker", () => {
  it("says what a model costs by the plan of its service", () => {
    expect(costOf(model("a", { free: true }), "key").text).toBe("Free");
    expect(costOf(model("a"), "subscription").text).toBe("Included");
    expect(costOf(model("a", { input: 1.3, output: 10 }), "key").text).toBe("$1.30 in, $10 out");
    expect(costOf(model("a", { input: 0.075, output: 0.3 }), "key").text).toBe("$0.075 in, $0.30 out");
  });
  it("never calls a model without a known price free: the server refuses it", () => {
    expect(costOf(model("a"), "key")).toMatchObject({ text: "No price known", blocked: true });
  });
  it("finds by every word, the good ones first, then the free ones", () => {
    const rows = [model("x/big"), model("x/small:free", { free: true }), model("y/good")];
    expect(fitting(rows, "", ["y/good"]).map((m) => m.id)).toEqual(["y/good", "x/small:free", "x/big"]);
    expect(fitting(rows, "x free", []).map((m) => m.id)).toEqual(["x/small:free"]);
  });
  it("says that the server is old instead of waiting for ever when the answer has no plan", () => {
    // What a server from before 2027-01-01 sends: the models, and nothing about the plan.
    expect(offerOf({ models: [model("a")] })).toEqual({ rows: null, plan: null, error: OLD_SERVER });
    expect(offerOf({ models: [model("a")], plan: "subscription" })).toEqual({ rows: [model("a")], plan: "subscription", error: null });
    // A service that offers nothing is a good answer, not an old server.
    expect(offerOf({ models: [], plan: "key" }).error).toBeNull();
  });
  it("counts a service as ready with a key, and Ollama only when it answers", () => {
    const keys = [key("openai", "OK"), key("groq", "MISSING", false)];
    expect(connected(keys, {})).toEqual(["openai"]);
    expect(connected(keys, { ollama: { stamp: "", rows: [model("llama")], plan: "local", error: null } })).toEqual(["openai", "ollama"]);
  });
});

it("counts the keys by their state", () => {
  expect(tally([key("a", "OK"), key("b", "OK"), key("c", "INVALID")])).toBe("2 work, 1 refused");
  expect(tally([key("a", "OK"), key("b", "UNTESTED")])).toBe("1 works, 1 not tested");
});
