import { tokenChainLabel } from "@aomi-labs/client";
import { formatUnits, parseUnits } from "viem";
import { traceIcon } from "@/thread/trace-icons";
import { formatUsd, groupedExact, shownAmount } from "@aomi-labs/client/trace";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { CheckIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import type { useChoices } from "./options";
import {
  amountDraft,
  splitShares,
  type Answer,
  type Field,
} from "@aomi-labs/client/viem";

type Props = {
  choices: ReturnType<typeof useChoices>;
  sharedWallet?: boolean;
  field: Field;
  draft: Answer;
  change: (value: Answer) => void;
};

const quarters = [25, 50, 75];

function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  stops,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number | string;
  stops?: number[];
  change: (n: number) => void;
}) {
  const pointer = useRef(false);
  const progress = Math.min(
    100,
    Math.max(0, (100 * (value - min)) / (max - min)),
  );
  return (
    <div className="relative my-1 flex h-8 items-center px-2">
      <input
        type="range"
        aria-label={label + " slider"}
        min={min}
        max={max}
        step={step}
        value={value}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
        onPointerDown={() => {
          pointer.current = true;
        }}
        onPointerUp={() => {
          pointer.current = false;
        }}
        onPointerCancel={() => {
          pointer.current = false;
        }}
        onKeyDown={() => {
          pointer.current = false;
        }}
        onChange={(e) => {
          const n = e.currentTarget.valueAsNumber;
          // Only attract pointer drags. Arrow keys must be able to leave a stop.
          const near =
            pointer.current && n > min && n < max
              ? stops?.find((stop) => Math.abs(stop - n) <= (max - min) * 0.012)
              : undefined;
          change(near ?? n);
        }}
      />
      <div
        aria-hidden
        className="bg-aomi-surface-2 relative h-1.5 w-full rounded-full peer-focus-visible:[&>b]:outline-2 peer-focus-visible:[&>b]:outline-offset-2"
      >
        <span
          className="bg-aomi-accent-strong absolute inset-y-0 rounded-full"
          style={{ width: progress + "%" }}
        />
        {(
          stops?.map((stop) => (100 * (stop - min)) / (max - min)) ?? quarters
        ).map((n) => (
          <i
            key={n}
            className={cn(
              "absolute top-1/2 size-[3px] -translate-1/2 rounded-full",
              progress >= n ? "bg-aomi-bg" : "bg-aomi-muted",
            )}
            style={{ left: n + "%" }}
          />
        ))}
        <b
          className="border-aomi-accent-strong bg-aomi-bg absolute top-1/2 size-4 -translate-1/2 rounded-full border-[4px] shadow-sm"
          style={{ left: progress + "%" }}
        />
      </div>
    </div>
  );
}

