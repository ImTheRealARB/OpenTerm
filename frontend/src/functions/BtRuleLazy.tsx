import { useEffect, useState, type ComponentType } from "react";
import { useGuiShell } from "../settings/runtime";

type Builder = ComponentType<{ onRun: (rule: string, symbol: string) => void; start?: string }>;
let cached: Builder | undefined;

/** Terminal mode only: loads the rule builder (its own chunk) after the empty BT panel shows. Keyboard only mode renders nothing. */
export function BtRuleLazy({ onRun, start }: { onRun: (rule: string, symbol: string) => void; start?: string }) {
  const gui = useGuiShell();
  // A function handed to useState is CALLED for the first value, so a component must be wrapped: without this the second visit crashed.
  const [Comp, setComp] = useState<Builder | undefined>(() => cached);
  useEffect(() => {
    if (!gui || Comp) return;
    let alive = true;
    import("./BtRuleBuilder")
      .then((m) => {
        cached = m.default;
        if (alive) setComp(() => m.default);
      })
      // Ignored on purpose: the GUI rule builder is an optional helper; the BT text command works without it and a later
      // visit to this panel tries the download again.
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [gui, Comp]);
  return gui && Comp ? <Comp onRun={onRun} start={start} /> : null;
}
