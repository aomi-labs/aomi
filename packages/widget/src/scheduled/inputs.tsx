import { Fragment } from "react";
import type { WorkflowInput } from "@aomi-labs/client";
import {
  WalletIcon,
  CoinIcon,
  StackIcon,
  CurrencyCircleDollarIcon,
  HashIcon,
  TextTIcon,
  ListChecksIcon,
  ArrowsLeftRightIcon,
} from "@/icons/ui-icons";

const glyphs = {
  wallet: WalletIcon,
  token: CoinIcon,
  chain: StackIcon,
  amount: CurrencyCircleDollarIcon,
  number: HashIcon,
  text: TextTIcon,
  choice: ListChecksIcon,
  split: ArrowsLeftRightIcon,
};

export function InputIcon({ type }: { type: WorkflowInput["type"] }) {
  const Icon = glyphs[type];
  return <Icon size={16} className="shrink-0" />;
}

export function inputLabel(name: string) {
  const label = name
    .replaceAll("_", " ")
    .replace(
      /(?<=[a-z0-9])[A-Z]+/g,
      (word) => " " + (word.length === 1 ? word.toLowerCase() : word),
    );
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function InputTag({ input }: { input: WorkflowInput }) {
  return (
    <span className="type-control rounded-chip bg-aomi-surface-2 inline-flex max-w-full items-center gap-1.5 px-2 py-1 font-medium">
      <InputIcon type={input.type} />
      <span className="break-words">{inputLabel(input.name)}</span>
    </span>
  );
}

// The editor and reader resolve the same tokens, including "$Wallet 2".
export function instructionParts(body: string, inputs: WorkflowInput[]) {
  const fields = inputs
    .filter(({ name }) => name)
    .sort((a, b) => b.name.length - a.name.length);
  return body.split("$").map((part, i) => {
    const input = i
      ? fields.find(
          ({ name }) =>
            part.startsWith(name) && !/^\w/.test(part.slice(name.length)),
        )
      : undefined;
    return {
      input,
      text: input ? part.slice(input.name.length) : (i ? "$" : "") + part,
    };
  });
}

export function Instructions({
  body,
  inputs,
}: {
  body: string;
  inputs: WorkflowInput[];
}) {
  return (
    <p className="leading-relaxed break-words whitespace-pre-wrap">
      {instructionParts(body, inputs).map(({ input, text }, i) => (
        <Fragment key={i}>
          {input && <InputTag input={input} />}
          {text}
        </Fragment>
      ))}
    </p>
  );
}
