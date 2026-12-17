"use client";

import { useState } from "react";
import {
  getChainInfo,
  useAomiRuntime,
  useDisplayQuery,
} from "@aomi-labs/react";
import {
  shortAddress,
  type Workflow,
  type WorkflowBinding,
  type WorkflowPrice,
  type WorkflowSchedule,
} from "@aomi-labs/client";
import { agentWalletsQuery } from "@/account/account-queries";
import { walletPickerItems } from "@/composer/capability-composer/catalog";
import { TokenRowBody } from "@/composer/capability-composer/picker";
import {
  tokenPickerItem,
  useTokenSearch,
} from "@/composer/capability-composer/tokens";
import {
  ArrowRightIcon,
  CaretDownIcon,
  ChartLineUpIcon,
  ClockIcon,
  LightningIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { PillDropdown, PillMenu } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { AomiMark } from "@/ui/aomi-mark";
import { Popover, PopoverTrigger, PopoverContent } from "@/ui/popover";
import { useAomiWalletKit } from "@/wallet/context";
import {
  Dialog,
  Field,
  Mark,
  fieldClass,
  workflowError,
  type Ask,
} from "./workflows";
import { localTime } from "./model";

const selectClass = "rounded-control type-row h-10 w-full justify-between px-3";
const priceKey = (feed: WorkflowPrice) => feed.symbol + ":" + feed.chain_id;
const network = (id: number) => getChainInfo(id)?.name ?? "Chain " + id;
function priceToken(p: WorkflowPrice) {
  return {
    symbol: p.symbol,
    name:
      p.quote +
      " · " +
      Number(p.price).toLocaleString(undefined, {
        maximumSignificantDigits: 8,
      }),
    icon: "token:" + p.symbol.toLowerCase(),
    deployments: [{ chain: "eip155:" + p.chain_id, address: p.proxy }],
  };
}

function PricePicker({
  items,
  selected,
  change,
}: {
  items: WorkflowPrice[];
  selected?: WorkflowPrice;
  change: (key: string) => void;
}) {
  const [query, search] = useState("");
  const shown = items.filter((p) =>
    (p.symbol + " " + p.quote + " " + network(p.chain_id))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const Mark = selected && tokenPickerItem(priceToken(selected)).Icon;
  return (
    <div className="min-w-0 flex-1">
      <div className="type-meta text-aomi-muted mb-1.5">Price</div>
      <PillMenu
        label="Choose a price feed"
        trigger={
          selected && Mark ? (
            <span className="flex items-center gap-2">
              <Mark className="size-4" />
              {selected.symbol} / {selected.quote}
            </span>
          ) : (
            "Select token"
          )
        }
        align="start"
        onChange={change}
        className={selectClass}
        contentClassName="w-[min(320px,80vw)] p-1.5"
      >
        {(select) => (
          <>
            <input
              aria-label="Find a priced token"
              className={cn(fieldClass, "mb-1.5")}
              placeholder="Search priced tokens"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {shown.map((p) => (
              <button
                type="button"
                key={priceKey(p)}
                className="aomi-menu-row flex w-full items-center gap-1 px-2 py-2"
                onClick={() => {
                  search("");
                  select(priceKey(p));
                }}
              >
                <TokenRowBody
                  item={tokenPickerItem(priceToken(p))}
                  token={priceToken(p)}
                />
              </button>
            ))}
            {!shown.length && (
              <p className="type-meta text-aomi-muted p-3">
                No available feed.
              </p>
            )}
          </>
        )}
      </PillMenu>
    </div>
  );
}

function TokenField({
  name,
  value,
  onChange,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, query] = useState("");
  const results = useTokenSearch(open ? search : null, undefined);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(fieldClass, "flex items-center justify-between")}
        aria-label={name}
      >
        <span className="truncate">{value || "Select token"}</span>
        <CaretDownIcon size={14} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-80 max-w-[80vw] overflow-auto p-1.5"
      >
        <input
          className={fieldClass}
          value={search}
          aria-label="Search tokens"
          onChange={(e) => query(e.target.value)}
          placeholder="Search tokens"
        />
        {results.status === "loading" ? (
          <p className="type-meta p-2">Finding tokens…</p>
        ) : results.items.length ? (
          results.items.map((item) => (
            <button
              key={item.key}
              type="button"
              className="aomi-menu-row flex w-full items-center gap-1 p-2"
              onClick={() => {
                onChange(item.label);
                setOpen(false);
              }}
            >
              <TokenRowBody item={item} token={item.token!} />
            </button>
          ))
        ) : (
          <p className="type-meta text-aomi-muted p-2">
            {results.status === "failed"
              ? "Couldn’t load tokens."
              : "No matching tokens."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

type Frequency = "Once" | "Daily" | "Weekly";
const days = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export function nextTrigger(
  frequency: Frequency,
  date: string,
  time: string,
  day: number,
  now: Date,
) {
  if (!time || (!date && frequency === "Once"))
    throw new Error("Choose a date and time.");
  const [h, m] = time.split(":").map(Number);
  const target =
    frequency === "Once" ? new Date(date + "T" + time) : new Date(now);
  if (frequency === "Weekly")
    target.setDate(target.getDate() + ((day - target.getDay() + 7) % 7));
  target.setHours(h, m, 0, 0);
  if (frequency !== "Once" && target <= now)
    target.setDate(target.getDate() + (frequency === "Weekly" ? 7 : 1));
  if (
    !Number.isFinite(target.getTime()) ||
    target <= now ||
    target.getHours() !== h ||
    target.getMinutes() !== m
  )
    throw new Error("Choose a valid time in the future.");
  return Math.floor(target.getTime() / 1000);
}
export function Launch({
  workflow,
  scheduled,
  close,
  back,
  ask,
  done,
}: {
  workflow: Workflow;
  scheduled: boolean;
  close: () => void;
  back: () => void;
  ask: Ask;
  done: (id: string) => void;
}) {
  const { account } = useAomiRuntime();
  const kit = useAomiWalletKit();
  const [values, setValues] = useState<Record<string, string>>({});
  const [trigger, setTrigger] = useState<"Time" | "Price">("Time");
  const [frequency, setFrequency] = useState<Frequency>("Daily");
  const [date, setDate] = useState(""),
    [time, setTime] = useState("08:00"),
    [day, setDay] = useState(1);
  const [feedKey, setFeed] = useState(""),
    [threshold, setThreshold] = useState("");
  const [op, setOp] = useState<">=" | "<=">(">=");
  const [mode, setMode] = useState<WorkflowBinding["permission"]>("read");
  const [review, setReview] = useState<WorkflowBinding | WorkflowSchedule>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const pricing = scheduled && trigger === "Price";
  const {
    data: priceData,
    isError,
    refetch,
  } = useDisplayQuery({
    resource: "scheduled",
    parameters: ["price-feeds"],
    enabled: pricing,
    staleTime: 15000,
    fetcher: async (signal) => (await account.workflowPrices(signal)).prices,
  });
  const feed = feedKey
    ? priceData?.find((p) => priceKey(p) === feedKey)
    : (priceData?.find((p) => p.chain_id === 8453) ?? priceData?.[0]);
  const rows = kit.wallets.filter((w) => w.linked && w.linkedWalletId);
  const wallets = rows.flatMap((row) => {
    const [item] = walletPickerItems([row]);
    return item
      ? [
          {
            id: row.address,
            label: item.label,
            leading: <item.Icon className="size-4" />,
            count: shortAddress(row.address),
            row,
          },
        ]
      : [];
  });
  const walletKey = workflow.inputs.find((i) => i.type === "wallet")?.name;
  const selected = wallets.find((w) => w.id === values[walletKey ?? ""]);
  const agent =
    scheduled &&
    selected?.row.kind === "agent" &&
    selected.row.capability !== "read"
      ? selected.row
      : undefined;
  const access = useDisplayQuery({
    ...agentWalletsQuery({ account }),
    enabled: !!agent,
    staleTime: 0,
  });
  const automatic =
    !!agent &&
    !access.isError &&
    !access.data?.pause_all &&
    access.data?.wallets.some(
      (w) =>
        !w.paused &&
        !w.archived_at &&
        w.addresses.some(
          (a) =>
            a.wallet_id === "w_" + agent.linkedWalletId ||
            a.address === agent.address,
        ) &&
        w.connections.some(
          (c) => c.key === "portal" && c.ask_mode === "instant",
        ),
    );
  const setInputValue = (name: string, value: string) => {
    setValues({ ...values, [name]: value });
    if (name === walletKey) setMode("read");
  };
  function prepare() {
    setError("");
    if (
      workflow.inputs.some(
        (i) => !Object.hasOwn(values, i.name) || !values[i.name].trim(),
      )
    )
      return setError("Complete each input.");
    if (
      workflow.inputs.some(
        (i) =>
          (i.type === "amount" || i.type === "number") &&
          !/^\d+(?:\.\d+)?$/.test(values[i.name]),
      )
    )
      return setError("Enter a decimal number.");
    if (walletKey && !selected) return setError("Select an available wallet.");
    if (
      workflow.inputs.some(
        (i) => i.type === "wallet" && values[i.name] !== selected?.id,
      )
    )
      return setError("Use the same wallet for all wallet inputs.");
    if (mode === "automatic" && !automatic)
      return setError("Choose an agent wallet with Instant enabled.");
    const binding: WorkflowBinding = {
      version: workflow.version,
      inputs: values,
      wallet: selected?.id,
      permission: mode,
    };
    if (!scheduled) return setReview(binding);
    if (pricing) {
      if (!feed) return setError("Choose an available price feed.");
      if (!/^\d+(?:\.\d+)?$/.test(threshold) || !(Number(threshold) > 0))
        return setError("Enter a positive price.");
      return setReview({
        ...binding,
        price: {
          symbol: feed.symbol,
          chain_id: feed.chain_id,
          op,
          value: threshold,
        },
      });
    }
    try {
      setReview({
        ...binding,
        trigger_at: nextTrigger(frequency, date, time, day, new Date()),
        recurrence_seconds:
          frequency === "Daily"
            ? 86400
            : frequency === "Weekly"
              ? 604800
              : undefined,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function submit() {
    if (!review || busy) return;
    if (walletKey && (!selected || review.wallet !== selected.id))
      return setError("Select an available wallet.");
    if (review.permission === "automatic" && !automatic)
      return setError("The selected wallet cannot run automatically.");
    setBusy(true);
    setError("");
    try {
      const result =
        "price" in review || "trigger_at" in review
          ? await account.scheduleWorkflow(workflow.id, review)
          : await account.runWorkflow(workflow.id, review);
      done(result.id);
    } catch (e) {
      setError(workflowError(e));
    } finally {
      setBusy(false);
    }
  }
  const title = review
    ? scheduled
      ? "Review schedule"
      : "Review run"
    : scheduled
      ? "New schedule"
      : "Run now";
  return (
    <Dialog
      title={title}
      description={workflow.name + " · v" + workflow.version}
      leading={<Mark name={workflow.name} />}
      close={close}
      actions={
        <>
          <AomiButton
            disabled={busy}
            onClick={() => {
              setError("");
              if (review) setReview(undefined);
              else back();
            }}
          >
            {review ? "Edit" : "Back"}
          </AomiButton>
          <AomiButton
            variant="primary"
            disabled={busy}
            onClick={review ? submit : prepare}
          >
            {busy
              ? "Submitting…"
              : !review
                ? "Review"
                : !scheduled
                  ? "Run now"
                  : mode === "automatic"
                    ? "Enable and save"
                    : "Save schedule"}
          </AomiButton>
        </>
      }
    >
      {review ? (
        <>
          <div className="bg-aomi-surface-2 rounded-card grid gap-2 p-4">
            {"trigger_at" in review && (
              <>
                <Pair name="Starts" value={localTime(review.trigger_at)} />
                <Pair name="Frequency" value={frequency} />
              </>
            )}
            {"price" in review && (
              <>
                <Pair
                  name="When"
                  value={
                    review.price.symbol +
                    " / USD " +
                    review.price.op +
                    " " +
                    review.price.value
                  }
                />
                <Pair
                  name="Source"
                  value={"Chainlink · " + network(review.price.chain_id)}
                />
              </>
            )}
            {workflow.inputs.map((i) => (
              <Pair key={i.name} name={i.name} value={values[i.name]} />
            ))}
            <Pair
              name="Permission"
              value={
                review.permission === "automatic"
                  ? "Automatic"
                  : review.permission === "ask"
                    ? "Ask first"
                    : "Read only"
              }
            />
          </div>
          {review.permission === "automatic" && (
            <p className="type-row flex gap-2">
              <LightningIcon className="mt-0.5 size-4 shrink-0" />
              Allow this version and inputs to run without asking when your
              agent wallet allows Instant. Wallet Rules still apply at signing.
            </p>
          )}
          {"price" in review && (
            <p className="type-meta text-aomi-muted">
              The observed price starts a run once. Execution depends on the
              live quote and your limits.
            </p>
          )}
          <p className="type-meta text-aomi-muted">
            Follow progress in Runs. Each execution is isolated from chat.
          </p>
        </>
      ) : (
        <>
          {scheduled && (
            <>
              <Segmented
                label="Run when"
                fullWidth
                value={trigger}
                onChange={setTrigger}
                options={[
                  {
                    value: "Time",
                    label: (
                      <>
                        <ClockIcon className="mr-1.5 size-4" />
                        Time
                      </>
                    ),
                  },
                  {
                    value: "Price",
                    label: (
                      <>
                        <ChartLineUpIcon className="mr-1.5 size-4" />
                        Price
                      </>
                    ),
                  },
                ]}
              />
              {pricing ? (
                <>
                  {isError ? (
                    <div role="alert">
                      Couldn’t load feeds.{" "}
                      <AomiButton onClick={() => void refetch()}>
                        Retry
                      </AomiButton>
                    </div>
                  ) : !priceData ? (
                    <p role="status">Loading prices…</p>
                  ) : priceData.length === 0 ? (
                    <p role="status">
                      No fresh prices available.{" "}
                      <AomiButton onClick={() => void refetch()}>
                        Retry
                      </AomiButton>
                    </p>
                  ) : (
                    <>
                      <div className="flex gap-3">
                        <PricePicker
                          items={priceData}
                          selected={feed}
                          change={setFeed}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="type-meta text-aomi-muted mb-1.5">
                            When it
                          </div>
                          <PillDropdown
                            className={selectClass}
                            label="Price direction"
                            options={[
                              { id: ">=", label: "Rises to" },
                              { id: "<=", label: "Falls to" },
                            ]}
                            value={op}
                            onChange={(id) => setOp(id === ">=" ? ">=" : "<=")}
                          />
                        </div>
                      </div>
                      <Field label="Price in USD">
                        <input
                          inputMode="decimal"
                          className={fieldClass}
                          placeholder="0.00"
                          value={threshold}
                          onChange={(e) => setThreshold(e.target.value)}
                        />
                      </Field>
                      {feed && (
                        <p className="type-meta text-aomi-muted">
                          Chainlink · {network(feed.chain_id)} · {feed.price}{" "}
                          USD at {localTime(feed.updated_at)}
                        </p>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  <Segmented
                    fullWidth
                    label="Repeat"
                    value={frequency}
                    onChange={setFrequency}
                    options={["Once", "Daily", "Weekly"].map((f) => ({
                      value: f as Frequency,
                      label: f,
                    }))}
                  />
                  <div className="flex gap-3">
                    {frequency === "Once" && (
                      <Field label="Date">
                        <input
                          className={fieldClass}
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </Field>
                    )}
                    {frequency === "Weekly" && (
                      <PillDropdown
                        label="Day of week"
                        className="rounded-control mt-6 h-10"
                        value={String(day)}
                        options={days.map((label, i) => ({
                          label,
                          id: String(i),
                        }))}
                        onChange={(id) => setDay(Number(id))}
                      />
                    )}
                    <Field label="Local time">
                      <input
                        className={fieldClass}
                        type="time"
                        value={time}
                        onChange={(e) => setTime(e.target.value)}
                      />
                    </Field>
                  </div>
                  {frequency !== "Once" && (
                    <p className="type-meta text-aomi-muted">
                      Repeats every{" "}
                      {frequency === "Daily" ? "24 hours" : "7 days"}. Local
                      time may shift with daylight saving.
                    </p>
                  )}
                </>
              )}
              <button
                type="button"
                className="rounded-control border-aomi-border hover:bg-aomi-fill-hover flex items-center gap-3 border p-3 text-left"
                onClick={() =>
                  ask(
                    "Schedule " +
                      workflow.name +
                      " (workflow " +
                      workflow.id +
                      ", version " +
                      workflow.version +
                      ") when",
                    true,
                  )
                }
              >
                <AomiMark size={17} />
                <span className="flex-1">
                  More triggers with Aomi
                  <span className="type-meta text-aomi-muted block">
                    Health factor, transfers and other conditions
                  </span>
                </span>
                <ArrowRightIcon size={16} />
              </button>
            </>
          )}
          {workflow.inputs.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {workflow.inputs.map((i) => (
                <div
                  key={i.name}
                  className={cn(
                    "min-w-0",
                    i.type === "wallet" && "sm:col-span-2",
                  )}
                >
                  {i.type === "wallet" ? (
                    <>
                      <div className="type-meta text-aomi-muted mb-1.5">
                        {i.name}
                      </div>
                      {wallets.length ? (
                        <PillDropdown
                          label={i.name}
                          className={selectClass}
                          options={wallets}
                          value={values[i.name] ?? ""}
                          trigger={(() => {
                            const w = wallets.find(
                              (w) => w.id === values[i.name],
                            );
                            return w ? (
                              <span className="flex min-w-0 items-center gap-2">
                                {w.leading}
                                <span className="truncate">{w.label}</span>
                                <span className="type-meta text-aomi-muted">
                                  {w.count}
                                </span>
                              </span>
                            ) : (
                              "Choose wallet"
                            );
                          })()}
                          onChange={(v) => setInputValue(i.name, v)}
                        />
                      ) : (
                        <p className="type-meta">
                          Link a wallet to use this workflow.
                        </p>
                      )}
                    </>
                  ) : i.type === "token" ? (
                    <>
                      <div className="type-meta text-aomi-muted mb-1.5">
                        {i.name}
                      </div>
                      <TokenField
                        name={i.name}
                        value={values[i.name] ?? ""}
                        onChange={(v) => setInputValue(i.name, v)}
                      />
                    </>
                  ) : i.type === "chain" ? (
                    <>
                      <div className="type-meta text-aomi-muted mb-1.5">
                        {i.name}
                      </div>
                      <PillDropdown
                        label={i.name}
                        className={selectClass}
                        options={(
                          kit.supportedNetworks?.evm ??
                          kit.supportedChains ??
                          []
                        ).map((c) => ({ id: String(c.id), label: c.name }))}
                        value={values[i.name] ?? "Choose network"}
                        onChange={(v) => setInputValue(i.name, v)}
                      />
                    </>
                  ) : (
                    <Field label={i.name}>
                      <input
                        className={fieldClass}
                        value={values[i.name] ?? ""}
                        inputMode={i.type === "text" ? "text" : "decimal"}
                        onChange={(e) => setInputValue(i.name, e.target.value)}
                      />
                    </Field>
                  )}
                </div>
              ))}
            </div>
          )}
          {walletKey ? (
            <>
              <Segmented
                label="Permission"
                value={mode}
                onChange={setMode}
                fullWidth
                options={[
                  { value: "read", label: "Read only" },
                  { value: "ask", label: "Ask first" },
                  ...(scheduled
                    ? [
                        {
                          value: "automatic" as const,
                          label: "Automatic",
                          disabled: !automatic,
                        },
                      ]
                    : []),
                ]}
              />
              <p className="type-meta text-aomi-muted flex items-center gap-2">
                <ShieldCheckIcon size={15} />
                {mode === "automatic"
                  ? "Only within live wallet Rules."
                  : mode === "ask"
                    ? "You review any action before it is sent."
                    : scheduled && !automatic
                      ? "Automatic requires an active agent wallet with Instant enabled for Aomi."
                      : "No transactions will be signed."}
              </p>
            </>
          ) : (
            <p className="type-meta text-aomi-muted">
              Read only. Add a wallet input to prepare transactions.
            </p>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-aomi-danger">
          {error}
        </p>
      )}
    </Dialog>
  );
}

export function Pair({ name, value }: { name: string; value: string }) {
  return (
    <div className="type-row flex items-start justify-between gap-3">
      <span className="text-aomi-muted shrink-0">{name}</span>
      <span className="min-w-0 break-words text-right font-medium">
        {value}
      </span>
    </div>
  );
}
