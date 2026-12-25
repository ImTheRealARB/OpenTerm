/** LIB: your own documents. U adds files, D removes one, `LIB words` finds the pages, `AI FILES question` writes an answer from them. */
import { aiApi } from "../net/aiApi";
import type { TableRow } from "../research/tablePayload";
import { refreshPanel } from "./panelRefresh";
import { makeResearchPanel } from "./ResearchPanel";

const ACCEPT = ".pdf,.docx,.xlsx,.txt,.md,.csv,.json,.htm,.html";

/** The row whose removal was asked once: the second D within a few seconds removes it. */
let armed: { id: string; until: number } | null = null;

function pickFiles(panelId: number, say: (text: string) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.multiple = true;
  input.accept = ACCEPT;
  input.dataset.testid = "lib-picker";
  input.onchange = async () => {
    const files = [...(input.files ?? [])];
    const failed: string[] = [];
    for (const [i, f] of files.entries()) {
      say(`READING ${f.name} (${i + 1} OF ${files.length})…`);
      try {
        await aiApi.libraryAdd(f);
      } catch (e) {
        failed.push(`${f.name}: ${(e as Error).message}`);
      }
    }
    refreshPanel(panelId);
    say(failed.length ? `NOT ADDED: ${failed.join(" · ")}` : `ADDED ${files.length} FILE${files.length === 1 ? "" : "S"}`);
  };
  input.click();
}

function remove(panelId: number, row: TableRow | undefined, say: (text: string) => void): void {
  if (typeof row?.id !== "string") return say("PICK A FILE FIRST");
  if (armed?.id !== row.id || armed.until < Date.now()) {
    armed = { id: row.id, until: Date.now() + 5000 };
    return say(`PRESS D AGAIN TO REMOVE ${String(row.name)} FROM THE LIBRARY (YOUR ORIGINAL FILE STAYS WHERE IT IS)`);
  }
  armed = null;
  aiApi.libraryRemove(row.id).then(
    () => {
      say(`REMOVED ${String(row.name)}`);
      refreshPanel(panelId);
    },
    (e: Error) => say(`NOT REMOVED: ${e.message}`),
  );
}

export default makeResearchPanel({
  fn: "library",
  api: "app",
  keys: "U ADD FILES · D REMOVE",
  params: (p): Record<string, string> => (p.args.length ? { q: p.args.join(" ") } : {}),
  onKey: (e, p, _d, say, row) => {
    const k = e.key.toLowerCase();
    if (k === "u") pickFiles(p.panelId, say);
    else if (k === "d" && !p.args.length) remove(p.panelId, row, say);
    else return false;
    return true;
  },
});