function QuantityField({ field, draft, change, choices }: Props) {
  const [editing, setEditing] = useState(false);
  const [fromSlider, setFromSlider] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Expanding a compact preset replaces the input value and resets its caret.
  // Select after that render so typing replaces the whole preset.
  useLayoutEffect(() => {
    if (editing && fromSlider) input.current?.select();
  }, [editing, fromSlider]);
  const hintId = useId();
  const q = field.quantity!;
  const split = field.field_type === "split";
  const symbol = q.token.replace(/^(?:asset|token):/, "");
  if (split) {
    const percent = typeof draft === "number" ? draft : 50;
    const shares = q.max ? splitShares(q, percent) : undefined;
    return (
      <>
        <div className="divide-aomi-border grid grid-cols-2 divide-x">
          {choices.map(({ id, label, Icon, description }, i) => (
            <div
              key={id}
              className="min-w-0 px-3 first:pl-0 last:pr-0 last:text-right last:[&>div]:justify-end"
            >
              <div className="type-row flex items-center gap-2">
                {Icon && <Icon className="size-5 shrink-0" />}
                {label}
              </div>
              {description && (
                <div className="type-meta text-aomi-muted">{description}</div>
              )}
              <div className="type-title mt-2 tabular-nums">
                {i ? 100 - percent : percent}%
              </div>
              {shares && (
                <div
                  className="type-meta text-aomi-muted break-all"
                  title={shares[i] + " " + symbol}
                >
                  {shownAmount(shares[i])} {symbol}
                </div>
              )}
            </div>
          ))}
        </div>
        <Slider
          label={field.label}
          value={percent}
          stops={quarters}
          change={change}
        />
        {/* Inset like the slider, so each choice sits under its dot. */}
        <div className="relative mx-2 h-7">
          {quarters.map((n) => (
            <AomiButton
              key={n}
              size="sm"
              className="absolute -translate-x-1/2"
              style={{ left: n + "%" }}
              variant={draft === n ? "secondary" : "ghost"}
              onClick={() => change(n)}
            >
              {n} / {100 - n}
            </AomiButton>
          ))}
        </div>
      </>
    );
  }
  const { Icon, priceUsd } = choices[0];
  const text = String(draft ?? "");
  const { units: parsed, hint } = amountDraft(text, q);
  const usd =
    parsed !== undefined && priceUsd != null && priceUsd > 0
      ? Number(text) * priceUsd
      : undefined;
  const max = q.max ? parseUnits(q.max, q.decimals) : undefined;
  const min = q.min ? parseUnits(q.min, q.decimals) : BigInt(0);
  const amount = parsed ?? min;
  const setUnits = (n: bigint) => {
    setFromSlider(true);
    change(formatUnits(n, q.decimals));
  };
  const bounded = max !== undefined && max > min;
  // Keep the same decimal columns across a drag, including exact presets.
  // Editing and submission always use the full token amount.
  const dropped = bounded
    ? Math.min(q.decimals, Math.max(0, (max - min).toString().length - 4))
    : 0;
  const scale = BigInt(10) ** BigInt(dropped);
  const places = q.decimals - dropped;
  const [whole, fraction = ""] = text.split(".");
  const preview =
    fromSlider && parsed !== undefined && parsed >= scale
      ? whole +
        (places ? "." + fraction.slice(0, places).padEnd(places, "0") : "")
      : text;
  const display = editing ? text : groupedExact(preview);
  const steps = bounded ? Math.min(100, Number(max - min)) : 100;
  const percent = bounded
    ? Number((amount * BigInt(10000) + max / BigInt(2)) / max) / 100
    : 0;
  const toStep = (n: bigint) =>
    bounded
      ? Math.round(Number((n - min) * BigInt(steps)) / Number(max - min))
      : 0;
  // Buttons are fractions of the maximum, even when the track starts above zero.
  const presets = [...quarters, 100].map((n) => {
    const target = ((max ?? BigInt(0)) * BigInt(n)) / BigInt(100);
    return { n, target, step: toStep(target) };
  });
  const stops = new Map(
    presets
      .filter(({ step }) => step > 0 && step < steps)
      .map(({ step, target }) => [step, target]),
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <label className="flex min-h-10 max-w-full min-w-0 items-center gap-2">
            {Icon && <Icon className="size-6 shrink-0" />}
            <input
              ref={input}
              aria-label={field.label}
              aria-invalid={Boolean(hint)}
              aria-describedby={hint ? hintId : undefined}
              title={
                preview !== text ? groupedExact(text) + " " + symbol : undefined
              }
              inputMode="decimal"
              placeholder="0"
              value={display}
              onFocus={() => setEditing(true)}
              onBlur={() => setEditing(false)}
              onChange={(e) => {
                setFromSlider(false);
                change(e.target.value);
              }}
              style={{ width: Math.max(1, display.length) + 0.25 + "ch" }}
              className={cn(
                "focus:border-aomi-field-ring [field-sizing:content] min-w-0 border-b border-transparent bg-transparent tabular-nums outline-none supports-[field-sizing:content]:!w-auto",
                hint && "text-aomi-danger",
                display.length > 10 ? "type-title" : "type-amount",
              )}
            />
            <span className="type-section-page text-aomi-muted max-w-[40cqw] shrink-0 truncate">
              {symbol}
            </span>
          </label>
          {hint ? (
            <span
              id={hintId}
              role="status"
              className="type-meta text-aomi-muted min-w-0 [overflow-wrap:anywhere]"
            >
              {hint}
            </span>
          ) : usd != null && Number.isFinite(usd) && usd > 0 ? (
            <span className="type-body text-aomi-muted max-w-full truncate tabular-nums">
              {usd < 0.01 ? "<$0.01" : "≈ " + formatUsd(usd)}
            </span>
          ) : null}
        </div>
        {bounded && (
          <div className="ml-auto flex gap-1">
            {presets.map(({ n, target }) => (
              <AomiButton
                size="sm"
                key={n}
                className="px-2.5"
                variant={parsed === target ? "primary" : "secondary"}
                disabled={!target || target < min}
                onClick={() => setUnits(target)}
              >
                {n === 100 ? "Max" : n + "%"}
              </AomiButton>
            ))}
          </div>
        )}
      </div>
      {bounded && (
        <>
          <Slider
            label={field.label}
            value={toStep(amount)}
            stops={[...stops.keys()]}
            max={steps}
            change={(n) => {
              const preset = stops.get(n);
              if (preset !== undefined) return setUnits(preset);
              const raw = min + ((max - min) * BigInt(n)) / BigInt(steps);
              const stepped = (raw / scale) * scale;
              setUnits(n === steps || stepped <= min ? raw : stepped);
            }}
          />
          <div className="type-meta text-aomi-muted grid grid-cols-[1fr_auto_1fr] items-center tabular-nums">
            <span title={q.min ?? undefined}>
              {q.min ? shownAmount(q.min, "up") : "0"}
            </span>
            <span className="text-aomi-fg">
              {parsed !== undefined ? percent + "%" : ""}
            </span>
            <span
              className="justify-self-end text-right"
              title={q.max ?? undefined}
            >
              {shownAmount(q.max!, "down")} available
            </span>
          </div>
        </>
      )}
    </>
  );
}

