type Detail = { label?: string; value?: string };
type Chip = { icon?: string; label?: string; status?: string };
/** The parts of an agent event this reads. The model writes none of them. */
export type ToolEvent = {
  type?: string;
  tool_name?: string | null;
  tool_result?: [string, string] | null;
  result?: unknown;
  /** When the host recorded the result, in Unix seconds. */
  occurred_at?: number;
  display?: {
    chips?: Chip[];
    details?: Detail[];
  };
};

/** One successful tool result. Its arguments are the model's, so they are left out. */
export type Read = {
  tool: string;
  result: unknown;
  at: number;
  /** The package the host says answered, by name. Absent for anything else. */
  source?: string;
  details: Detail[];
};

/** Alternatives a guest might explore. No pair establishes trading support. */
export const ACTIONS = {
  bullish: ["buy"],
  bearish: ["sell", "reduce", "hedge"],
  hedge: ["reduce", "hedge"],
  income: ["lend", "compare"],
  uncertain: ["compare", "observe"],
  event_yes: ["predict_yes"],
  event_no: ["predict_no"],
} as const;

type Intent = keyof typeof ACTIONS;
type Candidate = { intent: Intent; action: (typeof ACTIONS)[Intent][number] };

export type Card = {
  candidateActions?: Candidate[];
  /** The story's headline, exactly as the search result gives it. */
  label: string;
  /** The question a visitor sends by tapping the card. */
  prompt: string;
  /** The live figure, printed here from the source's record. */
  context: string;
  source: string;
  /** The story behind the headline. The figure's source is named in `source`. */
  url: string;
};
export type Dated = { card: Card; observedAt: number };

export const HOUR = 3_600_000;
const STORY_AGE = 48 * HOUR;
/** Clock difference allowed between a source and this Worker. */
const SKEW = 60_000;
// A neutral headline can otherwise be answered as a research-only question.
// The invitation is part of the visible prompt sent on tap.
const INVITATION = " Ask my view first, then help me decide.";
const LIMITS = { headline: 160, prompt: 140, asset: 40 };

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function readOf(event: ToolEvent): Read | null {
  let result = event.result ?? event.tool_result?.[1];
  if (typeof result === "string")
    try {
      result = JSON.parse(result);
    } catch {
      return null;
    }
  if (!event.tool_name || !event.occurred_at || !isFields(result)) return null;
  const { chips = [], details = [] } = event.display ?? {};
  if (result.error || chips.some(({ status }) => status === "failed"))
    return null;
  // `run_code` can return anything the model typed, whatever it called.
  const from =
    event.tool_name === "run_code"
      ? undefined
      : chips.find(({ icon }) =>
          details.some(({ label }) => icon === `package:${label?.slice(5)}`),
        );
  return {
    tool: event.tool_name,
    result,
    at: event.occurred_at * 1000,
    source: from?.label,
    details,
  };
}

const words = (value: string) =>
  value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
function mentions(line: string, name: string) {
  const [all, wanted] = [words(line), words(name)];
  return (
    wanted.length > 0 &&
    all.some((_, i) => wanted.every((word, at) => all[i + at] === word))
  );
}

// A record may carry both a ticker and a canonical key (e.g. coingecko:bitcoin).
// Query text, quote currencies and arbitrary strings are not asset identities.
function identities(row: Fields) {
  const primary = row.symbol ?? row.coin ?? row.asset;
  const key = typeof row.key === "string" ? row.key : "";
  return [
    primary ?? row.market,
    key.includes(":") ? key.split(":").at(-1) : undefined,
  ]
    .filter((name): name is string => typeof name === "string")
    .map((name) => name.toLowerCase());
}
const OBSERVED =
  /^(time|timestamp|date|at|as_?of|(updated|fetched|observed|read|quoted)_?at)$/i;

function instant(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value || NaN);
  if (Number.isFinite(number)) return number > 1e11 ? number : number * 1000;
  return typeof value === "string" ? Date.parse(value) : NaN;
}

type Evidence = { figure: string | null; observedAt: number };

/** What the figure measures, in the source's own words: "change 24h". */
function measure(metric: string, around: Fields[]): string {
  const name = metric
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[_\s]+/)
    .filter((word) => !/^(usd|pct|percent|price)$/i.test(word))
    .map((word) =>
      /^(ap[ry]|tvl)$/i.test(word) ? word.toUpperCase() : word.toLowerCase(),
    );
  const period = /change/i.test(metric)
    ? around
        .flatMap((fields) => Object.entries(fields))
        .find(([key]) => /period|span|window/i.test(key))?.[1]
    : undefined;
  return [...name, ...(typeof period === "string" ? [period] : [])].join(" ");
}

const PERIODS: Record<string, string> = {
  h: "hour",
  hr: "hour",
  d: "day",
  w: "week",
  y: "year",
  yr: "year",
};
/** "/ h" and "per hours" both read "per hour"; "/ 8h" reads "per 8 hours". */
function per(count = "", unit?: string): string {
  if (!unit) return "";
  const word = unit.toLowerCase().replace(/(?<=..)s$/, "");
  const name = PERIODS[word] ?? word;
  return Number(count) > 1 ? ` per ${count} ${name}s` : ` per ${name}`;
}

