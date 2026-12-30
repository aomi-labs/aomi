import { useEffect, type ReactNode } from "react";
import {
  parseAomiReference,
  shortAddress,
  tokenChainLabel,
  type UserInputField,
  type WorkflowInput,
} from "@aomi-labs/client";
import { amountDraft } from "@aomi-labs/client/viem";
import { useDisplayQuery } from "@aomi-labs/react";
import { useAomi } from "@/account/transport";
import { QuestionField } from "@/composer/question/field";
import {
  deploymentKey,
  tokenMark,
  useRegistryToken,
} from "@/composer/capability-composer/tokens";
import { FormField, fieldClass } from "@/ui/aomi/form-field";
import { AomiButton } from "@/ui/aomi/button";
import { cn } from "@/lib/cn";
import { inputLabel } from "./inputs";
import type { ChosenToken } from "./assets";

type Values = Record<string, string>;
type Tokens = Record<string, ChosenToken>;
type Props = {
  input: WorkflowInput;
  values: Values;
  tokens: Tokens;
  onInput: (name: string, value: string) => void;
};

export function deployment(input: WorkflowInput, values: Values) {
  return typeof input.asset === "string"
    ? input.asset
    : input.asset
      ? values[input.asset.input]
      : undefined;
}

export function RegistryAsset({
  asset,
  children,
}: {
  asset: string;
  children: (token?: ChosenToken) => ReactNode;
}) {
  const ref = parseAomiReference("token:" + asset);
  const match = useRegistryToken("", ref?.kind === "token" ? ref : undefined);
  return children(
    match && {
      ...match,
      decimals: match.deployments.find((d) => deploymentKey(d) === asset)
        ?.decimals,
    },
  );
}

export function AmountAsset({
  input,
  tokens,
  children,
}: {
  input: WorkflowInput;
  tokens: Tokens;
  children: (token?: ChosenToken) => ReactNode;
}) {
  return typeof input.asset === "string" ? (
    <RegistryAsset asset={input.asset}>{children}</RegistryAsset>
  ) : (
    children(input.asset ? tokens[input.asset.input] : undefined)
  );
}

export function amountUnit(asset: string | undefined, token?: ChosenToken) {
  const address = asset?.split("/")[1];
  return (
    token?.symbol ??
    (address === "native" ? "Native" : address ? shortAddress(address) : "")
  );
}

type AmountProps = Props & {
  scheduled: boolean;
  showNetwork: boolean;
  wallet?: string;
  onIssue: (name: string, issue?: string) => void;
};

export function WorkflowAmount(props: AmountProps) {
  const { input, values, tokens } = props;
  const asset = deployment(input, values);
  return (
    <AmountAsset input={input} tokens={tokens}>
      {(token) => <AmountEntry {...props} token={token} asset={asset} />}
    </AmountAsset>
  );
}

