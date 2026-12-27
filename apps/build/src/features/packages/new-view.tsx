import { BrowserBuild } from "./browser-build";
import { useEffect, useState } from "react";
import { NavigationTab } from "@aomi-labs/widget/controls";
import { cn } from "@aomi-labs/widget";
import { aomiButton } from "@aomi-labs/widget/host-composition";
import { ArrowUpRightIcon, GithubLogoIcon, PenNibIcon } from "@aomi-labs/widget/icons";
import { UrlLink as Link } from "@/components/url-link";
import { PageHeader, pageFrame } from "@/components/control-plane/page";
import { usePublisher } from "./hooks";
import { INPUT } from "./ui";
import { publishCommand, shellWord } from "./commands";

const paths = {
  Start:
    "Create a folder with a root aomi.yaml and your first package. Run this from the parent folder.",
  Package:
    "Add a text-only package under packages/ from the root of your existing repository.",
  Agent:
    "Add an agent to aomi.yaml with every package in this repository. Review its package access before publishing.",
  Migrate:
    "Convert a 1.x aomi.toml project into a new sibling folder. Your original files stay in place.",
  Publish:
    "Check an existing repository from the folder containing its root aomi.yaml.",
};
type Path = keyof typeof paths;
const modes = {
  Starter: "Start from example",
  Package: "Package",
  Agent: "Agent",
  CLI: "New with CLI",
};
const tabKey = "aomi:build:new-tab";
const example = "https://github.com/aomi-labs/example";

function Command({ value }: { value: string }) {
  const [message, setMessage] = useState("");
  return (
    <div className="bg-aomi-surface-2 rounded-control flex flex-wrap items-center gap-3 p-3">
      <pre className="w-full min-w-0 type-control break-all whitespace-pre-wrap sm:w-auto sm:flex-1">
        <code>{value}</code>
      </pre>
      <button
        aria-label={`Copy ${value}`}
        className={aomiButton({ size: "sm" })}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setMessage("Copied");
          } catch {
            setMessage("Select the command to copy manually");
          }
        }}
      >
        Copy
      </button>
      <span role="status" className="type-meta basis-full empty:hidden">
        {message}
      </span>
    </div>
  );
}

