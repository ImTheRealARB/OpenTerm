import { fmtAge } from "../format";
import type { NewsItem } from "../net/types";
import { safeHttpUrl } from "../safeUrl";
import { useStudio } from "../settings/runtime";
import { plainPublisher } from "./plainSource";
import "./headline.css";

/**
 * One headline row: source, age, title. Shared by HOME's news blocks and the company page (DES), so a headline looks and opens
 * the same everywhere. A click opens the publisher's page in a new tab; the article text is never fetched or shown here.
 * A link that is not http(s) is shown as plain text, never as a link (audit C-05).
 */
export function Headline({ item, on, onPick }: { item: NewsItem; /** the row under the keyboard cursor */ on: boolean; onPick: () => void }) {
  const gui = useStudio(); // normal letters there, capitals in the terminal modes
  const from = item.publisher ?? item.source ?? "";
  const cells = (
    <>
      <span className="hn-s">{gui ? plainPublisher(from) : from.toUpperCase()}</span>
      <span className="hn-a">{item.published ? fmtAge(Math.max(0, Date.now() / 1000 - item.published)) : "–"}</span>
      <span className="hn-t">{item.title}</span>
    </>
  );
  const cls = "hr hn" + (on ? " on" : "");
  const href = safeHttpUrl(item.url);
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls} aria-selected={on} title={item.title} onClick={onPick}>
      {cells}
    </a>
  ) : (
    <div className={cls} aria-selected={on} title={item.title} onClick={onPick}>
      {cells}
    </div>
  );
}