function Choices({ field, draft, change, choices, sharedWallet }: Props) {
  const multi = field.field_type === "multi_select";
  const yesNo = field.field_type === "boolean";
  const selected = Array.isArray(draft) ? draft : [];
  const grid =
    choices.length >= 2 &&
    choices.length <= 4 &&
    choices.every(
      (o) =>
        !o.chain &&
        !o.holding &&
        !o.badge &&
        o.label.length <= 20 &&
        (o.description?.length ?? 0) <= 28,
    );
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-0.5",
        grid ? "gap-2 @min-[22rem]:grid-cols-2" : "-mx-2.5",
      )}
    >
      {choices.map(
        ({
          id,
          label,
          description,
          badge,
          Icon,
          holding,
          usd,
          detail,
          chain,
          wallet,
          WalletIcon,
        }) => {
          const ChainIcon = chain && traceIcon("chain:" + chain);
          const value = yesNo ? id === "yes" : id;
          const active = multi ? selected.includes(id) : draft === value;
          return (
            <button
              type="button"
              key={id}
              aria-pressed={active}
              onClick={() =>
                change(
                  multi
                    ? active
                      ? selected.filter((s) => s !== id)
                      : [...selected, id]
                    : active && !field.required
                      ? undefined
                      : value,
                )
              }
              title={detail}
              className={cn(
                "rounded-control duration-fast ease-aomi flex min-h-12 min-w-0 cursor-pointer items-center gap-2.5 px-2.5 py-2 text-left transition-colors motion-reduce:transition-none",
                grid && "border-aomi-border border",
                grid && active && "border-aomi-fg",
                active ? "bg-aomi-surface-2" : "hover:bg-aomi-hover",
              )}
            >
              {Icon && <Icon className="size-5 shrink-0" />}
              <span className="type-row min-w-0 flex-1 [overflow-wrap:anywhere]">
                {chain ? (
                  <span className="block truncate">{label}</span>
                ) : (
                  label
                )}
                {badge && (
                  <span className="type-meta text-aomi-muted ml-2">
                    {badge}
                  </span>
                )}
                {chain && (
                  <span className="type-meta text-aomi-muted flex flex-wrap items-center gap-x-1">
                    {ChainIcon && <ChainIcon className="size-3" />}
                    <span className="truncate">{tokenChainLabel(chain)}</span>
                    {wallet && !sharedWallet && (
                      <>
                        {" "}
                        · {WalletIcon && <WalletIcon className="size-3" />}
                        <span className="truncate">{wallet}</span>
                      </>
                    )}
                    {description && (
                      <span className="truncate">· {description}</span>
                    )}
                  </span>
                )}
                {!chain && description && (
                  <span className="type-meta text-aomi-muted block">
                    {description}
                  </span>
                )}
              </span>
              {holding && (
                <span className="type-row max-w-[46%] text-right [overflow-wrap:anywhere] tabular-nums">
                  {holding}
                  {usd && (
                    <span className="type-meta text-aomi-muted block">
                      {usd}
                    </span>
                  )}
                </span>
              )}
              <span
                aria-hidden
                className={cn(
                  "duration-fast ease-aomi grid size-4 shrink-0 place-items-center border transition-colors motion-reduce:transition-none",
                  multi ? "rounded-check" : "rounded-full",
                  active
                    ? "border-aomi-accent-strong bg-aomi-accent-strong text-aomi-bg"
                    : "border-aomi-muted-soft",
                )}
              >
                <span
                  className={cn(
                    "duration-fast ease-aomi transition-[scale,opacity] motion-reduce:transition-none",
                    !active && "scale-50 opacity-0",
                  )}
                >
                  {multi ? (
                    <CheckIcon weight="bold" className="size-3" />
                  ) : (
                    <span className="bg-aomi-bg block size-1.5 rounded-full" />
                  )}
                </span>
              </span>
            </button>
          );
        },
      )}
    </div>
  );
}

