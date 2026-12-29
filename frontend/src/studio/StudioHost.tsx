import { useEffect, useState, type ReactNode } from "react";
import type { Studio as StudioType } from "./index";

let loaded: typeof StudioType | undefined;

/** Downloads the shell. main.tsx calls it at start-up when GUI mode is the saved mode, so the download runs next to the first render. */
export const loadStudio = () =>
  import("./index").then((m) => {
    loaded = m.Studio;
    return m.Studio;
  });

/** Loads the GUI shell's chunk the first time it is chosen, so the other shells never pay for it. A failed download says so. */
export function StudioHost({ children }: { children?: ReactNode }) {
  const [Studio, setStudio] = useState<typeof StudioType | undefined>(() => loaded);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (Studio) return;
    loadStudio().then((S) => setStudio(() => S), (e: Error) => setError(e.message));
  }, [Studio]);
  if (error) return <div className="err">CANNOT LOAD THE GUI: {error}. RELOAD THE PAGE, OR PRESS ALT+G FOR ANOTHER MODE.</div>;
  return Studio ? <Studio>{children}</Studio> : null;
}
