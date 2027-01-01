// Runs the six gates (ruff, tsc, eslint, pytest, vitest, playwright) and prints one PASS/FAIL line each with its time.
//   Stage 1, cheap and fail fast: ruff + tsc + eslint (React hooks rules only) run side by side (a few seconds). If either fails, the heavy suites are skipped.
//   Stage 2, heavy: pytest + vitest run side by side, then Playwright once they finish (default since 2026-11-05: run all three at
//   once and 1-2 random e2e tests flaked per run on the user's laptop; --parallel restores that, about 10 s faster). Playwright needs port 4173 (preview) free; unmocked requests go to a closed port (frontend/playwright.config.ts): that is
//   checked first, and a busy port fails the e2e gate instead of silently testing another worktree's build.
// Usage: node scripts/gates.mjs [--skip=e2e,pytest] [--keep-going] [--parallel] [--list]
//   --keep-going  run the heavy suites even when ruff, tsc or eslint failed
//   --parallel    start Playwright together with pytest and vitest (faster; flaky on a loaded machine). --e2e-last = the default, kept for old commands
//   --list        print the plan and exit (nothing runs)
// Exit code: 0 all gates pass, 1 any gate failed. Output: one line per gate (in the order pytest, ruff, tsc, eslint, vitest, e2e), the last
// 40 lines of each failed gate, then `ALL GATES PASS in N s` or `GATES FAILED in N s`, with per-gate wall-clock times.
import { busyPorts, failureTail, npx, refused, root, run, summaryLine, timings } from "./lib/proc.mjs";

const argv = process.argv.slice(2);
const skip = new Set((argv.find((a) => a.startsWith("--skip="))?.slice(7) ?? "").split(",").filter(Boolean));
const keepGoing = argv.includes("--keep-going");
// E2e waits for pytest and vitest unless --parallel is given (CPU contention made e2e flaky when all three ran at once).
const e2eLast = !argv.includes("--parallel");

const ALL = [
  { id: "pytest", stage: 2, cwd: "backend", cmd: "uv", args: ["run", "pytest", "-q"] },
  { id: "ruff", stage: 1, cwd: "backend", cmd: "uv", args: ["run", "ruff", "check", "."] },
  { id: "tsc", stage: 1, cwd: "frontend", cmd: npx, args: ["tsc", "--noEmit"] },
  // React hooks rules only (frontend/eslint.config.js), audit G-2: a few seconds, so it is a fail-fast stage-1 check
  { id: "eslint", stage: 1, cwd: "frontend", cmd: npx, args: ["eslint", "."] },
  { id: "vitest", stage: 2, cwd: "frontend", cmd: npx, args: ["vitest", "run"] },
  { id: "e2e", stage: 2, cwd: "frontend", cmd: npx, args: ["playwright", "test"], env: { CI: "1" }, ports: [4173] },
];
const GATES = ALL.filter((g) => !skip.has(g.id));
const cheap = GATES.filter((g) => g.stage === 1);
const heavy = GATES.filter((g) => g.stage === 2);
const heavyNow = e2eLast ? heavy.filter((g) => g.id !== "e2e") : heavy;
const heavyLater = e2eLast ? heavy.filter((g) => g.id === "e2e") : [];

if (argv.includes("--list")) {
  const names = (gs) => gs.map((g) => g.id).join(" + ") || "(none)";
  console.log(`root ${root}\nstage 1 (parallel, fail fast): ${names(cheap)}\nstage 2 (parallel): ${names(heavyNow)}\nstage 3 (after stage 2): ${names(heavyLater)}`);
  process.exit(0);
}

const t0 = Date.now();
const results = [];
const runGate = async (g) => {
  const why = g.ports ? await busyPorts(g.ports) : "";
  return why ? refused(g, why) : run(g);
};
const runAll = async (gs) => {
  const rs = await Promise.all(gs.map(runGate));
  results.push(...rs);
  return rs;
};

const stage1 = await runAll(cheap);
const stopped = !keepGoing && stage1.some((r) => r.code !== 0);
const skipped = stopped ? heavy.map((g) => g.id) : [];
if (!stopped) {
  await runAll(heavyNow);
  await runAll(heavyLater);
}

const order = ALL.map((g) => g.id);
results.sort((a, b) => order.indexOf(a.g.id) - order.indexOf(b.g.id));
for (const r of results) console.log(summaryLine(r));
for (const id of skipped) console.log(`SKIP  ${id.padEnd(7)}     -   not run: ruff or tsc failed (use --keep-going to run it anyway)`);
const failed = results.filter((r) => r.code !== 0);
for (const r of failed) console.log(failureTail(r));
console.log(`\n${failed.length ? "GATES FAILED" : "ALL GATES PASS"} in ${((Date.now() - t0) / 1000).toFixed(1)} s  (${timings(results)})`);
process.exit(failed.length ? 1 : 0);