function Suggestions({ choices, change }: Props) {
  return (
    <div className="flex flex-wrap gap-1">
      {choices.map(({ id, label, Icon }) => (
        <AomiButton
          key={id}
          size="sm"
          className="h-auto py-1 whitespace-normal"
          onClick={() => change(label)}
        >
          {Icon && <Icon className="size-4 shrink-0" />}
          {label}
        </AomiButton>
      ))}
    </div>
  );
}

export function QuestionField(props: Props) {
  const { field, change, draft } = props;
  const text = String(draft ?? "");
  const input =
    "type-control w-full resize-none rounded-control border border-aomi-border p-3 bg-transparent focus:border-aomi-field-ring outline-none";
  switch (field.field_type) {
    case "amount":
    case "split":
      return <QuantityField {...props} />;
    case "number":
      return (
        <>
          <input
            className={input}
            aria-label={field.label}
            type="number"
            step="any"
            min={field.min}
            max={field.max}
            value={text}
            placeholder={field.placeholder}
            onChange={(e) => change(e.target.value)}
          />
          {field.min != null && field.max != null && field.min < field.max && (
            <Slider
              label={field.label}
              min={field.min}
              max={field.max}
              step="any"
              value={text ? Number(text) : field.min}
              change={(n) => {
                // Three digits of the range, without the slider's float digits.
                const places = Math.max(
                  0,
                  3 - Math.ceil(Math.log10(field.max! - field.min!)),
                );
                const nearest = Number(n.toFixed(places));
                change(
                  String(Math.min(field.max!, Math.max(field.min!, nearest))),
                );
              }}
            />
          )}
        </>
      );
    case "text":
      return field.options?.length ? <Suggestions {...props} /> : null;
    default:
      return <Choices {...props} />;
  }
}
