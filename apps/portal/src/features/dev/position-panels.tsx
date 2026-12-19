import { useState } from "react";

type Slider = {
  type: "slider";
  key: string;
  label: string;
  min: number;
  max: number;
  initial: number;
  step: number;
  unit: string;
};
type Block =
  | Slider
  | { type: "metric"; label: string; value: string; hint?: string }
  | { type: "rows"; rows: [string, string][] }
  | { type: "note"; text: string }
  | {
      type: "gauge";
      label: string;
      value: string | number;
      limit: string | number;
    }
  | { type: "bars"; points: number[]; label: string }
  | {
      type: "range";
      points: number[];
      lower: number;
      upper: number;
      value: string;
    };
type Snapshot =
  | { status: "ready"; keys: string[]; values: (string | number)[][] }
  | { status: "stale" | "unavailable" };
type Bundle = {
  positionKey: string;
  view: { version: 1; tabs: { label: string; blocks: Block[] }[] };
  formats: Record<string, string>;
  states: Record<string, Snapshot>;
};
// Only SDK-validated, locally compiled bundles are included in this dev route.
const views = import.meta.glob<Bundle>("./views/*.json", {
  eager: true,
  import: "default",
});
const bundles = new Map(
  Object.values(views).map((bundle) => [bundle.positionKey, bundle]),
);
const names: Record<string, string> = {
  default: "Baseline",
  near: "Near liquidation",
  stale: "Stale data",
  unavailable: "Unavailable",
};
const clamp = (n: number) => Math.min(100, Math.max(0, n));
function Chart({
  points,
  band,
  label,
}: {
  points: number[];
  band?: [number, number, number];
  label: string;
}) {
  const peak = Math.max(...points, 1);
  return (
    <figure className="space-y-1">
      <figcaption className="type-meta text-aomi-muted">{label}</figcaption>
      <div
        className={
          band
            ? "relative flex h-20 items-end gap-0.5"
            : "relative mt-6 flex h-20 items-end gap-0.5"
        }
        role="img"
        aria-label={label}
      >
        {points.map((n, i) => {
          const x = ((i + 0.5) * 100) / points.length;
          const lit = !band || (x >= band[0] && x < band[1]);
          return (
            <div
              key={i}
              className={`relative flex-1 rounded-t-sm ${lit ? "bg-aomi-accent-strong" : "bg-aomi-border"}`}
              style={{
                height: (n / peak) * 100 + "%",
                opacity: band ? 0.72 : 1,
              }}
            >
              {!band && (
                <span className="type-label text-aomi-fg absolute inset-x-0 -top-5 text-center">
                  {n.toFixed(2)}
                </span>
              )}
            </div>
          );
        })}
        {band &&
          band.map((x, i) => (
            <span
              key={i}
              className={
                i === 2
                  ? "border-aomi-fg absolute inset-y-0 border-l-2"
                  : "border-aomi-muted absolute inset-y-0 border-l border-dashed"
              }
              style={{ left: clamp(x) + "%" }}
            />
          ))}
      </div>
    </figure>
  );
}
function Panel({ bundle, blocks }: { bundle: Bundle; blocks: Block[] }) {
  const [mode, setMode] = useState("default");
  const [inputs, setInputs] = useState<Record<string, number>>({});
  const snapshot = bundle.states[mode];
  const sliders = bundle.view.tabs
    .flatMap((t) => t.blocks)
    .filter((b): b is Slider => b.type === "slider");
  // The compiler enumerates axes in view order, last slider varying fastest.
  const index = sliders.reduce(
    (offset, s) =>
      offset * (1 + Math.round((s.max - s.min) / s.step)) +
      Math.round(((inputs[s.key] ?? s.initial) - s.min) / s.step),
    0,
  );
  const row = snapshot?.status === "ready" ? snapshot.values[index] : undefined;
  function raw(value: string | number) {
    if (typeof value === "number" || !value.startsWith("$")) return value;
    const key = value.slice(1);
    const cell =
      snapshot?.status === "ready"
        ? row?.[snapshot.keys.indexOf(key)]
        : undefined;
    return typeof cell === "number"
      ? cell / Number(bundle.formats[key]?.split(":")[1] ?? 1)
      : (cell ?? "—");
  }
  function format(value: string | number) {
    const n = raw(value);
    const spec =
      typeof value === "string" && value.startsWith("$")
        ? bundle.formats[value.slice(1)]
        : undefined;
    if (typeof n !== "number" || !spec) return n;
    const [unit, , precision] = spec.split(":");
    const digits = n.toLocaleString("en-US", {
      minimumFractionDigits: Number(precision),
      maximumFractionDigits: Number(precision),
    });
    return unit === "$"
      ? "$" + digits
      : digits + (unit === "%" ? "%" : " " + unit);
  }
  function block(b: Block) {
    switch (b.type) {
      case "note":
        return <p className="type-meta text-aomi-muted">{b.text}</p>;
      case "metric":
        return (
          <div>
            <p className="type-meta text-aomi-muted">{b.label}</p>
            <strong className="type-title font-semibold tabular-nums">
              {format(b.value)}
            </strong>
            {b.hint && <p className="type-meta text-aomi-muted">{b.hint}</p>}
          </div>
        );
      case "rows":
        return (
          <dl className="divide-aomi-border-soft divide-y">
            {b.rows.map(([k, v]) => (
              <div
                key={k}
                className="type-meta flex justify-between gap-2 py-1.5"
              >
                <dt className="text-aomi-muted">{k}</dt>
                <dd className="text-right tabular-nums">{format(v)}</dd>
              </div>
            ))}
          </dl>
        );
      case "gauge": {
        const v = Number(raw(b.value)),
          limit = Number(raw(b.limit));
        return (
          <div>
            <div className="type-meta flex justify-between">
              <span>{b.label}</span>
              <span>
                {format(b.value)} / {limit}%
              </span>
            </div>
            <div className="bg-aomi-surface-2 relative mt-2 h-2 rounded-full">
              <div
                className={`h-full rounded-full ${v >= limit - 5 ? "bg-aomi-warning" : "bg-aomi-accent-strong"}`}
                style={{ width: clamp(v) + "%" }}
              />
              <span
                className="border-aomi-fg absolute -top-1 h-4 border-l-2"
                style={{ left: clamp(limit) + "%" }}
              />
            </div>
          </div>
        );
      }
      case "slider": {
        const value = inputs[b.key] ?? b.initial;
        return (
          <label className="type-meta block">
            <span className="flex justify-between">
              <span>{b.label}</span>
              <span className="text-aomi-accent-strong tabular-nums">
                {value} {b.unit}
              </span>
            </span>
            <input
              type="range"
              className="text-aomi-accent-strong w-full cursor-pointer accent-current"
              aria-label={b.label}
              min={b.min}
              max={b.max}
              step={b.step}
              value={value}
              onChange={(e) =>
                setInputs({ ...inputs, [b.key]: e.currentTarget.valueAsNumber })
              }
            />
          </label>
        );
      }
      case "bars":
        return (
          <div className="pt-2">
            <Chart label={b.label} points={b.points} />
          </div>
        );
      case "range": {
        const axis = sliders.find((s) => "$" + s.key === b.value);
        if (!axis) return null;
        const pos = (n: number) =>
          (100 * (n - axis.min)) / (axis.max - axis.min);
        return (
          <Chart
            label={`Liquidity · ${b.lower} – ${b.upper} ${axis.unit} · marker at ${raw(b.value)}`}
            points={b.points}
            band={[pos(b.lower), pos(b.upper), pos(Number(raw(b.value)))]}
          />
        );
      }
    }
  }
  return (
    <div className="space-y-3 pt-3">
      <div className="type-label text-aomi-muted flex items-center justify-between">
        <label>
          Fixture{" "}
          <select
            className="bg-aomi-surface-2 text-aomi-fg rounded-control px-2 py-1"
            aria-label="Fixture state"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setInputs({});
            }}
          >
            {Object.keys(bundle.states).map((key) => (
              <option key={key} value={key}>
                {names[key] ?? key}
              </option>
            ))}
          </select>
        </label>
        {sliders.length > 0 && row && (
          <button
            type="button"
            className="text-aomi-accent-strong"
            onClick={() => setInputs({})}
          >
            Reset scenario
          </button>
        )}
      </div>
      {row ? (
        blocks.map((b, i) => <div key={i}>{block(b)}</div>)
      ) : (
        <p role="status" className="type-meta text-aomi-muted">
          {snapshot?.status === "stale"
            ? "The last observation is 10 minutes old. Estimates are hidden until the data refreshes."
            : "Analytics unavailable. Your holdings are still shown."}
        </p>
      )}
    </div>
  );
}
export function positionPanels(key: string) {
  const bundle = bundles.get(key);
  if (bundle?.view.version !== 1) return undefined;
  return new Map(
    bundle.view.tabs.map((t) => [
      t.label,
      <Panel key={key} bundle={bundle} blocks={t.blocks} />,
    ]),
  );
}
