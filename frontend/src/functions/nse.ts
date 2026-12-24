/** An NSE-listed company in the Yahoo spelling the app uses everywhere (RELIANCE.NS). Its own file, so DES does not load the table panel for it. */
export const isNse = (symbol: string | undefined): boolean => !!symbol && symbol.toUpperCase().endsWith(".NS");
