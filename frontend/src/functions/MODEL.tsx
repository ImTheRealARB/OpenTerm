/** MODEL: a three year forecast in three cases. X saves it as an Excel file with working formulas. */
import { keyValueArgs } from "../research/tablePayload";
import { saveModel } from "./companyFiles";
import { makeResearchPanel } from "./ResearchPanel";
import type { FunctionProps } from "./registry";

const ALLOWED = new Set(["g", "m", "pe"]);

function modelParams(p: FunctionProps): (Record<string, string> & { symbol: string }) | null {
  if (!p.security) return null;
  const { params, bad } = keyValueArgs(p.args);
  return bad.length || Object.keys(params).some((k) => !ALLOWED.has(k)) ? null : { symbol: p.security.symbol, ...params };
}

export default makeResearchPanel({
  fn: "model",
  api: "company",
  usage: "USAGE: <SYM> MODEL [G=4/8/12] [M=20/24/26] [PE=15/22/28]   (LOW/BASE/HIGH, OR ONE NUMBER FOR ALL THREE)",
  keys: "X SAVE AS EXCEL",
  params: modelParams,
  onKey: (e, p, d, say) => {
    if ((e.key !== "x" && e.key !== "X") || !d) return false;
    say("BUILDING THE EXCEL FILE…");
    saveModel(modelParams(p)!).then(
      (file) => say(`SAVED ${file}: CHANGE THE YELLOW CELLS AND IT RECALCULATES`),
      (err: Error) => say(`NOT SAVED: ${err.message}`),
    );
    return true;
  },
});
