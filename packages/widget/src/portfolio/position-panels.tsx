import { useEffect, useState } from "react";
import type {
  PortfolioPosition,
  PortfolioPositionResponse,
} from "@aomi-labs/client";
import { useOptionalPortfolio } from "./portfolio-context";

import type {
  PositionBlock as Block,
  PositionSlider as Slider,
} from "@aomi-labs/client";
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
  const peak = Math.max(...points) || 1;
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

type Analytics = NonNullable<PortfolioPositionResponse["analytics"]>;
type Inputs = Record<string, number>;

export function usePositionView(position?: PortfolioPosition) {
  const context = useOptionalPortfolio();
  const read = context?.readPosition;
  const key = position?.key;
  const identity = JSON.stringify([key, position?.updated_at]);
  const [selection, setSelection] = useState<{
    identity: string;
    inputs: Inputs;
  }>();
  const current = selection?.identity === identity ? selection : undefined;

  const inputs = current?.inputs ?? {};
  const [result, setResult] = useState<{
    identity: string;
    base: Analytics;
    data: Analytics;
    request?: typeof selection;
    read: typeof read;
  }>();
  const live =
    result?.identity === identity && result.read === read ? result : undefined;
  const snapshot = live?.base.snapshot;
  useEffect(() => {
    if (!key || !read) return;
    const abort = new AbortController();
    const controls = current?.inputs;
    const scenario = controls && Object.keys(controls).length > 0;
    if (snapshot && !current) return;
    const run = async () => {
      try {
        const response = await read(key, {
          analytics: snapshot ? { snapshot, controls } : {},
          signal: abort.signal,
        });
        if (abort.signal.aborted || response.position.key !== key) return;
        const data = response.analytics;
        if (!data) {
          if (snapshot) throw new Error("View unavailable");
          return;
        }
        if (!snapshot) {
          if (!data.view || !data.snapshot) return;
          setResult({ identity, read, base: data, data, request: undefined });
        } else {
          setResult((prev) =>
            prev?.identity === identity
              ? {
                  ...prev,
                  data:
                    data.status !== "fresh" || data.snapshot === snapshot
                      ? data
                      : { status: "stale" },
                  request: current,
                }
              : prev,
          );
        }
      } catch {
        if (!abort.signal.aborted && snapshot)
          setResult((prev) =>
            prev?.identity === identity
              ? { ...prev, data: { status: "unavailable" }, request: current }
              : prev,
          );
      }
    };
    const timer = setTimeout(run, scenario ? 160 : 0);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [identity, key, read, current, snapshot]);
  const view = live?.base.view;
  if (view?.version !== 1 || !Array.isArray(view.tabs) || !view.tabs.length)
    return {};
  const pending = !!live && live.request !== current;
  const data = live?.data;
  const sliders = view.tabs
    .flatMap((t) => t.blocks)
    .filter((b): b is Slider => b.type === "slider");
  const metrics =
    data?.status === "fresh" && !pending ? data.metrics : undefined;
  const formats = live?.base.formats ?? {};
  const setInputs = (next: Inputs) => setSelection({ identity, inputs: next });
  const panels = new Map(
    view.tabs.map((t) => [
      t.label,
      <div key={identity} className="space-y-3 pt-3">
        <div className="type-label text-aomi-muted flex items-center justify-between">
          {context?.positionTools?.(key!) ?? (
            <span>
              {pending
                ? "Updating…"
                : Object.keys(inputs).length
                  ? "Simulation"
                  : "Package estimates"}
            </span>
          )}
          {sliders.length > 0 && (
            <button
              type="button"
              className="text-aomi-accent-strong"
              onClick={() => setInputs({})}
            >
              Reset scenario
            </button>
          )}
        </div>
        {t.blocks.map((b, i) => (
          <div key={i}>{block(b)}</div>
        ))}
        {!metrics && !pending && (
          <p role="status" className="type-meta text-aomi-muted">
            {data?.status === "stale"
              ? "The last observation is stale. Refresh holdings for current estimates."
              : "Analytics unavailable. Your holdings are still shown."}
          </p>
        )}
      </div>,
    ]),
  );
  const prompt =
    metrics && snapshot && !pending
      ? `Explain this position using portfolio_read with view="positions", key=${key}, snapshot ${snapshot} and controls ${JSON.stringify(inputs)}. Treat scenarios as estimates.`
      : undefined;
  return { panels, prompt, fresh: !!metrics };
  function raw(value: string | number) {
    if (typeof value === "number" || !value.startsWith("$")) return value;
    const key = value.slice(1);
    const cell = metrics?.[key];
    return typeof cell === "number"
      ? cell / Number(formats[key]?.split(":")[1] ?? 1)
      : (cell ?? "—");
  }
  function format(value: string | number) {
    const n = raw(value);
    const spec =
      typeof value === "string" && value.startsWith("$")
        ? formats[value.slice(1)]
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
    if (!metrics && b.type !== "slider") return null;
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
                <dd className="break-all text-right tabular-nums">
                  {format(v)}
                </dd>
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
                {format(b.value)} / {format(b.limit)}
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
        if (!axis)
          return (
            <p>
              {format(b.value)} · {b.lower} – {b.upper}
            </p>
          );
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
}