function AmountEntry({
  input,
  values,
  onInput,
  scheduled,
  showNetwork,
  wallet,
  asset,
  token,
  onIssue,
}: Omit<AmountProps, "tokens"> & {
  asset?: string;
  token?: ChosenToken;
}) {
  const { workflows } = useAomi();
  const bounded = !!input.max && !scheduled;
  const balance = useDisplayQuery({
    resource: "scheduled",
    parameters: ["balance", wallet, asset],
    enabled: bounded && !!wallet && !!asset,
    staleTime: 0,
    fetcher: (signal) => workflows.balance(wallet!, asset!, { signal }),
  });
  // Never apply a cached or failed wallet lookup to a new amount.
  const limit =
    bounded && balance.isFetchedAfterMount && balance.isSuccess
      ? balance.data
      : undefined;
  const error = bounded && balance.isError && !balance.isFetching;
  const value = values[input.name] ?? "";
  const symbol = amountUnit(asset, token);
  const network = asset && tokenChainLabel(asset.split("/")[0]);
  const Icon = token && tokenMark(token.icon, token.symbol);
  const change = (next: string) => onInput(input.name, next);
  const label = inputLabel(input.name);
  const quantity = limit && {
    token: symbol,
    decimals: limit.decimals,
    max: limit.balance,
  };
  const issue = quantity
    ? amountDraft(value, quantity).hint
    : token?.decimals != null
      ? amountDraft(value, { token: symbol, decimals: token.decimals }).hint
      : undefined;
  useEffect(() => {
    onIssue(input.name, issue);
    return () => onIssue(input.name);
  }, [input.name, issue, onIssue]);
  if (quantity && quantity.max !== "0")
    return (
      <section className="@container flex min-w-0 flex-col gap-1.5">
        <div className="type-meta text-aomi-muted flex justify-between gap-2">
          <span>{label}</span>
          {network && <span>{network}</span>}
        </div>
        <QuestionField
          field={{
            name: input.name,
            label,
            field_type: "amount",
            quantity,
            required: true,
          }}
          choices={[
            {
              id: asset!,
              label: symbol,
              Icon,
              detail: undefined,
              description: undefined,
            },
          ]}
          draft={value}
          change={(n) => change(String(n ?? ""))}
        />
      </section>
    );
  return (
    <div className="grid min-w-0 gap-1.5">
      <FormField
        label={scheduled && label === "Amount" ? "Amount per run" : label}
        hint={
          bounded && asset && wallet
            ? error
              ? undefined
              : limit
                ? `Available on ${network} · 0 ${symbol}`
                : "Checking balance…"
            : scheduled && input.max
              ? "The available balance is checked at run time."
              : undefined
        }
      >
        <span
          className={cn(
            fieldClass,
            "focus-within:ring-aomi-ring flex items-center gap-2.5 focus-within:ring-2",
          )}
        >
          {Icon && <Icon className="size-4 shrink-0" />}
          <input
            aria-label={input.name}
            className="min-w-0 flex-1 bg-transparent tabular-nums outline-none"
            inputMode="decimal"
            placeholder="0"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
          {symbol && (
            <span
              className="text-aomi-muted max-w-[60%] truncate font-medium"
              title={asset}
            >
              {symbol}
              {showNetwork && network && ` · ${network}`}
            </span>
          )}
        </span>
      </FormField>
      {error && (
        <div className="type-meta text-aomi-muted flex items-center justify-between gap-2">
          Balance unavailable. Enter an amount to check at run time.
          <AomiButton size="sm" onClick={() => void balance.refetch()}>
            Retry
          </AomiButton>
        </div>
      )}
    </div>
  );
}

export function WorkflowOptions({
  input,
  values,
  tokens,
  onInput,
  total,
}: Props & { total?: WorkflowInput }) {
  const label = inputLabel(input.name);
  const split = input.type === "split";
  const amount = total && values[total.name];
  // Workflow options are literal labels, not composer reference IDs.
  const choices = (input.options ?? []).map((option) => ({
    id: option,
    label: option,
    description: undefined,
    detail: undefined,
  }));
  const field: UserInputField = {
    name: input.name,
    label,
    required: true,
    field_type: split ? "split" : "select",
    options: choices,
  };
  const render = (token?: ChosenToken) => {
    const symbol = total && amountUnit(deployment(total, values), token);
    // A percentage is always available. Only show token shares when the
    // selected deployment has known precision and the amount fits it.
    const quantity = split
      ? {
          token: symbol ?? "",
          decimals: token?.decimals ?? 0,
          max:
            amount &&
            token?.decimals != null &&
            amountDraft(amount, {
              token: symbol ?? "",
              decimals: token.decimals,
            }).units
              ? amount
              : undefined,
        }
      : undefined;
    return (
      <div className="@container flex min-w-0 flex-col gap-2">
        <span className="type-meta text-aomi-muted">{label}</span>
        <QuestionField
          field={{ ...field, quantity }}
          choices={choices}
          draft={split ? Number(values[input.name] ?? 50) : values[input.name]}
          change={(n) => onInput(input.name, String(n))}
        />
      </div>
    );
  };
  return total ? (
    <AmountAsset input={total} tokens={tokens}>
      {render}
    </AmountAsset>
  ) : (
    render()
  );
}