/**
 * A bare rate as the host printed it. Sources disagree on whether one is a
 * fraction, so only a print with the same digits and sign settles it, and its
 * precision and period are kept. Prints that disagree, a nonzero rate printed
 * as zero, and funding without a period give no figure.
 */
function printedRate(metric: string, value: number, details: Read["details"]) {
  const found = new Set<string>();
  for (const { label, value: printed } of details) {
    if (
      !printed ||
      (label &&
        !/^(rate|latest)$/i.test(label) &&
        words(label).join("") !== words(metric).join(""))
    )
      continue;
    const match =
      /^([+\-−]?)(\d[\d,]*(?:\.(\d+))?)[ \t]*%(?:[ \t]*(?:per[ \t]|\/)[ \t]*(\d*)[ \t]*(\p{L}+))?$/u.exec(
        printed.trim(),
      );
    if (!match) continue;
    const [, sign = "", digits, places = "", count, unit] = match;
    const plain = digits!.replaceAll(",", "");
    if (!Number(plain) || value < 0 !== /[-−]/.test(sign)) continue;
    for (const scale of [1, 100])
      if ((Math.abs(value) * scale).toFixed(places.length) === plain)
        found.add(
          `${scale}|${sign.replace("-", "−")}${digits}%${per(count, unit)}`,
        );
  }
  // The same figure with and without "+" is one figure.
  const figures = new Set([...found].map((row) => row.replace("|+", "|")));
  if (figures.size !== 1) return null;
  const figure = [...found].sort()[0]!.split("|")[1]!;
  return /funding/i.test(metric) && !/ per /.test(figure) ? null : figure;
}

const PERCENT = /(^|_)(pct|percent)(_|$)/i;
const RATE = /ap[ry]|yield|rate/i;

/** The figure in one field, with the unit the field or the host gives it. */
function print(metric: string, raw: unknown, around: Fields[], read: Read) {
  const value =
    typeof raw === "number" || (typeof raw === "string" && raw.trim())
      ? Number(raw)
      : NaN;
  if (!Number.isFinite(value)) return null;
  const signed = /change|premium|funding|return|pnl/i.test(metric);
  const sign = value < 0 ? "−" : signed && value > 0 ? "+" : "";
  const size = Math.abs(value);
  const percent = (n: number) =>
    `${sign}${n.toLocaleString(
      "en-US",
      // A small move is not no move.
      n < 0.1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 },
    )}%`;
  if (PERCENT.test(metric)) return percent(size);
  const quoted = around.find((fields) => fields.unit ?? fields.currency);
  if (
    /(^|_)usd(_|$)/i.test(metric) ||
    (/^price$/i.test(metric) &&
      /^usd$/i.test(String(quoted?.unit ?? quoted?.currency)))
  )
    return `${sign}$${size.toLocaleString(
      "en-US",
      size >= 1e6
        ? { notation: "compact", maximumFractionDigits: 2 }
        : size >= 1
          ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
          : { maximumSignificantDigits: 4 },
    )}`;
  if (RATE.test(metric)) return printedRate(metric, value, read.details);
  return null;
}

/**
 * The value of `metric` in the one record that names `asset`. The value, unit,
 * asset and time all come from that record and the objects around it. Two
 * records that disagree are no evidence.
 */
function evidence(
  read: Read,
  asset: string,
  metric: string,
  now: number,
): Evidence | null {
  const found: Evidence[] = [];
  const hostRate = RATE.test(metric) && !PERCENT.test(metric);
  let unusable = false;
  const visit = (node: unknown, around: Fields[], inherited: string[]) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item, around, inherited);
      return;
    }
    if (!isFields(node)) return;
    const near = [node, ...around];
    const own = identities(node);
    const names = own.length ? own : inherited;
    const matches = names.includes(asset.toLowerCase());
    // Host displays belong to the whole result, not a row within it.
    if (hostRate && !matches && (own.length || Object.hasOwn(node, metric)))
      unusable = true;
    if (Object.hasOwn(node, metric) && matches) {
      const times = near.flatMap((fields) =>
        Object.entries(fields).flatMap(([key, value]) =>
          OBSERVED.test(key) && value != null ? [instant(value)] : [],
        ),
      );
      const observedAt = Math.min(read.at, ...times);
      const figure = print(metric, node[metric], near, read);
      // A live figure needs the source's own time. One that is absent, cannot
      // be read or lies ahead is not a time.
      if (times.length && times.every((time) => time <= now + SKEW))
        found.push({
          figure: figure && `${figure} ${measure(metric, near)}`.trim(),
          observedAt,
        });
      else unusable = true;
    }
    for (const value of Object.values(node)) visit(value, near, names);
  };
  visit(read.result, [], []);
  if (unusable || !found.length) return null;
  const observedAt = Math.max(...found.map((row) => row.observedAt));
  const latest = found.filter((row) => row.observedAt === observedAt);
  return new Set(latest.map(({ figure }) => figure)).size === 1
    ? latest[0]!
    : null;
}

