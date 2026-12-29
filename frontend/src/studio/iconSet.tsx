import { iconPick } from "../chart/guiParts";

/**
 * The symbols of the ICON tool. All are ordinary characters of the user's own fonts, so there is nothing to download. The first groups
 * end with U+FE0E ("show as text"): those take the drawing's colour. The last one keeps the colours of its own.
 */
const plain = (s: string) => s + "\uFE0E";
export const ICON_SETS: { title: string; icons: [string, string][] }[] = [
  {
    title: "Signals",
    icons: ([["★", "Star"], ["▲", "Up"], ["▼", "Down"], ["◀", "Left"], ["▶", "Right"], ["●", "Dot"], ["■", "Square"], ["◆", "Diamond"], ["✔", "Check"], ["✖", "Cross"], ["⚑", "Flag"], ["⚠", "Warning"], ["⚡", "Lightning"], ["♥", "Heart"], ["☀", "Sun"], ["☂", "Umbrella"]] as [string, string][]).map(([c, n]) => [c === "★" ? c : plain(c), n]),
  },
  {
    title: "Numbers and money",
    icons: [["①", "One"], ["②", "Two"], ["③", "Three"], ["④", "Four"], ["⑤", "Five"], ["₹", "Rupee"], ["$", "Dollar"], ["€", "Euro"], ["£", "Pound"], ["¥", "Yen"], ["%", "Percent"], ["?", "Question"], ["!", "Exclamation"], ["B", "Buy"], ["S", "Sell"], ["E", "Earnings"]],
  },
  {
    title: "Emoji",
    icons: [["🚀", "Rocket"], ["🔥", "Fire"], ["💰", "Money bag"], ["📈", "Rising chart"], ["📉", "Falling chart"], ["🎯", "Target"], ["🐂", "Bull"], ["🐻", "Bear"], ["💎", "Gem"], ["👀", "Eyes"], ["👍", "Thumb up"], ["👎", "Thumb down"], ["🎉", "Party"], ["🤔", "Thinking"], ["⏰", "Alarm clock"], ["📌", "Pin"]],
  },
];

export function IconGrid({ now, onPick }: { now: string; onPick: (icon: string) => void }) {
  return (
    <div className="st-icons">
      {ICON_SETS.map((s) => (
        <div key={s.title} role="group" aria-label={s.title}>
          <div className="st-sec-t">{s.title}</div>
          {s.icons.map(([c, name]) => (
            <button key={c} type="button" role="menuitem" aria-label={name} title={name} className={c === now ? "on" : ""} onClick={() => { iconPick.set(() => c); onPick(c); }}>{c}</button>
          ))}
        </div>
      ))}
    </div>
  );
}
