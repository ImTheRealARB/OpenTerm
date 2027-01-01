import { useEffect, useState } from "react";
import { errMessage } from "../net/errText";

/**
 * The indicator window with its list of 109 formulas is a file of its own. Nobody sees it in the first second, so the start does not wait for it.
 * The shell asks for it as soon as the browser has nothing else to do, so the first click finds it there.
 */
let Window: typeof import("./IndicatorsDialog").IndicatorsDialog | undefined;
const load = () => import("./IndicatorsDialog").then((m) => (Window = m.IndicatorsDialog));
const idle = typeof requestIdleCallback === "function" ? requestIdleCallback : (cb: () => void) => setTimeout(cb, 300);
if (typeof window !== "undefined") idle(() => void load().catch(() => {})); // a failure is reported when the window is opened

export function IndicatorsDialog() {
  const [View, setView] = useState(() => Window);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!View) load().then((V) => setView(() => V), (e) => setError(errMessage(e)));
  }, [View]);
  if (error) return <div className="err" role="alert">Cannot load the indicators: {error}</div>;
  return View ? <View /> : null;
}
