import { tokenChainLabel } from "../package-chains";
import { parseAomiReference, type ReplyFact } from "../references";

export type PlanRow = { label: string; value: string; note?: string };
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

/** What a card's figure can hold. */
const VALUE = 16;

/** Cuts a token amount to what a card can show. Never rounds it up. */
const short = (value: string) =>
  value.replace(
    /^(~?)([1-9][\d,]*)\.(\d+)(?= [A-Za-z])/,
    (_, about: string, whole: string, cents: string) =>
      `${about}${whole}.${cents.slice(0, whole.length > 2 ? 2 : 4)}`,
  );

/** Only an estimate, marked "~", may lose digits to fit. An exact amount that
 * is too long draws nothing. */
const fit = (value: string) =>
  value.length > VALUE && value.startsWith("~")
    ? short(value).replace(/^(~0\.0*[1-9]\d{3})\d+(?= [A-Za-z])/, "$1")
    : value;

/** Up to three "label | value | note" lines. A malformed plan draws nothing. */
export function planRows(body: string, facts?: ReplyFacts): PlanRow[] {
  const lines = plainReplyLabels(body, facts)
    .split("\n")
    .filter((line) => line.trim());
  const rows = lines.map((line) => {
    const [label = "", written = "", note, ...rest] = line
      .split("|")
      .map((part) => part.trim());
    const value = fit(written);
    return !rest.length &&
      label.length <= 40 &&
      value.length <= VALUE &&
      label &&
      value &&
      !/[<>{}]/.test(line)
      ? { label, value: short(value), note: note || undefined }
      : null;
  });
  return rows.length <= 3 && rows.every((row) => row !== null) ? rows : [];
}
