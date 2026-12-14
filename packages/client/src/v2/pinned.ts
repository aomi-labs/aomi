import type { Aomi, Tool, RunOptions } from "./index";
import type { Program } from "./plan";
import { AomiError } from "./transport";
import { validatePipelineArguments } from "../pipeline/schema";

type Shape<S> = S extends { enum: readonly (infer V)[] }
  ? V
  : S extends { type: readonly (infer T)[] }
    ? Scalar<T, S>
    : S extends { type: infer T }
      ? Scalar<T, S>
      : unknown;
type Scalar<T, S> = T extends "string"
  ? string
  : T extends "integer" | "number"
    ? number
    : T extends "boolean"
      ? boolean
      : T extends "null"
        ? null
        : T extends "array"
          ? S extends { items: infer I }
            ? Shape<I>[]
            : unknown[]
          : T extends "object"
            ? S extends { properties: infer P }
              ? Inputs<
                  P,
                  S extends { required: readonly (infer R)[] } ? R : never
                >
              : Record<string, unknown>
            : unknown;
type Inputs<P, R> = {
  [K in keyof P as K extends R ? K : never]-?: Shape<P[K]>;
} & { [K in keyof P as K extends R ? never : K]?: Shape<P[K]> };
type Pin = Pick<Tool, "name"> & { input_schema: Record<string, unknown> };
function canonical(value: unknown) {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
}
/** Compare a checked-in catalog schema with the live tool before authoring a call. */
export async function bindTool<const P extends Pin>(client: Aomi, pin: P) {
  const live = await client.tools.get(pin.name);
  if (
    live.name !== pin.name ||
    canonical(live.input_schema) !== canonical(pin.input_schema)
  )
    throw new AomiError(
      "schema_changed",
      "Review the new catalog schema for " + pin.name,
    );
  type Args = Shape<P["input_schema"]> & Record<string, unknown>;
  return {
    call: (
      args: Args,
      options?: Omit<RunOptions, "agent"> & { simulate?: "evm" | "svm" },
    ) => client.call(live, args, options),
    stage: (program: Program, args: Args) => {
      validatePipelineArguments(args, live.input_schema!);
      return program.call(pin.name, args);
    },
  };
}