/** Whether a search result says its page is from the last two days. */
function recent(age: unknown, at: number, now: number): boolean {
  if (typeof age !== "string") return false;
  const [, count, unit] =
    /^(\d+|an?) (minute|hour|day)s? ago$/i.exec(age.trim()) ?? [];
  const span = { minute: 60_000, hour: HOUR, day: 24 * HOUR };
  const published = unit
    ? at - (Number(count) || 1) * span[unit.toLowerCase() as keyof typeof span]
    : Date.parse(age);
  return published <= now + SKEW && now - published <= STORY_AGE;
}

/** The headline a search gave for this page, when it is recent and names the asset. */
function headline(
  reads: readonly Read[],
  url: string,
  asset: string,
  now: number,
): string | null {
  for (const { tool, result, at } of reads) {
    const rows = (result as Fields).results;
    if (tool !== "web_search" || !Array.isArray(rows)) continue;
    for (const row of rows as Fields[])
      if (
        row?.url === url &&
        recent(row.age, at, now) &&
        mentions(`${row.title ?? ""} ${row.snippet ?? ""}`, asset)
      ) {
        const title = typeof row.title === "string" ? row.title.trim() : "";
        // Shown and sent as it is, so one that could act as markup is dropped.
        if (
          title &&
          title.length <= LIMITS.headline &&
          !/[\p{C}{}<>`]|~~~/u.test(title)
        )
          return title;
      }
  }
  return null;
}

function text(value: unknown, limit: number): string | null {
  if (typeof value !== "string") return null;
  const line = value.trim();
  return line && line.length <= limit && !/[\n\r{}<>|`]/.test(line)
    ? line
    : null;
}

/** Only the card's verified asset and read supply context. Ignore malformed
 * sets as a whole so filtering can't turn a choice into a single suggestion. */
function candidates(value: unknown, tool: string, metric: string) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 4) return;
  const seen = new Set<string>();
  const result: Candidate[] = [];
  const evidence = `${tool} ${metric}`;
  for (const pair of value) {
    if (!isFields(pair) || Object.keys(pair).length !== 2) return;
    const { intent, action } = pair;
    if (typeof intent !== "string" || !Object.hasOwn(ACTIONS, intent)) return;
    const allowed = ACTIONS[intent as Intent];
    const choice = allowed.find((name) => name === action);
    if (!choice || seen.has(intent)) return;
    if (intent === "income" && !/ap[ry]|yield|lend|supply_rate/i.test(evidence))
      return;
    if (
      intent.startsWith("event_") &&
      !/predict|outcome|probability|event_|odds/i.test(evidence)
    )
      return;
    seen.add(intent);
    result.push({ intent: intent as Intent, action: choice });
  }
  return result;
}

function link(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password
    ? value
    : null;
}

/**
 * The ideas in the agent's reply that its own reads support. The agent words the
 * question and points at a story, a tool, an asset and a field. The headline,
 * figure, unit, source and time are taken from those records, never from the
 * reply. An idea without a
 * current record or a recent story about the same asset is dropped.
 */
export function cardsFrom(
  reply: string,
  reads: readonly Read[],
  now: number,
): Dated[] {
  const body = /^~~~ideas[ \t]*\n([\s\S]*?)\n~~~/m.exec(reply)?.[1];
  let rows: unknown;
  try {
    rows = JSON.parse(body ?? "");
  } catch {
    return [];
  }
  const taken = new Set<string>();
  return (Array.isArray(rows) ? rows : []).flatMap((row): Dated[] => {
    const prompt = text(row?.prompt, LIMITS.prompt);
    const asset = text(row?.asset, LIMITS.asset);
    const url = link(row?.url);
    if (!prompt || !asset || !url) return [];
    if (typeof row.metric !== "string" || typeof row.tool !== "string")
      return [];
    // News is a question about that asset, and never Aomi's opinion. The one
    // figure on a card is the one printed below.
    if (
      !/[?？]$/.test(prompt) ||
      !mentions(prompt, asset) ||
      /[$%¢€£]/.test(prompt) ||
      taken.has(prompt)
    )
      return [];
    const read = reads
      .filter(
        ({ tool, source, result }) =>
          source &&
          tool === row.tool &&
          mentions(JSON.stringify(result), asset),
      )
      .at(-1);
    const held = read && evidence(read, asset, row.metric, now);
    const label = headline(reads, url, asset, now);
    if (!read || !held?.figure || now - held.observedAt >= HOUR || !label)
      return [];
    const candidateActions =
      prompt.length + INVITATION.length <= LIMITS.prompt
        ? candidates(row.candidateActions, read.tool, row.metric)
        : undefined;
    taken.add(prompt);
    const time = new Date(held.observedAt).toISOString().replace("T", " ");
    return [
      {
        observedAt: held.observedAt,
        card: {
          label,
          prompt: candidateActions ? prompt + INVITATION : prompt,
          ...(candidateActions && { candidateActions }),
          context: `${asset} ${held.figure}`,
          source: `${read.source} · ${time.slice(0, 16)} UTC`,
          url,
        },
      },
    ];
  });
}
