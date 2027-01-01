import { useEffect, useRef, useState } from "react";
import type { ChartOverlayProps } from "../chart/guiParts";
import { typedLength } from "../chart/guiParts";
import { chooseLength, chooseRange } from "./actions";
import { parseLength } from "./length";

/** The small box that opens when a number is typed on the chart: "15" and Enter give 15-minute candles. */
export function QuickLength({ chart, first }: { chart: ChartOverlayProps; first: string }) {
  const [text, setText] = useState(first);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current!.focus(), []); // the caret stands after the first digit, so typing goes on
  const close = () => typedLength.set(() => null);
  const got = parseLength(text);
  return (
    <form
      className="st-ql" data-testid="quick-length"
      onSubmit={(e) => {
        e.preventDefault();
        if (!got) return;
        close();
        if (got.kind === "length") chooseLength(chart.panelId, got.token);
        else chooseRange(chart.panelId, got.range);
      }}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        e.stopPropagation();
        if (e.key === "Escape") close();
      }}
    >
      <input ref={field} aria-label="Candle length" value={text} maxLength={8} autoComplete="off" spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={close} />
      <span role="status">{got ? <>{got.label} · <kbd>Enter</kbd></> : "Try 15, 4h, 1D, 1W or 5Y"}</span>
    </form>
  );
}
