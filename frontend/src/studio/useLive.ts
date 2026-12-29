import { useEffect, useReducer } from "react";
import { useQuoteMap } from "../home/useQuoteMap";
import { symId } from "../state/symbols";
import { onTicks } from "../state/ticks";

const REPAINT_MS = 250; // four times a second is as fast as anyone reads a list; ticks can arrive far more often

/** Quotes for a short list of symbols, re-rendering at most every REPAINT_MS while they tick. Read values with `price`, `pct` ... of quoteRows. */
export function useLive(symbols: readonly string[]) {
  const map = useQuoteMap(symbols);
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  const key = symbols.join(",");
  useEffect(() => {
    const ids = key ? key.split(",").map(symId) : [];
    let timer = 0;
    const off = onTicks((batch) => {
      if (!timer && ids.some((id) => batch.has(id)))
        timer = window.setTimeout(() => {
          timer = 0;
          repaint();
        }, REPAINT_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [key]);
  return map;
}
