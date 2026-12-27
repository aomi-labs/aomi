import { useEffect, useReducer, useState } from "react";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { aomiButton } from "@aomi-labs/widget/host-composition";
import { UrlLink as Link } from "@/components/url-link";
import {
  buildBundle,
  publishBundle,
  publishVoice,
  type ModelCost,
  type Publisher,
} from "./client";
import { INPUT } from "./ui";

const source = `#[derive(serde::Deserialize, schemars::JsonSchema)]
pub struct LookupArgs {
    query: String,
}

pub struct Lookup;

impl aomi_sdk::Tool for Lookup {
    const NAME: &'static str = "lookup";
    const DESCRIPTION: &'static str = "Return the query for review.";
    type Args = LookupArgs;

    async fn run(args: LookupArgs, _ctx: &aomi_sdk::Ctx) -> aomi_sdk::Result<aomi_sdk::Outcome> {
        Ok(aomi_sdk::Outcome::data(serde_json::json!({ "query": args.query })))
    }
}

aomi_sdk::package!(Lookup);`;
const sample = JSON.stringify(
  {
    tool: "lookup",
    args: { query: "hello" },
    expect: { data: { query: "hello" } },
  },
  null,
  2,
);
const area =
  "w-full rounded-control border border-aomi-border bg-aomi-raised p-3 type-row";
const field = "flex flex-col gap-2";
type Artifact = Awaited<ReturnType<typeof buildBundle>>;

const packageDraft = z.object({
  name: z.string().default(""),
  description: z.string().default(""),
  version: z.string().default("0.1.0"),
  instructions: z.string().default(""),
  tool: z.boolean().default(false),
  rust: z.string().default(source),
  fixture: z.string().default(sample),
});

const emptyDraft = packageDraft.parse({});

