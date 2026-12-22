import { toggleSidebar, useSidebarHidden } from "./sidebarState";
import { setTabs, useTabsOn } from "./tabsState";

/**
 * The two window-layout buttons: show / hide the sidebar, and tabs / tiles. They sit at the top of the sidebar while it is open and
 * at the left of the menu bar while it is hidden, so they never need a row of their own (they used to hold a nearly empty bar open).
 */
export function ShellToggles() {
  const hidden = useSidebarHidden();
  const tabsOn = useTabsOn();
  return (
    <>
      <button type="button" className="gm-side" data-testid="sidebar-toggle" aria-pressed={!hidden} title="Show or hide the sidebar" onClick={toggleSidebar}>
        {hidden ? "▸" : "◂"} Sidebar
      </button>
      <button type="button" className="gm-side" data-testid="layout-toggle" title={tabsOn ? "Show the open panels side by side" : "Show the open panels as tabs"} onClick={() => setTabs(!tabsOn)}>
        {tabsOn ? "Tiles" : "Tabs"}
      </button>
    </>
  );
}
