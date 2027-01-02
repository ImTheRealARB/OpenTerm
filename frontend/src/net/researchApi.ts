/** Table-shaped research functions: one call per family, `fn` is the backend route name. `fresh` (F5) skips the client cache. */
import type { TablePayload } from "../research/tablePayload";
import { get, TTL } from "./core";
import { filingsApi } from "./filingsApi";
import type { ConePoint } from "../chart/cone";
import type { AccountsPayload } from "../functions/faDeep";
import type { Envelope, EqsFundPayload } from "./types";

type Params = Record<string, string | undefined>;

export const researchApi = {
  /** EE, EEO, ANR, MGMT, IPO, ... (`/api/research/<fn>`). */
  get: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/research/${fn}`, params, TTL.m2, fresh),
  /** DCF, WACC, RV (`/api/valuation/<fn>`). */
  valuation: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/valuation/${fn}`, params, TTL.s30, fresh),
  /** Options, rates, futures (OMON, OV, OSA, YAS, CT, COT, ...). */
  deriv: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/deriv/${fn}`, params, TTL.m1, fresh),
  /** GP CONE (Phase 28): per-expiry 1 and 2 SD ranges from ATM IV. */
  cone: (symbol: string) =>
    get<Envelope<{ symbol: string; spot: number; label: string; points: ConePoint[] }>>("/api/deriv/cone", { symbol }, TTL.m1),
  /** Phase 29 fundamentals depth: GF EM DDIS SCORE FRM EQSBT IBQ REVS (`/api/fund/<fn>`). Filings change slowly: 2 minutes. */
  fund: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/fund/${fn}`, params, TTL.m2, fresh),
  /** EQS formula fields (MARGIN OPMARGIN ROE GROWTH DE) for every screener name that files with the SEC. One call, cached a day server side. */
  eqsFund: (fresh = false) => get<Envelope<EqsFundPayload>>("/api/fund/eqsfund", {}, TTL.m2, fresh),
  /** Phase 29 filings: FTS MA LEGAL BIO RELS ESG (`/api/filings/<fn>`, the client lives in filingsApi.ts). */
  filings: filingsApi.get,
  /** Phase 30 macro depth: MMR NOWC ECFC FOMC WB CRPR FWCV BTMM WCRS CDR CTM TSYS NRGF AGRI RE WPE (`/api/macrod/<fn>`). */
  macro: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/macrod/${fn}`, params, TTL.m2, fresh),
  /** Indian market: movers, DEALS, FLOWS, DLV, SECT, WEI FUT and the Indian side of FIL, HDS, OWN, ERN (`/api/india/<fn>`). */
  india: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/india/${fn}`, params, TTL.m1, fresh),
  /** Warnings about an Indian company for the company page. */
  risk: (symbol: string, fresh = false) => get<Envelope<unknown>>("/api/india/risk", { symbol }, TTL.m2, fresh),
  /** FA's deeper views: every table of a company's accounts in one answer. Short client cache: FA asks again while the server reads filings. */
  accounts: (symbol: string, basis: string, fresh = false) => get<Envelope<AccountsPayload>>("/api/company/accounts", { symbol, basis }, TTL.m1, fresh),
  /** Company tools: `compare` (COMP A B) and `model` (MODEL). */
  company: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/company/${fn}`, params, TTL.m1, fresh),
  /** Tables that belong to no family: `calendar` (CAL), `news/trends` (N TRENDS), `world/mfrank` (MF RANK). `fn` is the path under /api. */
  app: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/${fn}`, params, TTL.m1, fresh),
  /** Phase 31 QRY (`/api/query?q=`): the same answer the SDK and the Excel bridge read. Short client cache: a query is cheap to repeat. */
  query: (q: string, fresh = false) => get<Envelope<TablePayload>>("/api/query", { q }, TTL.s30, fresh),
  /** Phase 31 FLD: the QRY field catalog searched by words. */
  fields: (q: string) => get<Envelope<TablePayload>>("/api/query/fields", { q }, TTL.m2),
  /** Non-US curves, credit spreads and auctions (RATES views). */
  rates: (fn: string, params: Params, fresh = false) => get<Envelope<TablePayload>>(`/api/rates/${fn}`, params, TTL.m1, fresh),
};
