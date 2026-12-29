/** The paper order ticket's shared state: what it opens with, and which part of the account the bottom panel shows. */
import { EMPTY_DRAFT, type Draft } from "../functions/ordModel";
import { createStore } from "../state/store";
import { openSide } from "./state";

/** What the ticket starts with. `n` goes up with every opening, so asking again for the same order starts a fresh ticket. */
export const ticketSeed = createStore<{ n: number; draft: Draft }>({ n: 0, draft: EMPTY_DRAFT });
export function openTicket(patch: Partial<Draft>): void {
  ticketSeed.set((s) => ({ n: s.n + 1, draft: { ...EMPTY_DRAFT, ...patch } }));
  openSide("order");
}

export const ACCOUNT_TABS = ["Positions", "Orders", "Fills today", "Log", "Limits"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];
export const accountTab = createStore<AccountTab>("Positions");
