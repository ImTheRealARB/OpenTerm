/** Kite Connect (read-only data source). Login is `/api/kite/login`, opened in a new tab; the api key never reaches this app. */
import { send } from "./core";
import type { KiteCliStatus, KiteStatus } from "./types";

export const kiteApi = {
  loginUrl: "/api/kite/login",
  status: () => send<KiteStatus>("GET", "/api/kite/status"),
  logout: () => send<KiteStatus>("POST", "/api/kite/logout"),
  /** `check` looks for the program again and asks it for one price, which settles whether the sign-in works. */
  cli: (check = false) => send<KiteCliStatus>("GET", `/api/kite/cli${check ? "?check=1" : ""}`),
  /** Opens a terminal window on this computer with Zerodha's own sign-in. */
  cliLogin: () => send<KiteCliStatus>("POST", "/api/kite/cli/login"),
};
