export type Plan = { readonly stmts: readonly object[] };
export type ToolArgs = Record<string, unknown>;

// Use the server's JSON plan IR. User strings are literal values, never DSL.
function literal(value: unknown, owner?: Program): object {
  if (value instanceof Reference)
    return { expr: "ref", ...value.resolve(owner) };
  if (value === null) return { expr: "null" };
  if (typeof value === "boolean") return { expr: "bool", value };
  if (typeof value === "string") return { expr: "str", value };
  if (typeof value === "number" && Number.isSafeInteger(value))
    return { expr: "number", value: String(value) };
  if (Array.isArray(value))
    return { expr: "array", items: value.map((item) => literal(item, owner)) };
  if (
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  )
    return {
      expr: "object",
      entries: Object.entries(value).map(([key, v]) => ({
        key,
        value: literal(v, owner),
      })),
    };
  throw new TypeError(
    "Use JSON values and pass exact decimal amounts as strings",
  );
}

type Segment = { seg: "field"; of: string } | { seg: "index"; of: number };
export class Reference<T> {
  constructor(
    private owner: Program,
    private root: string,
    private path: Segment[] = [],
  ) {}
  resolve(owner?: Program) {
    if (owner !== this.owner)
      throw new TypeError("Reference belongs to a different program");
    return { root: this.root, path: this.path };
  }
  field<K extends keyof T & string>(key: K): Reference<T[K]> {
    return new Reference(this.owner, this.root, [
      ...this.path,
      { seg: "field", of: key },
    ]);
  }
  at(index: number): Reference<T extends readonly (infer U)[] ? U : unknown> {
    if (!Number.isSafeInteger(index) || index < 0)
      throw new TypeError("Invalid reference index");
    return new Reference(this.owner, this.root, [
      ...this.path,
      { seg: "index", of: index },
    ]);
  }
}

export class Program implements Plan {
  readonly stmts: object[] = [];
  #complete = false;
  #append(stmt: object) {
    if (this.#complete) throw new TypeError("Cannot append after return");
    this.stmts.push(stmt);
  }
  call<T = Record<string, unknown>>(tool: string, args: ToolArgs) {
    const bind = "step" + this.stmts.length;
    const values = Object.entries(args).map(([key, v]) => ({
      key,
      value:
        v instanceof Reference
          ? { arg: "ref", ...v.resolve(this) }
          : { arg: "expr", value: literal(v, this) },
    }));
    this.#append({ kind: "run", bind, pipeline: [{ tool, args: values }] });
    return new Reference<T>(this, bind);
  }
  assert(
    left: unknown,
    op: "eq" | "ne" | "lt" | "le" | "gt" | "ge",
    right: unknown,
    message?: string,
  ) {
    this.#append({
      kind: "assert",
      lhs: literal(left, this),
      op,
      rhs: literal(right, this),
      message,
    });
  }
  simulate(family: "evm" | "svm", steps: Reference<unknown>) {
    return this.call(family + "_simulate", { steps });
  }
  return(value: Reference<unknown>) {
    this.#append({ kind: "return", value: value.resolve(this) });
    this.#complete = true;
  }
}

export function callPlan(
  tool: string,
  args: ToolArgs,
  simulate?: "evm" | "svm",
): Plan {
  const plan = new Program();
  const result = plan.call(tool, args);
  if (simulate) {
    plan.simulate(simulate, result.field("steps"));
    plan.return(result);
  }
  return plan;
}