export function NewView() {
  const [mode, setMode] = useState<keyof typeof modes>("Starter");
  useEffect(() => {
    try {
      const tab = sessionStorage.getItem(tabKey);
      if (tab && Object.hasOwn(modes, tab)) setMode(tab as keyof typeof modes);
    } catch {
      // The page still works when browser storage is disabled.
    }
  }, []);
  function selectTab(tab: keyof typeof modes) {
    setMode(tab);
    try {
      sessionStorage.setItem(tabKey, tab);
    } catch {
      // Keep the selection in memory.
    }
  }
  const [showSetup, setShowSetup] = useState(false);
  const [fork, setFork] = useState("");
  const repo = fork
    .trim()
    .replace(/\/$/, "")
    .replace(/\.git$/, "");
  const validFork =
    /^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(
      repo,
    );
  const [path, choose] = useState<Path>("Start");
  const [name, setName] = useState("");
  const publisher = usePublisher();
  const slug = publisher.data?.publisher;
  const named = path !== "Migrate" && path !== "Publish";
  const valid = !named || /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name);
  const setup = {
    Start: slug
      ? `aomi build init ${name} --publisher ${shellWord(slug)} && cd ${name}`
      : "",
    Package: `aomi build new package ${name}`,
    Agent: `aomi build new agent ${name}`,
    Migrate: "aomi build migrate --out ../aomi-migrated && cd ../aomi-migrated",
    Publish: "aomi build manifest --json",
  }[path];
  const kind = path === "Agent" ? "agent" : named ? "package" : undefined;
  const publish =
    typeof window === "undefined" ? "" : publishCommand(kind, name);
  const step = "type-section-page";
  const keyNote = (
    <p>
      Set AOMI_BUILDER_KEY in your terminal using a{" "}
      <a className="underline" href="/keys" target="_blank" rel="noreferrer">
        builder key (new tab)
      </a>{" "}
      for this environment. Uploading leaves the current release unchanged.
    </p>
  );
  return (
    <div className={pageFrame}>
      <PageHeader
        title="New"
        description={<p>Start from a working example or build your own.</p>}
        actions={
          <Link href="/create" className={aomiButton()}>
            <PenNibIcon />
            Create with AI
          </Link>
        }
      />
      <nav
        aria-label="Create with"
        className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap"
      >
        {(Object.keys(modes) as (keyof typeof modes)[]).map((item) => (
          <NavigationTab
            key={item}
            active={mode === item}
            onClick={() => selectTab(item)}
          >
            {modes[item]}
          </NavigationTab>
        ))}
      </nav>
      {mode === "Starter" && (
        <div className="max-w-3xl space-y-6">
          <section className="bg-aomi-surface-2 rounded-control space-y-3 p-5">
            <div>
              <h2 className="type-section-page">Savings Vault</h2>
              <p className="type-meta text-aomi-muted">
                Package and agent · aomi-labs/example/extend
              </p>
            </div>
            <p>
              Saver checks how much USDC a wallet can withdraw on Base. Fork the
              repository to get the agent and its Savings Vault package.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                className={aomiButton({ variant: "primary" })}
                href={example + "/fork"}
                onClick={() => setShowSetup(true)}
                target="_blank"
                rel="noreferrer"
              >
                <GithubLogoIcon />
                Fork on GitHub
              </a>
              <a
                className={aomiButton()}
                href={example + "/tree/main/extend"}
                target="_blank"
                rel="noreferrer"
              >
                View source
                <ArrowUpRightIcon />
              </a>
            </div>
          </section>
          <button
            type="button"
            className={aomiButton()}
            aria-expanded={showSetup}
            aria-controls="fork-setup"
            onClick={() => setShowSetup(!showSetup)}
          >
            {showSetup
              ? "Hide setup steps"
              : "Already forked? Show setup steps"}
          </button>
          <ol id="fork-setup" hidden={!showSetup} className="space-y-6">
            <li className="space-y-3">
              <h3 className={step}>1. Clone your fork</h3>
              <label className="flex flex-col gap-2">
                Paste the HTTPS URL from Code on your GitHub fork
                <input
                  type="url"
                  className={cn(INPUT, "w-full flex-none")}
                  placeholder="https://github.com/your-name/example.git"
                  value={fork}
                  onChange={(e) => setFork(e.target.value)}
                />
              </label>
              {validFork ? (
                <Command
                  key={repo}
                  value={`git clone ${repo}.git aomi-starter && cd aomi-starter/extend`}
                />
              ) : (
                fork && (
                  <p role="alert">
                    Use a GitHub repository URL ending in owner/repository or
                    owner/repository.git.
                  </p>
                )
              )}
            </li>
            <li className="space-y-3">
              <h3 className={step}>2. Make it yours</h3>
              <p>
                In <code>aomi.yaml</code> inside <code>extend/</code>, set{" "}
                <code>project.publisher</code> to{" "}
                {slug ? <code>{slug}</code> : "your publisher"}. In Saver’s
                package list, change <code>example/savings-vault</code> to{" "}
                <code className="break-all">
                  {slug ?? "your-publisher"}/savings-vault
                </code>
                .
              </p>
            </li>
            <li className="space-y-3">
              <h3 className={step}>3. Install the CLI and check</h3>
              <Command value="npm install -g @aomi-labs/cli@latest" />
              <Command value="aomi build doctor && aomi build test" />
            </li>
            <li className="space-y-3">
              <h3 className={step}>4. Publish the package, then Saver</h3>
              <p>
                Saver is public by default. You pay for guest model usage once
                it goes live. Review its audience and model cost in{" "}
                <code>aomi.yaml</code> before publishing.
              </p>
              {keyNote}
              <Command value={publishCommand("package", "savings-vault")} />
              <p>
                Promote savings-vault in{" "}
                <Link href="/releases" className="underline">
                  Releases
                </Link>
                , then upload the agent that depends on it.
              </p>
              <Command value={publishCommand("agent", "saver")} />
              <p>
                Review and promote Saver in{" "}
                <Link href="/releases" className="underline">
                  Releases
                </Link>{" "}
                when you’re ready to go live.
              </p>
            </li>
          </ol>
        </div>
      )}
      {publisher.data?.publisher ? (
        (["Package", "Agent"] as const).map((kind) => (
          <div
            key={publisher.data.publisher + "/" + kind}
            hidden={mode !== kind}
          >
            <BrowserBuild
              publisher={publisher.data!}
              agent={kind === "Agent"}
            />
          </div>
        ))
      ) : mode === "CLI" || mode === "Starter" ? null : publisher.isPending ? (
        <p role="status">Loading publisher…</p>
      ) : (
        <p role="alert">
          Publisher unavailable.{" "}
          <button
            className={aomiButton({ size: "sm" })}
            onClick={() => void publisher.refetch()}
          >
            Retry
          </button>
        </p>
      )}
      {mode === "CLI" && (
        <>
          <section className="max-w-3xl space-y-3">
            <h2 className="type-section-page">Install the Aomi CLI</h2>
            <Command value="npm install -g @aomi-labs/cli@latest" />
            <p className="type-row text-aomi-muted">
              New to Aomi?{" "}
              <button
                type="button"
                className={aomiButton({ className: "h-auto whitespace-normal py-1" })}
                onClick={() => setMode("Starter")}
              >
                Start from the Savings Vault example
              </button>
            </p>
          </section>
          <fieldset className="flex flex-wrap gap-x-5 gap-y-3">
            <legend className="type-section-page mb-3">Choose a task</legend>
            {(Object.keys(paths) as Path[]).map((item) => (
              <label
                className="type-row flex cursor-pointer items-center gap-2"
                key={item}
              >
                <input
                  type="radio"
                  name="workflow"
                  checked={item === path}
                  onChange={() => choose(item)}
                />
                {
                  {
                    Start: "Start a project",
                    Package: "Add package",
                    Agent: "Add agent",
                    Migrate: "Migrate",
                    Publish: "Publish",
                  }[item]
                }
              </label>
            ))}
          </fieldset>
          <div className="max-w-3xl space-y-5" key={path}>
            <p>{paths[path]}</p>
            {named && (
              <label className="flex flex-col gap-2">
                {path === "Agent" ? "Agent" : "Package"} name
                <input
                  className={cn(INPUT, "w-full max-w-md flex-none")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="market-data"
                />
                {!valid && name && (
                  <span role="alert">
                    Start with a lowercase letter. Use lowercase letters,
                    numbers and single hyphens between words.
                  </span>
                )}
              </label>
            )}
            {!setup && (
              <p role="status">
                {publisher.isPending
                  ? "Loading publisher…"
                  : "Sign in or refresh to load your publisher."}
              </p>
            )}
            {valid && setup && (
              <>
                <Command key={setup} value={setup} />
                <h2 className="type-row">
                  Review aomi.yaml and check your changes
                </h2>
                <Command value="aomi build doctor && aomi build test" />
                <h2 className="type-row">
                  Upload {kind ? "this " + kind : "all packages and agents"} for
                  review
                </h2>
                {keyNote}
                {kind !== "package" && (
                  <p>
                    {kind === "agent"
                      ? "This command uploads only the agent. Publish and promote its packages first."
                      : "Promote package releases before agents that depend on them."}{" "}
                    <a
                      href="/packages"
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Check packages (new tab)
                    </a>
                  </p>
                )}
                {publish && <Command key={publish} value={publish} />}
                <Link href="/releases" className="underline">
                  Review and promote in Releases
                </Link>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
