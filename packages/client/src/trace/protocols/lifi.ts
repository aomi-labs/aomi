import { shortAddress } from "../../short-address";
import {
  amountFact,
  asRecord,
  asString,
  chainFact,
  chainFactFromRecord,
  statusFact,
  tokenFact,
} from "../normalize";
import { EVM_SELECTOR_REGISTRY, SHAPE_ICONS } from "../registry";
import type { ToolFact, ToolMatcher } from "../types";
import { routeFact, validResult } from "./protocol-adapter";
import type { ProtocolAdapter } from "./protocol-adapter";
import { failedFact, operation } from "../families/operation";

// Keep full precision in tool data; round only the visible trace chips.
const roundedAmount = (value: string | undefined): string | undefined => {
  if (!value) return value;
  const match = value.match(/^(\d+)(?:\.(\d+))?(.*)$/);
  if (!match) return value;
  const [, whole, fraction = "", suffix] = match;
  if (fraction.length <= 5) return value;
  const precision = BigInt(100000);
  const scaled = BigInt(whole) * precision + BigInt(fraction.slice(0, 5));
  const rounded = scaled + (fraction[5] >= "5" ? BigInt(1) : BigInt(0));
  if (rounded === BigInt(0) && /[1-9]/.test(whole + fraction)) {
    return `<0.00001${suffix}`;
  }
  const decimals = (rounded % precision)
    .toString()
    .padStart(5, "0")
    .replace(/0+$/, "");
  return `${rounded / precision}${decimals ? `.${decimals}` : ""}${suffix}`;
};

export const requestedTokenLabel = (value: unknown): string | undefined => {
  const token = asString(value);
  return token?.startsWith("0x") ? shortAddress(token) : token;
};

const displayAmount = (value: unknown): string | undefined =>
  asString(asRecord(value)?.display);

export const amountDisplayFact = (
  value: unknown,
  role: "primary" | "secondary",
): ToolFact | null => {
  const fact = amountFact(roundedAmount(displayAmount(value)));
  return fact ? { ...fact, role } : null;
};

export const amountTextFact = (
  value: unknown,
  role: "primary" | "secondary",
): ToolFact | null => {
  const fact = amountFact(roundedAmount(asString(value)));
  return fact ? { ...fact, role } : null;
};

export const tokenSymbol = (value: unknown): string | undefined =>
  asString(asRecord(value)?.symbol);

export const tokenPairFact = (
  fromToken: unknown,
  toToken: unknown,
): ToolFact | null => {
  const fromSymbol = tokenSymbol(fromToken);
  const toSymbol = tokenSymbol(toToken);
  if (!fromSymbol || !toSymbol) return null;
  return {
    kind: "token",
    role: "primary",
    value: `${fromSymbol} -> ${toSymbol}`,
    source: "result",
  };
};

const routeEnds = (
  result: Record<string, unknown> | null | undefined,
  args?: Record<string, unknown> | null,
) => ({
  source: result?.source_chain_id ?? result?.chain_id ?? args?.chain_id,
  destination: result?.destination_chain_id ?? args?.to_chain_id,
});

export const isBridgeRoute = (
  result: Record<string, unknown> | null | undefined,
  args?: Record<string, unknown> | null,
): boolean => {
  const { source, destination } = routeEnds(result, args);
  return (
    source != null &&
    destination != null &&
    String(source) !== String(destination)
  );
};

/** A bridge's route, else the one chain the call runs on. */
export const locationFact = (
  result: Record<string, unknown> | null | undefined,
  args?: Record<string, unknown> | null,
): ToolFact | null => {
  const { source, destination } = routeEnds(result, args);
  return (
    (isBridgeRoute(result, args)
      ? routeFact({ chain_id: source }, { chain_id: destination })
      : null) ??
    chainFact(source) ??
    chainFactFromRecord(result)
  );
};

export const matchLifiQuote: ToolMatcher = ({
  rawLabel,
  parsedArgs,
  resultRecord,
}) => {
  const result = validResult(resultRecord) ? resultRecord : null;
  const args = asRecord(parsedArgs);
  const fromToken = asRecord(result?.from_token);
  const toToken = asRecord(result?.to_token);
  const estimate = asRecord(result?.estimate);

  return operation(
    "lifi.quote",
    rawLabel,
    [
      locationFact(result, args),
      amountDisplayFact(result?.from_amount, "primary"),
      amountTextFact(estimate?.to_amount_display, "secondary"),
      tokenPairFact(fromToken, toToken),
      failedFact(resultRecord),
    ],
    { title: isBridgeRoute(result, args) ? "Quote LI.FI bridge" : undefined },
  );
};

export const matchLifiApproval: ToolMatcher = ({
  rawLabel,
  parsedArgs,
  resultRecord,
}) => {
  const result = validResult(resultRecord) ? resultRecord : null;
  const args = asRecord(parsedArgs);
  const approval = asRecord(result?.approval);
  const token = asRecord(approval?.token) ?? asRecord(result?.token);

  return operation("lifi.approval", rawLabel, [
    chainFactFromRecord(result) ??
      chainFactFromRecord(token) ??
      chainFactFromRecord(args),
    tokenFact(token?.symbol),
    amountDisplayFact(approval?.amount, "primary"),
    failedFact(resultRecord),
  ]);
};

