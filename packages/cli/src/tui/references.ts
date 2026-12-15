import {
  CHAIN_NAMES,
  parseAomiReference,
  shortAddress,
  type ReplyFact,
} from "@aomi-labs/client";
import { chipText, chipTitle, packageName } from "@aomi-labs/client/trace";
import { paint, plain } from "../trace";

export const network = (chain: string) =>
  chain.startsWith("solana:")
    ? "Solana"
    : (CHAIN_NAMES[Number(chain.replace(/^eip155:/, ""))] ?? chain);
export type Labels = ReadonlyMap<string, string>;

export class References {
  readonly seen = new Map<string, { label: string; detail: string }>();
  constructor(
    private facts: Map<string, ReplyFact | undefined>,
    private labels: Labels,
  ) {}
  resolve = (id: string) =>
    id.startsWith("out:") ? this.facts.get(id) : parseAomiReference(id);

  private fact(id: string) {
    if (id.startsWith("out:")) return this.facts.get(id);
    return Array.from(this.facts.values()).find(
      (f) => f?.entity === id && f.chip,
    );
  }

  label = (id: string): string => {
    const ref = parseAomiReference(id);
    if (!ref) return "Unknown reference";
    if (ref.kind === "out") {
      const fact = this.facts.get(id);
      if (!fact) return "Result unavailable";
      if (fact.chip) return plain(chipText(fact.chip));
      const entity =
        fact.entity && !fact.entity.startsWith("out:")
          ? this.label(fact.entity)
          : "";
      return plain(
        [fact.amount ?? fact.value, entity].filter(Boolean).join(" ") ||
          "Result",
      );
    }
    const chip = this.fact(id)?.chip;
    if (chip && (chip.kind === "token" || chip.kind === "contract"))
      return plain(chipText(chip));
    const label = this.labels.get(id);
    if (label) return plain(label);
    switch (ref.kind) {
      case "asset":
        return ref.value;
      case "pnl":
        return ref.value.replace("USD", " USD");
      case "wallet":
        return "Wallet " + ref.value.slice(2);
      case "chain":
        return network(ref.value);
      case "package":
        return packageName(ref.value);
      case "position":
        return "Position";
      default:
        if (!("address" in ref)) return "Unknown reference";
        return (
          this.labels.get("token:" + ref.chain + "/" + ref.address) ??
          (ref.address === "native"
            ? "Native coin · " + network(ref.chain)
            : shortAddress(ref.address))
        );
    }
  };
  draw = (id: string) => {
    const label = plain(this.label(id));
    const ref = parseAomiReference(id);
    if (!ref || !this.resolve(id)) return paint.dim(label);
    if (ref.kind === "pnl")
      return ref.value.startsWith("+") ? paint.green(label) : paint.red(label);
    const fact = this.fact(id);
    const chip = fact?.chip;
    const entity = parseAomiReference(fact?.entity ?? id);
    const details = [
      entity && "address" in entity
        ? network(entity.chain) + " · " + entity.address
        : undefined,
      entity && "address" in entity && entity.owner ? entity.owner : undefined,
      chip && chipTitle(chip) !== label ? chipTitle(chip) : undefined,
      fact?.chain && network(fact.chain),
      fact?.amount,
      fact?.value,
      fact?.unit,
    ].filter(Boolean);
    const detail =
      details.join(" · ") ||
      (ref.kind === "out" ? (fact?.entity ?? "Reported by this turn") : id);
    this.seen.set(id, { label, detail: plain(detail) });
    return paint.cyan(label);
  };
  text = (text: string) =>
    text.replace(/\{\{([^{}\n]{1,240})\}\}/gu, (_, id: string) =>
      this.draw(id),
    );
}
