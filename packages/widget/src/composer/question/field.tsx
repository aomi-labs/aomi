import { formatUnits, parseUnits } from "viem";
import { cn } from "@/lib/cn";
import { CheckIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { useChoices } from "./options";
import {
  amountError,
  splitShares,
  units,
  type Answer,
  type Field,
} from "./model";

type Props = { field: Field; draft: Answer; change: (value: Answer) => void };

function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number | string;
  change: (n: number) => void;
}) {
  const progress = Math.min(
    100,
    Math.max(0, (100 * (value - min)) / (max - min)),
  );
  return (
    <input
      type="range"
      aria-label={label + " slider"}
      min={min}
      max={max}
      step={step}
      value={value}
      className="rounded-pill accent-aomi-fg bg-aomi-surface-2 [&::-webkit-slider-thumb]:bg-aomi-fg [&::-moz-range-thumb]:bg-aomi-fg my-3 h-1.5 w-full cursor-pointer appearance-none [background-repeat:no-repeat] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full"
      style={{
        backgroundImage: "linear-gradient(currentColor,currentColor)",
        backgroundSize: progress + "% 100%",
      }}
      onChange={(e) => change(e.currentTarget.valueAsNumber)}
    />
  );
}

function QuantityField({ field, draft, change }: Props) {
  const q = field.quantity!;
  const split = field.field_type === "split";
  const symbol = q.token.replace(/^token:/, "");
  const choices = useChoices(
    split ? field.options! : [{ id: "token:" + symbol, label: symbol }],
  );
  if (split) {
    const percent = typeof draft === "number" ? draft : 50;
    const shares = splitShares(q, percent);
    return (
      <>
        <div className="divide-aomi-border grid grid-cols-2 divide-x">
          {choices.map(({ id, label, Icon, description }, i) => (
            <div key={id} className="min-w-0 px-3 first:pl-0 last:pr-0">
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
              <div className="type-meta text-aomi-muted break-all">
                {shares[i]} {symbol}
              </div>
            </div>
          ))}
        </div>
        <Slider label={field.label} value={percent} change={change} />
        <div className="flex justify-between">
          {[25, 50, 75].map((n) => (
            <AomiButton
              key={n}
              size="sm"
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
  const { Icon } = choices[0];
  const text = String(draft ?? "");
  const error = text && amountError(text, q);
  const max = q.max ? parseUnits(q.max, q.decimals) : undefined;
  const min = q.min ? parseUnits(q.min, q.decimals) : BigInt(0);
  const amount = units(text, q.decimals) ?? min;
  const setUnits = (n: bigint) => change(formatUnits(n, q.decimals));
  return (
    <>
      <div className="flex items-center gap-3">
        <input
          aria-label={field.label}
          aria-invalid={Boolean(error)}
          inputMode="decimal"
          placeholder="0"
          value={text}
          onChange={(e) => change(e.target.value)}
          className="type-amount min-w-0 flex-1 bg-transparent outline-none"
        />
        <span className="type-section flex items-center gap-1.5">
          {Icon && <Icon className="size-5" />}
          {symbol}
        </span>
      </div>
      {max !== undefined && max > min && (
        <>
          <Slider
            label={field.label}
            value={Number(((amount - min) * BigInt(10000)) / (max - min))}
            max={10000}
            change={(n) =>
              setUnits(min + ((max - min) * BigInt(n)) / BigInt(10000))
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="type-meta text-aomi-muted break-all">
              {text && !error
                ? formatUnits(max - amount, q.decimals) +
                  " " +
                  symbol +
                  " left of " +
                  q.max
                : "Max " + q.max + " " + symbol}
            </span>
            <div className="flex">
              {[25, 50, 75, 100].map((n) => {
                const target = (max * BigInt(n)) / BigInt(100);
                return (
                  <AomiButton
                    key={n}
                    size="sm"
                    variant="ghost"
                    disabled={!target || target < min}
                    onClick={() => setUnits(target)}
                  >
                    {n === 100 ? "Max" : n + "%"}
                  </AomiButton>
                );
              })}
            </div>
          </div>
        </>
      )}
      {error && (
        <div role="alert" className="type-meta text-aomi-danger">
          {error}
        </div>
      )}
    </>
  );
}

function Choices({ field, draft, change }: Props) {
  const multi = field.field_type === "multi_select";
  const yesNo = field.field_type === "boolean";
  const choices = useChoices(
    yesNo
      ? [
          { id: "yes", label: "Yes" },
          { id: "no", label: "No" },
        ]
      : (field.options ?? []),
  );
  const selected = Array.isArray(draft) ? draft : [];
  return (
    <div
      className={cn(
        "grid gap-1",
        (yesNo || choices.every((o) => o.id.startsWith("chain:"))) &&
          "grid-cols-2",
      )}
    >
      {choices.map(({ id, label, description, badge, Icon, holding }) => {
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
            className={cn(
              "rounded-control duration-fast hover:bg-aomi-hover flex items-center gap-2.5 px-2.5 py-2 text-left transition-colors",
              active && "bg-aomi-surface-2",
            )}
          >
            {Icon && <Icon className="size-5 shrink-0" />}
            <span className="type-row min-w-0 flex-1 break-words">
              {label}
              {badge && (
                <span className="type-meta text-aomi-muted ml-2">{badge}</span>
              )}
              {description && (
                <span className="type-meta text-aomi-muted block">
                  {description}
                </span>
              )}
            </span>
            {holding && (
              <span className="type-meta tabular-nums">{holding}</span>
            )}
            <span
              className={cn(
                "border-aomi-border grid size-4 shrink-0 place-items-center border",
                multi ? "rounded-[4px]" : "rounded-full",
                active && "bg-aomi-fg text-aomi-bg",
              )}
            >
              {active && <CheckIcon weight="bold" className="size-3" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Suggestions({ field, draft, change }: Props) {
  const choices = useChoices(field.options ?? []);
  return (
    <div className="flex flex-wrap gap-1">
      {choices.map(({ id, label, Icon }) => (
        <AomiButton
          key={id}
          size="sm"
          className="h-auto whitespace-normal py-1"
          onClick={() => change([draft, label].filter(Boolean).join(" "))}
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
    "type-control w-full resize-none rounded-control border border-aomi-border p-3 bg-transparent focus:border-aomi-muted outline-none";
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
              change={(n) => change(String(n))}
            />
          )}
        </>
      );
    case "text":
      return (
        <>
          <textarea
            className={input}
            aria-label={field.label}
            rows={2}
            placeholder={field.placeholder || "Write your answer…"}
            value={text}
            onChange={(e) => change(e.target.value)}
          />
          {!!field.options?.length && <Suggestions {...props} />}
        </>
      );
    default:
      return <Choices {...props} />;
  }
}
