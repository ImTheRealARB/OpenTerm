/**
 * The slot for what happens when a company's name in a table is clicked. GUI mode fills it while it is on screen (studio/company.ts) and the
 * table (Grid.tsx) asks it, so the table never imports the shell. Empty in the other two modes: there a click only selects the row, as always.
 */
import { createStore } from "../state/store";

export interface SymbolLinks {
  /** Shows the company's page. */
  open(symbol: string): void;
  /** Everything else one can do with it, as a menu at a point of the window. */
  menu(symbol: string, x: number, y: number): void;
}
export const symbolLinks = createStore<SymbolLinks | null>(null);
