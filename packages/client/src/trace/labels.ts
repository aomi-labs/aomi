import { tokenChainLabel } from "../package-chains";
import { parseAomiReference, type ReplyFact } from "../references";

export type ReplyFacts = ReadonlyMap<string, ReplyFact | undefined>;

/** A tool names these labels, so only a plain ticker or name may join a line. */
function factLabel(fact: ReplyFact | undefined) {
  const chip = fact?.chip;
  const plain =
    chip?.kind === "token"
      ? /^(?=.*\p{L})[\p{L}\p{N}][\p{L}\p{N}₮.+-]{0,23}$/u
      : chip?.kind === "contract" || chip?.kind === "text"
        ? /^(?=.*\p{L})[\p{L}\p{N}][\p{L}\p{N} .&'+-]{0,39}$/u
        : undefined;
  return plain?.test(chip!.label) ? chip!.label : undefined;
}

/** Labels as plain text. An `out:` one needs the facts of the same answer, and
 * stays as written when they do not name it. */
export function plainReplyLabels(text: string, facts?: ReplyFacts) {
  return text.replace(
    /\{\{((?:asset|chain|out):[a-z0-9._:/-]+)\}\}/gi,
    (tag, id: string) => {
      if (id.startsWith("out:")) return factLabel(facts?.get(id)) ?? tag;
      const ref = parseAomiReference(id.toLowerCase());
      if (ref?.kind === "asset") return ref.value.toUpperCase();
      return ref?.kind === "chain" ? tokenChainLabel(ref.value) : tag;
    },
  );
}
