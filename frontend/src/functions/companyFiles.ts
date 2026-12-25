/** The two files a company screen can save: the PDF report (DES, key P) and the forecast workbook (MODEL, key X). */
import { downloadBlob } from "../csv";
import { getBlob, qs } from "../net/core";

/** `M&M.NS` -> `M_M_NS`: a file name that every system accepts. */
const safeName = (symbol: string): string => symbol.replace(/[^A-Za-z0-9]/g, "_");

/** Asks the server for the file and saves it. Resolves to the file name; rejects with the server's own error. */
export const saveReport = async (symbol: string): Promise<string> =>
  downloadBlob(`REPORT_${safeName(symbol)}.pdf`, await getBlob(`/api/company/report${qs({ symbol })}`));

export const saveModel = async (params: Record<string, string | undefined> & { symbol: string }): Promise<string> =>
  downloadBlob(`MODEL_${safeName(params.symbol)}.xlsx`, await getBlob(`/api/company/model${qs({ ...params, fmt: "xlsx" })}`));
