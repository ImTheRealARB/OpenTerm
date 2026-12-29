import type { Page } from "@playwright/test";

/**
 * Opens the app and waits until it is ready. Register page.route / routeWebSocket mocks first.
 * Every test gets a fresh browser context, so localStorage starts empty: no clear-and-reload needed.
 *
 * Shell mode: a brand-new user (empty localStorage, nothing on the server) starts in GUI mode, but the whole e2e suite
 * was written for the keyboard only shell. So by default this seeds the settings mirror (`openterm.settings`, see
 * settings/runtime.ts) with `{}`: "saved settings without a mode" means terminal. Pass `{ mode: "terminal" }` to get the
 * Terminal shell instead (the seed then stores `shell: "terminal"`).
 *
 * The seed runs before every page load of this page (including `page.reload()`), but only when nothing is stored
 * yet, so a mode switched during a test survives a reload, and a test that clears localStorage on purpose gets a
 * fresh seed on its next load.
 *
 * `startup`: seeded as "layout" so a new session restores the workspace like before; `home: true` leaves the default (the HOME page).
 * `settings` merges extra saved settings into the seed (e.g. `{ tape: true }`).
 *
 * `welcome: true` leaves the first-run welcome card unseeded, so a Terminal mode test sees it once (default: already seen).
 */
export async function openApp(page: Page, opts: { mode?: "keyboard" | "terminal" | "gui"; welcome?: boolean; tabs?: boolean; statusBar?: boolean; home?: boolean; settings?: Record<string, unknown> } = {}) {
  // `startup: "layout"` keeps the old behaviour (restore the saved workspace) so every existing test still starts on its own panel;
  // the default startup is the HOME page, which only the HOME spec wants (`home: true`, or `settings` for extra saved settings).
  const settings = { ...(opts.mode && opts.mode !== "keyboard" ? { shell: opts.mode } : {}), ...(opts.home ? {} : { startup: "layout" }), ...(opts.settings ?? {}) };
  const seedWelcomed = !opts.welcome;
  // Terminal mode shows panels as tabs by default; older tests expect tiles, so they start with tabs off unless `tabs: true`.
  const seedTabs = opts.tabs ? "1" : "0";
  // Terminal mode hides the bottom status bar by default (the mode switch lives in it), so tests start with it ON unless `statusBar: false`.
  const seedStatus = opts.statusBar === false ? "0" : "1";
  await page.addInitScript(({ seed, seedWelcomed, seedTabs, seedStatus }) => {
    try {
      if (localStorage.getItem("openterm.statusBarShown") === null) localStorage.setItem("openterm.statusBarShown", seedStatus);
      // The first-run welcome card (Terminal mode, localStorage `openterm.welcomed`) would cover the workspace in every GUI test,
      // so it counts as already seen unless the test asks for it with `welcome: true`.
      if (seedWelcomed && localStorage.getItem("openterm.welcomed") === null) localStorage.setItem("openterm.welcomed", "1");
      if (localStorage.getItem("openterm.guiTabs") === null) localStorage.setItem("openterm.guiTabs", seedTabs);
      if (localStorage.getItem("openterm.settings") === null) {
        // updatedAt 0 + dirty false: this is not an edit, so settings sync neither pushes it nor treats it as newer than the server's copy.
        localStorage.setItem("openterm.settings", JSON.stringify({ settings: seed, updatedAt: 0, dirty: false }));
      }
    } catch {
      /* storage unavailable: the app then starts in its default shell */
    }
  }, { seed: settings, seedWelcomed, seedTabs, seedStatus });
  await page.goto("/");
  await page.waitForFunction(() => window.__openterm_perf?.ready);
}
