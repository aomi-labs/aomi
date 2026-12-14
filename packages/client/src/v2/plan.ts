export type Plan = { readonly stmts: readonly object[] };
export type ToolArgs = Record<string, unknown>;

// Use the server's JSON plan IR. User strings are literal values, never DSL.
function literal(value: unknown): object {
  if (value === null) return { expr: "null" };
  if (typeof value === "boolean") return { expr: "bool", value };
  if (typeof value === "string") return { expr: "str", value };
  if (typeof value === "number" && Number.isSafeInteger(value))
    return { expr: "number", value: String(value) };
  if (Array.isArray(value)) return { expr: "array", items: value.map(literal) };
  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return {
      expr: "object",
      entries: Object.entries(value).map(([key, v]) => ({
        key,
        value: literal(v),
      })),
    };
  throw new TypeError(
    "Use JSON values and pass exact decimal amounts as strings",
  );
}

export function callPlan(
  tool: string,
  args: ToolArgs,
  simulate?: "evm" | "svm",
): Plan {
  const values = Object.entries(args).map(([key, v]) => ({
    key,
    value: { arg: "expr", value: literal(v) },
  }));
  const call = {
    kind: "run",
    bind: "result",
    pipeline: [{ tool, args: values }],
  };
  if (!simulate) return { stmts: [call] };
  const steps = {
    arg: "ref",
    root: "result",
    path: [{ seg: "field", of: "steps" }],
  };
  return {
    stmts: [
      call,
      {
        kind: "run",
        pipeline: [
          {
            tool: simulate + "_simulate",
            args: [{ key: "steps", value: steps }],
          },
        ],
      },
      { kind: "return", value: { root: "result" } },
    ],
  };
}
