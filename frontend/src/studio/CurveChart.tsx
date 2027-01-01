/**
 * A yield curve drawn as a curve (GUI mode): the yields of today as a line, those of a month ago as a dashed one behind it.
 * The maturities stand at equal distances, as on most printed curves: on a true time axis the first year would be a smudge at the left edge.
 * Plain SVG, because there is nothing here to pan or to zoom; the table below holds every figure.
 */
export interface Curve {
  label: string;
  /** One yield for each maturity, null where the source has none. */
  y: (number | null)[];
}

const W = 1000; // drawing units: the picture is stretched to the width it gets, the lines keep their thickness
const H = 200;

/** Round steps for the lines across: about four of them between the lowest and the highest yield. */
export function ticks(lo: number, hi: number): number[] {
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5].find((s) => (hi - lo) / s <= 5) ?? 10;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

export function CurveChart({ tenors, now, before }: { tenors: string[]; now: Curve; before?: Curve }) {
  const all = [...now.y, ...(before?.y ?? [])].filter((v): v is number => v != null);
  if (all.length < 2 || tenors.length < 2) return null;
  const marks = ticks(Math.min(...all), Math.max(...all));
  const [lo, hi] = [marks[0], marks[marks.length - 1]];
  const x = (i: number) => (i / (tenors.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = (c: Curve) => c.y.flatMap((v, i) => (v == null ? [] : [`${x(i).toFixed(1)},${y(v).toFixed(1)}`])).join(" ");
  return (
    <figure className="st-curve" data-testid="curve-chart" aria-label={`Yield curve, ${now.label}`}>
      <figcaption>
        <span className="now">{now.label}</span>
        {before && <span className="then">{before.label}</span>}
      </figcaption>
      <div className="st-curve-b">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {marks.map((v) => <line key={v} className="rule" x1="0" x2={W} y1={y(v)} y2={y(v)} />)}
          {before && <polyline className="then" points={line(before)} />}
          <polyline className="now" points={line(now)} />
        </svg>
        {marks.map((v) => <span key={v} className="y" style={{ top: `${(y(v) / H) * 100}%` }}>{v.toFixed(2)}</span>)}
        {tenors.map((t, i) => <span key={t} className="x" style={{ left: `${(x(i) / W) * 100}%` }}>{t}</span>)}
      </div>
    </figure>
  );
}