export function BrowserBuild({
  publisher,
  agent,
}: {
  publisher: Publisher;
  agent: boolean;
}) {
  const query = useQueryClient();
  const key = "aomi:build:package:" + publisher.publisher;
  const [draft, edit] = useReducer(
    (state: typeof emptyDraft, patch: Partial<typeof state>) => ({ ...state, ...patch }),
    emptyDraft,
    () => {
      try {
        const saved = !agent && sessionStorage.getItem(key);
        if (saved) return packageDraft.parse(JSON.parse(saved));
      } catch {
        // Invalid or unavailable tab storage must not block editing.
      }
      return emptyDraft;
    },
  );
  const { name, description, version, instructions, tool, rust, fixture } = draft;
  const [packages, setPackages] = useState<string[]>([]);
  const [modelCost, setModelCost] = useState<ModelCost>("person");
  const [artifact, setArtifact] = useState<Artifact>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const [published, setPublished] =
    useState<Awaited<ReturnType<typeof publishBundle>>>();
  useEffect(() => {
    if (agent || draft === emptyDraft) return;
    try {
      if (published) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(draft));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }, [agent, key, draft, published]);
  const id = publisher.publisher + "/" + name;
  const live = publisher.packages.filter(
    (p) => p.active && p.live_release != null,
  );
  const valid = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name);
  const semver = /^\d+\.\d+\.\d+$/.test(version);
  const ready =
    valid &&
    !!instructions.trim() &&
    (agent
      ? packages.length > 0 &&
        packages.every((id) => live.some((p) => p.id === id))
      : !!description.trim() &&
        semver &&
        (!tool || (!!rust.trim() && !!fixture.trim())));
  async function submit() {
    if (!ready || busy || published) return;
    setError("");
    setBusy(
      agent || artifact
        ? "Publishing…"
        : tool
          ? "Compiling Rust and running the fixture…"
          : "Checking and packing…",
    );
    try {
      if (!agent && !artifact) {
        let test: unknown;
        if (tool) {
          try {
            test = JSON.parse(fixture);
          } catch {
            throw Error("Enter valid JSON in the test fixture.");
          }
        }
        setArtifact(
          await buildBundle({
            publisher: publisher.publisher,
            name,
            version,
            description,
            skill: instructions,
            ...(tool ? { rust, fixture: test } : {}),
          }),
        );
        return;
      }
      setPublished(
        agent
          ? await publishVoice(
              publisher.publisher,
              name,
              packages,
              instructions,
              modelCost,
            )
          : await publishBundle(id, artifact!.bundle),
      );
      void query.invalidateQueries({ queryKey: ["build"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed. Try again.");
    } finally {
      setBusy("");
    }
  }
  function download() {
    if (!artifact) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(artifact.bundle);
    a.download = name + ".tar";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="max-w-3xl space-y-5">
      <p>
        {agent
          ? "Choose live packages and write the agent’s voice. This agent will be public when promoted."
          : "Write a skill, optionally add a Rust tool, then check the release before publishing."}
      </p>
      <fieldset
        disabled={!!busy}
        className="min-w-0 space-y-4"
        onChange={() => {
          setArtifact(undefined);
          setPublished(undefined);
          setError("");
        }}
      >
        <div className="flex flex-wrap gap-4">
          <label className={field + " min-w-0 flex-1"}>
            {agent ? "Agent" : "Package"} name
            <input
              className={INPUT + " min-h-9"}
              maxLength={64}
              placeholder="market-data"
              value={name}
              onChange={(e) => edit({ name: e.target.value })}
            />
          </label>
          {!agent && (
            <label className={field}>
              Version
              <input
                className={INPUT + " min-h-9 w-32"}
                value={version}
                onChange={(e) => edit({ version: e.target.value })}
              />
            </label>
          )}
        </div>
        {name && !valid ? (
          <p role="alert">
            Start with a lowercase letter. Use lowercase letters, numbers and
            single hyphens between words.
          </p>
        ) : (
          <p className="type-meta text-aomi-muted break-all">
            {publisher.publisher}/{name || "…"}
          </p>
        )}
        {!agent && !semver && (
          <p role="alert">Use three numbers, such as 0.1.0.</p>
        )}
        {agent ? (
          <fieldset className="space-y-2">
            <legend>Live packages</legend>
            {!live.length && (
              <p>
                Promote a package in{" "}
                <Link className="underline" href="/releases">
                  Releases
                </Link>{" "}
                before creating an agent.
              </p>
            )}
            {packages
              .filter((id) => !live.some((p) => p.id === id))
              .map((id) => (
                <p key={id} role="alert">
                  {id} is no longer live.{" "}
                  <button
                    type="button"
                    className={aomiButton({ variant: "danger", size: "sm" })}
                    onClick={() =>
                      setPackages(packages.filter((p) => p !== id))
                    }
                  >
                    Remove package
                  </button>
                </p>
              ))}
            {live.map((p) => (
              <label key={p.id} className="flex items-center gap-2 break-all">
                <input
                  type="checkbox"
                  checked={packages.includes(p.id)}
                  onChange={(e) =>
                    setPackages(
                      e.target.checked
                        ? [...packages, p.id]
                        : packages.filter((x) => x !== p.id),
                    )
                  }
                />
                {p.id}
              </label>
            ))}
          </fieldset>
        ) : (
          <label className={field}>
            Description
            <input
              className={INPUT + " min-h-9"}
              maxLength={240}
              value={description}
              onChange={(e) => edit({ description: e.target.value })}
              placeholder="When should an agent use this skill?"
            />
          </label>
        )}
        {agent && (
          <fieldset className="space-y-2">
            <legend>Who pays for model usage</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="model-cost"
                checked={modelCost === "person"}
                onChange={() => setModelCost("person")}
              />
              Each person, from their own Aomi balance
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="model-cost"
                checked={modelCost === "builder"}
                onChange={() => setModelCost("builder")}
              />
              You, through your own provider key
            </label>
            {modelCost === "builder" && (
              <p className="type-meta">
                Needs a provider key assigned to this agent. After publishing,
                assign one in{" "}
                <Link className="underline" href="/providers">
                  Provider
                </Link>
                , then promote. It only answers with models that key covers, and
                never falls back to the person’s balance.
              </p>
            )}
            {!published && publisher.agents.some((a) => a.id === id) && (
              <p className="type-meta">
                {id} already exists. This adds a release to it, and promoting
                that release applies the payer chosen here.
              </p>
            )}
          </fieldset>
        )}
        <label className={field}>
          {agent ? "Agent voice" : "Skill instructions"}
          <textarea
            className={area}
            rows={5}
            maxLength={16000}
            value={instructions}
            onChange={(e) => edit({ instructions: e.target.value })}
            placeholder={
              agent
                ? "Describe the agent’s role and how it should respond."
                : "Explain the steps to follow and what to return."
            }
          />
        </label>
        {!agent && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={tool}
              onChange={(e) => edit({ tool: e.target.checked })}
            />
            Include a Rust tool and test fixture
          </label>
        )}
        {!agent && tool && (
          <>
            <p className="type-meta">
              Compiled in an offline sandbox with the Aomi SDK. Edit the example
              and its expected response together.
            </p>
            <label className={field}>
              Rust source
              <textarea
                className={area + " font-mono"}
                spellCheck={false}
                rows={14}
                value={rust}
                onChange={(e) => edit({ rust: e.target.value })}
              />
            </label>
            <label className={field}>
              Test fixture (JSON)
              <textarea
                className={area + " font-mono"}
                spellCheck={false}
                rows={8}
                value={fixture}
                onChange={(e) => edit({ fixture: e.target.value })}
              />
            </label>
          </>
        )}
      </fieldset>
      {artifact && (
        <div className="bg-aomi-surface-2 rounded-control space-y-2 p-4">
          <p role="status">
            Checks passed ·{" "}
            {artifact.tests
              ? artifact.tests + " fixture passed"
              : "Skill only, no fixtures"}{" "}
            · {Math.ceil(artifact.bundle.size / 1024)} KB
          </p>
          <p className="type-meta break-all">Digest {artifact.digest}</p>
          <button className={aomiButton({ size: "sm" })} onClick={download}>
            Download bundle
          </button>
        </div>
      )}
      {storageFailed && (
        <p role="alert" className="type-control">
          {published
            ? "Couldn’t remove the saved draft. It may reappear after you reload."
            : "Draft storage unavailable. Copy your work before reloading."}
        </p>
      )}
      {error && (
        <pre role="alert" className="type-control break-all whitespace-pre-wrap">
          {error}
        </pre>
      )}
      {published ? (
        <div role="status" className="space-y-2">
          <p>
            Published {id} #{published.release.number}. Promote it to make it
            live.
          </p>
          {agent && modelCost === "builder" && (
            <p>
              First assign a provider key to it in{" "}
              <Link className="underline" href="/providers">
                Provider
              </Link>
              .
            </p>
          )}
          {published.warnings?.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <Link className="underline" href="/releases">
            Review and promote in Releases
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          <button
            className={aomiButton({ size: "sm" })}
            disabled={!ready || !!busy}
            onClick={submit}
          >
            {busy ||
              (agent
                ? "Publish agent"
                : artifact
                  ? "Publish package"
                  : "Build and test")}
          </button>
          <p className="type-meta text-aomi-muted" role="status">
            {busy
              ? "Keep this page open until the request finishes."
              : "Publishing creates a release. Promotion is a separate step."}
          </p>
        </div>
      )}
    </div>
  );
}