export const matchLifiSwapPrep: ToolMatcher = ({
  rawLabel,
  parsedArgs,
  resultRecord,
}) => {
  const result = validResult(resultRecord) ? resultRecord : null;
  const args = asRecord(parsedArgs);
  const estimate = asRecord(result?.estimate);
  return operation(
    "lifi.swap.prepare",
    rawLabel,
    [
      locationFact(result, args),
      amountDisplayFact(result?.from_amount, "primary"),
      amountTextFact(estimate?.to_amount_display, "secondary"),
      tokenPairFact(result?.from_token, result?.to_token),
      failedFact(resultRecord),
    ],
    { title: isBridgeRoute(result, args) ? "Stage LI.FI bridge" : undefined },
  );
};

export const matchLifiSwapBatch: ToolMatcher = ({
  rawLabel,
  parsedArgs,
  resultRecord,
}) => {
  const result = validResult(resultRecord) ? resultRecord : null;
  const args = asRecord(parsedArgs);
  const estimate = asRecord(result?.estimate);
  const fromToken =
    tokenSymbol(result?.from_token) ?? requestedTokenLabel(args?.from_token);
  const toToken =
    tokenSymbol(result?.to_token) ?? requestedTokenLabel(args?.to_token);
  const requestedAmount = asString(args?.amount);
  const requestedDisplay =
    requestedAmount && fromToken
      ? `${requestedAmount} ${fromToken}`
      : requestedAmount;

  return operation(
    "lifi.swap.prepare",
    rawLabel,
    [
      locationFact(result, args),
      tokenPairFact(result?.from_token, result?.to_token) ??
        tokenPairFact({ symbol: fromToken }, { symbol: toToken }),
      amountDisplayFact(result?.from_amount, "primary") ??
        amountTextFact(requestedDisplay, "primary"),
      amountTextFact(estimate?.to_amount_display, "secondary"),
      failedFact(resultRecord),
    ],
    {
      title: isBridgeRoute(result, args)
        ? "Stage LI.FI bridge"
        : "Stage LI.FI swap",
    },
  );
};

export const matchLifiStatus: ToolMatcher = ({
  rawLabel,
  parsedArgs,
  resultRecord,
}) => {
  const result = validResult(resultRecord) ? resultRecord : null;
  return operation("lifi.bridge.status", rawLabel, [
    locationFact(result, asRecord(parsedArgs)),
    statusFact(result?.state),
    result?.state === "completed" ? deliveredFact(result) : null,
    failedFact(resultRecord),
  ]);
};

// The amount the status service reports on the receiving leg.
export const deliveredFact = (result: Record<string, unknown>): ToolFact | null => {
  const receipt = asRecord(result.observed_receipt);
  const token = asRecord(receipt?.token);
  const raw = asString(receipt?.amount_raw);
  const decimals = Number(token?.decimals);
  const symbol = asString(token?.symbol);
  if (!raw || !/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0 || decimals > 255 || !symbol) {
    return null;
  }
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, padded.length - decimals);
  const fraction = padded.slice(padded.length - decimals).replace(/0+$/, "");
  return amountTextFact(
    `${whole}${fraction ? `.${fraction}` : ""} ${symbol}`,
    "primary",
  );
};

export const lifi: ProtocolAdapter = {
  descriptors: {
    "lifi.approval": {
      title: "fixed",
      fixedTitle: "Prepare LI.FI approval",
      icon: EVM_SELECTOR_REGISTRY["0x095ea7b3"].icon,
      chipPlan: [
        { kind: "chain" },
        { kind: "token" },
        { kind: "amount", role: "primary" },
        { kind: "status" },
      ],
    },
    "lifi.quote": {
      title: "fixed",
      fixedTitle: "Quote LI.FI swap",
      icon: SHAPE_ICONS.swap,
      chipPlan: [
        { kind: "route" },
        { kind: "chain" },
        { kind: "token", role: "primary" },
        { kind: "amount", role: "primary" },
        { kind: "amount", role: "secondary" },
        { kind: "status" },
      ],
    },
    "lifi.swap.prepare": {
      title: "fixed",
      fixedTitle: "Stage LI.FI swap",
      icon: SHAPE_ICONS.swap,
      chipPlan: [
        { kind: "route" },
        { kind: "chain" },
        { kind: "token", role: "primary" },
        { kind: "amount", role: "primary" },
        { kind: "amount", role: "secondary" },
        { kind: "count" },
        { kind: "status" },
      ],
    },
    "lifi.bridge.status": {
      title: "fixed",
      fixedTitle: "Check LI.FI transfer",
      icon: SHAPE_ICONS.swap,
      chipPlan: [
        { kind: "route" },
        { kind: "chain" },
        { kind: "status" },
        { kind: "amount", role: "primary" },
      ],
    },
  },
  tools: [
    "lifi_get_quote",
    "stage_lifi_swap",
    "lifi_get_status",
    // Retired names, still in saved threads.
    "lifi_prepare_approval_tx",
    "lifi_prepare_swap_tx",
    "lifi_prepare_swap_batch",
  ],
  match: (ctx) => {
    switch (ctx.rawLabel.toLowerCase().trim()) {
      case "lifi_get_quote":
        return matchLifiQuote(ctx);
      case "lifi_prepare_approval_tx":
        return matchLifiApproval(ctx);
      case "stage_lifi_swap":
      case "lifi_prepare_swap_batch":
        return matchLifiSwapBatch(ctx);
      case "lifi_get_status":
        return matchLifiStatus(ctx);
      default:
        return matchLifiSwapPrep(ctx);
    }
  },
};
