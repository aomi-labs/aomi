import {
  buildApplication,
  buildCommand,
  buildRouteMap,
  proposeCompletions,
  text_en,
  UnexpectedPositionalError,
  run,
  type CommandContext,
  type RouteMap,
} from "@stricli/core";
import packageJson from "../package.json";
import * as account from "./commands/account";
import * as build from "./commands/build";
import * as packages from "./commands/packages";
import { chat } from "./commands/chat";
import * as pipeline from "./commands/pipeline";
import * as release from "./commands/release";
import { portfolio } from "./commands/portfolio";
import * as rules from "./commands/rules";
import * as settings from "./commands/settings";
import * as threads from "./commands/threads";
import * as tx from "./commands/tx";
import * as wallets from "./commands/wallets";
import * as workflows from "./commands/workflows";
import {
  exitCodeOf,
  messageOf,
  libraryChain,
  parseChain,
  parseCluster,
  parseUsdc,
} from "./context";

type Run = (flags: never, ...args: never[]) => Promise<void>;
type Flag = Record<string, unknown> & { brief: string };

// Flags, each scoped to the commands that use it. Hidden ones show in --help-all.
const text = (brief: string, more: object = {}): Flag => ({
  kind: "parsed",
  parse: String,
  brief,
  optional: true,
  placeholder: "value",
  ...more,
});
const yes = (brief: string, more: object = {}): Flag => ({
  kind: "boolean",
  brief,
  optional: true,
  ...more,
});
const int = (brief: string): Flag =>
  text(brief, { parse: Number, placeholder: "n" });

const json = { json: yes("Print JSON lines") };
/** Turning on an unverified package without the question. */
const accepts = yes("Accept what an unverified package may do without asking");
const cluster = text("Solana cluster: mainnet, devnet or testnet", {
  parse: parseCluster,
  placeholder: "name",
});
/** How a command reaches Aomi, and who it is. */
const conn = {
  privateKey: text(
    "Sign in with this EVM key (SIWE) and sign with it; env AOMI_PRIVATE_KEY",
    { placeholder: "hex" },
  ),
  solanaPrivateKey: text(
    "Sign in with this Solana key (SIWS) and sign with it; env AOMI_SOLANA_PRIVATE_KEY",
    { placeholder: "key" },
  ),
  cluster,
  maxPay: text("Most USDC one x402 payment may take (default 1)", {
    parse: parseUsdc,
    placeholder: "usdc",
  }),
  backendUrl: text("Aomi URL; env AOMI_BACKEND_URL", {
    hidden: true,
    placeholder: "url",
  }),
  apiKey: text("Agent key for a private agent; env AOMI_API_KEY", {
    hidden: true,
    placeholder: "key",
  }),
};
/** What signs locally. */
const signing = {
  ...conn,
  rpcUrl: text("RPC URL that sends what you sign here; kept for its chain", {
    placeholder: "url",
  }),
  chain: text("Chain word (base, solana) or decimal EVM id (8453)", {
    parse: parseChain,
    placeholder: "chain",
  }),
};
/** Decides without asking, for the version a script reviewed. */
const deciding = {
  yes: yes("Skip the question; needs --version"),
  version: int("Only at this version, as tx review --json shows it"),
};
/** Whose operations a pipeline command uses. */
const scoped = {
  agent: text("Agent (default: the main agent)", {
    placeholder: "publisher/name",
  }),
  package: text("Only this package's operations", {
    placeholder: "publisher/name",
  }),
};
/** How `aomi build` builds packages before packing them. */
const building = {
  build: yes("Build each package with cargo (--no-build skips)", {
    default: true,
    optional: undefined,
  }),
  wasm: text("Use this component for a package", {
    placeholder: "name=path",
    variadic: true,
  }),
};
const rootFlag = text("Folder with the root aomi.yaml (default .)", {
  placeholder: "dir",
});
const packageFlag = text(
  "Package name (default: the package of the current folder)",
  { placeholder: "name" },
);
/** Who publishes: a builder key, and where Build is. */
const builder = {
  ...json,
  keyFile: text("Read the builder key from this file; env AOMI_BUILDER_KEY", {
    placeholder: "path",
  }),
  buildUrl: text("Build URL (default https://aomi.build); env AOMI_BUILD_URL", {
    hidden: true,
    placeholder: "url",
  }),
};
const many = (brief: string, placeholder: string) =>
  text(brief, { placeholder, variadic: true });

const rulesFlags = {
  ...json,
  ...conn,
  wallet: text("Agent wallet, by id or name (default: the only one)", {
    placeholder: "id",
  }),
};
const ruleAction = text(
  "What it counts: spend (default), take-out or borrow in an app",
  { placeholder: "action" },
);

const arg = (brief: string, placeholder: string, optional = false) => ({
  brief,
  placeholder,
  parse: String as (input: string) => unknown,
  optional,
});

const packageArg = arg("Package, publisher/name", "package");
/** Whose Library a command reads and changes. */
const inThread = {
  thread: text("The thread whose agent it is for", { placeholder: "id" }),
};

/** Which run of a workflow starts, and with what. */
const starting = {
  run: text("Which of its runs (default: main)", { placeholder: "name" }),
  input: many("One of the run's inputs (repeatable)", "key=value"),
};
const following = {
  follow: yes("Follow it until it ends or needs you (--no-follow skips)", {
    default: true,
    optional: undefined,
  }),
};

/** One command. Errors print as one line and set the exit code. */
function command(
  brief: string,
  flags: Record<string, Flag>,
  args: ReturnType<typeof arg>[] | { rest: ReturnType<typeof arg> },
  action: Run,
  more: { aliases?: Record<string, string>; fullDescription?: string } = {},
) {
  return buildCommand({
    docs: { brief, fullDescription: more.fullDescription },
    parameters: {
      flags,
      aliases: more.aliases,
      positional:
        "rest" in args
          ? { kind: "array", parameter: args.rest }
          : { kind: "tuple", parameters: args },
    },
    async func(this: CommandContext, parsed: object, ...rest: unknown[]) {
      try {
        await (action as (...input: unknown[]) => Promise<void>)(
          parsed,
          ...rest,
        );
      } catch (error) {
        process.stderr.write(`error: ${messageOf(error)}\n`);
        process.exitCode = exitCodeOf(error);
      }
    },
  } as never);
}

const routes = <R extends string>(
  brief: string,
  map: Record<R, ReturnType<typeof command> | RouteMap<CommandContext>>,
  more: {
    default?: NoInfer<R>;
    hidden?: NoInfer<R>[];
  } = {},
) =>
  buildRouteMap({
    routes: map,
    defaultCommand: more.default,
    docs: {
      brief,
      hideRoute: Object.fromEntries(
        (more.hidden ?? []).map((name) => [name, true]),
      ),
    },
  } as never) as RouteMap<CommandContext>;

const BRIEFS = {
  chat: "Ask once or continue a thread",
  threads: "List, show, open, rename, archive",
  login: "Sign in with one device code",
  logout: "Sign out on this machine",
  whoami: "Who you're signed in as",
  account: "Profile, connections, credits",
  wallets: "Agent wallets, local signer",
  portfolio: "What your wallets hold",
  workflows: "Saved workflows, runs and schedules",
  rules: "What the agent may do without asking",
  tx: "Review, sign, export",
  library: "Find packages, turn them on or off, add your secrets",
  pipeline: "Call operations directly",
  build: "Make, check and publish packages and agents",
  model: "Pick the model",
  chain: "Pick the chain",
  "model-keys": "Your own model provider keys",
  secrets: "Session secrets your tools can use",
  config: "Where the CLI points",
  completion: "Shell completion script",
};

const chatCommand = command(
  BRIEFS.chat,
  {
    prompt: text("Ask once, print the answer", { placeholder: "message" }),
    thread: text("Continue this thread", { placeholder: "id" }),
    new: yes("Start a new thread"),
    agent: text("Route to this agent (Direct)", {
      placeholder: "publisher/name",
    }),
    model: text("Model for this turn", { placeholder: "name" }),
    ...json,
    ...signing,
  },
  [arg("What to ask", "message", true)],
  chat,
  { aliases: { p: "prompt" } },
);

const login = command(
  BRIEFS.login,
  { backendUrl: conn.backendUrl },
  [],
  account.login,
);
const logout = command(
  BRIEFS.logout,
  { backendUrl: conn.backendUrl },
  [],
  account.logout,
);
const whoami = command(BRIEFS.whoami, { ...json, ...conn }, [], account.whoami);

const ref = [arg("Commit ref", "ref")];
const signerShow = command("The local signer", json, [], wallets.signer);
const signerSet = command(
  "Keep a key to sign with",
  {
    ...json,
    solana: text("Solana key (base58 or JSON bytes)", { placeholder: "key" }),
    cluster,
  },
  [arg("EVM private key", "hex", true)],
  wallets.setSigner,
);

const sessionSecrets = routes(
  BRIEFS.secrets,
  {
    list: command("Secret names", { ...json, ...conn }, [], settings.secrets),
    add: command(
      "Add session secrets (one value per line on stdin or a hidden prompt)",
      conn,
      { rest: arg("Secret name", "NAME") },
      settings.addSecrets,
    ),
    clear: command("Remove every secret", conn, [], settings.clearSecrets),
  },
  { default: "list" },
);

const commands = {
  chat: chatCommand,
  threads: routes(
    BRIEFS.threads,
    {
      list: command(
        "Your threads, newest first",
        { ...json, ...conn, limit: int("How many") },
        [],
        threads.list,
      ),
      open: command(
        "Continue a thread",
        {},
        [arg("Thread id", "id")],
        threads.open,
      ),
      show: command(
        "What you and the agent said (default: the current thread)",
        { ...json, ...conn },
        [arg("Thread id", "id", true)],
        threads.show,
      ),
      new: command("Start a new thread", {}, [], threads.start),
      rename: command(
        "Rename a thread",
        { ...json, ...conn },
        [arg("Thread id", "id"), arg("New title", "title")],
        threads.rename,
      ),
      archive: command(
        "Archive a thread",
        { ...json, ...conn },
        [arg("Thread id", "id")],
        threads.archive,
      ),
    },
    { default: "list" },
  ),
  login,
  logout,
  whoami,
  account: routes(
    BRIEFS.account,
    {
      show: command(
        "Profile, logins, wallets and credits",
        { ...json, ...conn },
        [],
        account.show,
      ),
      connections: command(
        "Ways to sign in",
        { ...json, ...conn },
        [],
        account.connections,
      ),
      unlink: command(
        "Remove a way to sign in",
        { ...conn, yes: yes("Confirm") },
        [arg("Login id", "id")],
        account.unlink,
      ),
      credits: command(
        "Balance and recent activity",
        { ...json, ...conn, limit: int("Activity rows") },
        [],
        account.showCredits,
      ),
      fund: command(
        "Buy credits from --private-key's wallet",
        {
          ...json,
          ...conn,
          network: text("Treasury network, e.g. eip155:8453", {
            optional: false,
            placeholder: "caip2",
          }),
          idempotencyKey: text("Reuse it when retrying", {
            optional: false,
            placeholder: "key",
          }),
        },
        [{ ...arg("Whole credits, 100-100000", "credits"), parse: Number }],
        account.fund,
      ),
      statement: command(
        "Priced usage",
        {
          ...json,
          ...conn,
          limit: int("Page size"),
          cursor: text("Page cursor", { placeholder: "cursor" }),
        },
        [],
        account.statement,
      ),
    },
    {
      default: "show",
    },
  ),
  wallets: routes(
    BRIEFS.wallets,
    {
      list: command(
        "The account's wallets, agent wallets first",
        { ...json, ...conn },
        [],
        wallets.list,
      ),
      balance: command(
        "An agent wallet's balances",
        { ...json, ...conn },
        [arg("Wallet id", "id")],
        wallets.balance,
      ),
      use: command(
        "Trade with this wallet in the current thread",
        { ...json, ...conn },
        [arg("Wallet id", "id")],
        wallets.use,
      ),
      create: command(
        "Create an agent wallet",
        {
          ...json,
          ...conn,
          family: {
            kind: "enum",
            values: ["evm", "svm"],
            brief: "Only an EVM or a Solana key (default: both)",
            optional: true,
          },
        },
        [arg("Name", "name")],
        wallets.create,
      ),
      rename: command(
        "Rename an agent wallet",
        { ...json, ...conn },
        [arg("Wallet id", "id"), arg("New name", "name")],
        wallets.rename,
      ),
      archive: command(
        "Archive an agent wallet; its funds stay in it",
        { ...json, ...conn, yes: yes("Skip the confirmation") },
        [arg("Wallet id", "id")],
        wallets.archive,
      ),
      signer: routes(
        "This machine's signing keys",
        {
          show: signerShow,
          set: signerSet,
          clear: command("Forget the local keys", {}, [], wallets.clearSigner),
        },
        { default: "show" },
      ),
    },
    { default: "list" },
  ),
  portfolio: command(
    BRIEFS.portfolio,
    {
      ...json,
      ...conn,
      refresh: yes("Read the chains now instead of what is stored"),
      wallet: many("Only this wallet id or address (repeatable)", "id"),
    },
    [],
    portfolio,
  ),
  workflows: routes(
    BRIEFS.workflows,
    {
      list: command(
        "Saved workflows, then recent runs",
        { ...json, ...conn },
        [],
        workflows.list,
      ),
      show: command(
        "A workflow's description, runs with their inputs, and files",
        { ...json, ...conn },
        [arg("Workflow id", "id")],
        workflows.show,
      ),
      pull: command(
        "Write a workflow's files and workflow.json to a folder",
        { ...json, ...conn, yes: yes("Replace changed files without asking") },
        [
          arg("Workflow id", "id"),
          arg("Folder (default: the workflow's name)", "dir", true),
        ],
        workflows.pull,
      ),
      save: command(
        "Save a folder as a new workflow or its next version",
        { ...json, ...conn },
        [arg("Folder with workflow.json (default .)", "dir", true)],
        workflows.save,
      ),
      run: command(
        "Start a workflow and follow it",
        {
          ...json,
          ...conn,
          ...starting,
          ...following,
          test: yes("Simulate only; nothing is left to sign"),
        },
        [arg("Workflow id", "id")],
        workflows.run,
      ),
      runs: command(
        "Recent runs, or follow one",
        { ...json, ...conn, ...following, limit: int("How many") },
        [arg("Run id", "id", true)],
        workflows.runs,
      ),
      prepare: command(
        "Prepare a run that waits for you, and follow it",
        { ...json, ...conn, ...following },
        [arg("Run id, as runs shows it", "thread-id")],
        workflows.prepare,
      ),
      schedule: command(
        "Run a workflow at a time or when something happens",
        {
          ...json,
          ...conn,
          ...starting,
          at: text('08:00, "2026-12-30 08:00" or an ISO time', {
            placeholder: "time",
          }),
          every: text("Repeat --at every 30m, 6h, 1d or 1w", {
            parse: workflows.parseEvery,
            placeholder: "duration",
          }),
          tz: text("Time zone of --at (default: this machine's)", {
            placeholder: "zone",
          }),
          when: text("TypeScript condition to wait for", {
            placeholder: "file.ts",
          }),
          summary: text("What --when waits for, in one sentence", {
            placeholder: "text",
          }),
          recurring: yes("Run every time --when becomes true, not once"),
        },
        [arg("Workflow id", "id")],
        workflows.schedule,
      ),
      schedules: command(
        "Your schedules",
        { ...json, ...conn },
        [],
        workflows.schedules,
      ),
      pause: command(
        "Pause a schedule",
        { ...json, ...conn },
        [arg("Schedule id", "schedule-id")],
        workflows.change("pause"),
      ),
      resume: command(
        "Resume a schedule",
        { ...json, ...conn },
        [arg("Schedule id", "schedule-id")],
        workflows.change("resume"),
      ),
      unschedule: command(
        "Cancel a schedule",
        { ...json, ...conn },
        [arg("Schedule id", "schedule-id")],
        workflows.change("remove"),
      ),
      remove: command(
        "Remove a workflow and its schedules",
        { ...json, ...conn, yes: yes("Skip the confirmation") },
        [arg("Workflow id", "id")],
        workflows.remove,
      ),
    },
    { default: "list" },
  ),
  rules: routes(
    BRIEFS.rules,
    {
      list: command("Each agent wallet's rules", rulesFlags, [], rules.list),
      set: command(
        "Set a limit, or whether a place asks you every time",
        {
          ...rulesFlags,
          action: ruleAction,
          market: text("Only in this market of the app", {
            placeholder: "id",
          }),
          on: many("Only on this chain (repeatable; default: all)", "chain"),
          name: text("Name an address", { placeholder: "name" }),
          ask: yes("Ask me every time (--no-ask: run without asking)"),
        },
        [
          arg("everywhere, other-apps, an app or an address", "place"),
          arg("At most this much", "amount", true),
          arg("Of this token", "token", true),
          arg("Every transaction, day, week or in total", "per", true),
        ],
        rules.set,
        {
          fullDescription:
            "aomi rules set everywhere 200 USDC week\naomi rules set aave 100 USDC week\naomi rules set aave --ask",
        },
      ),
      raise: command(
        "Change one limit's amount, as a trade over it names it",
        rulesFlags,
        [arg("Limit id", "limit-id"), arg("New amount", "amount")],
        rules.raise,
      ),
      remove: command(
        "Remove an app or address, or only its limits on a token",
        { ...rulesFlags, action: ruleAction },
        [
          arg("everywhere, an app or an address", "place"),
          arg("Only the limits on this token", "token", true),
        ],
        rules.remove,
      ),
      protection: command(
        "Which chains check the rules, and where you sign for them",
        rulesFlags,
        [],
        rules.protection,
      ),
      changes: command(
        "What changed, and who changed it",
        rulesFlags,
        [],
        rules.changes,
      ),
      approve: command(
        "Save a rule change waiting for you",
        rulesFlags,
        [arg("Change id", "change-id")],
        rules.approve,
      ),
      decline: command(
        "Reject a rule change",
        rulesFlags,
        [arg("Change id", "change-id")],
        rules.decline,
      ),
    },
    { default: "list" },
  ),
  tx: routes(
    BRIEFS.tx,
    {
      list: command(
        "What the thread left to sign",
        {
          ...json,
          ...conn,
          thread: text("Thread id", { placeholder: "id" }),
        },
        [],
        tx.list,
      ),
      review: command(
        "One commit: state, chain, signer, review",
        { ...json, ...conn },
        ref,
        tx.review,
      ),
      approve: command(
        "Sign a commit waiting for you with its agent wallet",
        {
          ...json,
          ...conn,
          ...deciding,
          wait: yes("Follow it until it settles (--no-wait skips)", {
            default: true,
            optional: undefined,
          }),
        },
        ref,
        tx.approve,
      ),
      reject: command(
        "Show a commit, then reject it",
        { ...json, ...conn, ...deciding },
        ref,
        tx.reject,
      ),
      sign: command(
        "Show a commit, then sign it with the local signer",
        { ...json, ...signing, ...deciding },
        ref,
        tx.sign,
      ),
      export: command(
        "The exact reviewed commit, for an external signer",
        conn,
        ref,
        tx.exportCommit,
      ),
    },
    { default: "list" },
  ),
  library: routes(
    BRIEFS.library,
    {
      list: command(
        "Packages and whether each is on",
        {
          ...json,
          ...conn,
          ...inThread,
          agent: scoped.agent,
          search: text("Names and descriptions containing this", {
            placeholder: "text",
          }),
          chain: text("Works on this chain, e.g. base or 8453", {
            parse: libraryChain,
            placeholder: "chain",
          }),
          tag: text("Has this tag, e.g. lending", { placeholder: "tag" }),
          on: yes("Only those that are on"),
        },
        [],
        packages.list,
      ),
      show: command(
        "What a package may do, what is checked, and what is in it",
        {
          ...json,
          ...conn,
          ...inThread,
          agent: scoped.agent,
          instructions: yes("Print its instructions"),
        },
        [packageArg],
        packages.show,
      ),
      on: command(
        "Turn a package on",
        { ...json, ...conn, ...inThread, yes: accepts },
        [packageArg],
        packages.on,
      ),
      off: command(
        "Turn a package off",
        { ...json, ...conn, ...inThread },
        [packageArg],
        packages.off,
      ),
      reset: command(
        "Go back to the package's default",
        { ...json, ...conn, ...inThread },
        [packageArg],
        packages.reset,
      ),
      activate: command(
        "Activate a private package with a code and turn it on",
        { ...json, ...conn, yes: accepts },
        [],
        packages.activate,
      ),
      remove: command(
        "Remove a package you added with a code",
        { ...json, ...conn, yes: yes("Skip the confirmation") },
        [packageArg],
        packages.remove,
      ),
      connect: command(
        "Add your secret for a slot (value from stdin or a prompt)",
        { ...json, ...conn },
        [packageArg, arg("Slot", "slot")],
        packages.connectSlot,
      ),
      disconnect: command(
        "Remove your secret for a slot",
        conn,
        [packageArg, arg("Slot", "slot")],
        packages.disconnectSlot,
      ),
    },
    { default: "list" },
  ),
  pipeline: routes(
    BRIEFS.pipeline,
    {
      run: command(
        "Run TypeScript and print its result and simulated Builds as JSON",
        {
          backendUrl: conn.backendUrl,
          ...scoped,
          sender: text("Address for simulation", { placeholder: "address" }),
          idempotencyKey: text("Reuse when retrying", { placeholder: "key" }),
        },
        [arg("TypeScript body, @file or - for stdin", "code")],
        pipeline.run,
      ),
      ops: command(
        "Operations of an agent or one of its packages",
        {
          ...json,
          ...conn,
          ...scoped,
          filter: text("Names containing this", { placeholder: "text" }),
        },
        [],
        pipeline.operations,
      ),
      op: command(
        "Describe one operation",
        { ...conn, ...scoped },
        [arg("Operation", "name")],
        pipeline.operation,
      ),
      invoke: command(
        "Run a read operation",
        {
          ...conn,
          ...scoped,
          idempotencyKey: text("Reuse when retrying", { placeholder: "key" }),
        },
        [
          arg("Operation", "name"),
          arg("JSON arguments, a file, @file or -", "args", true),
        ],
        pipeline.invoke,
      ),
      stage: command(
        "Stage and simulate an operation",
        {
          ...json,
          ...signing,
          ...scoped,
          commit: yes("Also make the commit to sign"),
          chainFamily: text("evm or svm when it can't be told", {
            hidden: true,
            placeholder: "family",
          }),
        },
        [
          arg("Operation", "name"),
          arg("JSON arguments, a file, @file or -", "args", true),
        ],
        pipeline.stage,
      ),
    },
    { default: "ops" },
  ),
  build: routes(
    BRIEFS.build,
    {
      guide: command(
        "Print the guide an AI agent follows to build a package",
        {},
        [],
        build.guide,
      ),
      init: command(
        "Start a project and its first package",
        {
          ...json,
          publisher: text("Your publisher slug", {
            optional: false,
            placeholder: "slug",
          }),
          name: text("The first package (default: the folder's name)", {
            placeholder: "name",
          }),
        },
        [arg("Project folder (default .)", "dir", true)],
        build.init,
      ),
      manifest: command(
        "List package folders or show the project manifest as JSON",
        { ...json, root: rootFlag },
        [],
        build.manifest,
      ),
      new: routes("Add a package or an agent to the project", {
        package: command(
          "A text-only package under packages/",
          { ...json, root: rootFlag },
          [arg("Package name", "name")],
          build.create("package"),
        ),
        agent: command(
          "An agent with every package of the project",
          { ...json, root: rootFlag },
          [arg("Agent name", "name")],
          build.create("agent"),
        ),
      }),
      contracts: routes("A package's contracts", {
        add: command(
          "Add an ABI or IDL from Aomi's registry, or --file",
          {
            ...json,
            ...conn,
            chain: text("Chain word (base, solana) or decimal EVM id (8453)", {
              parse: parseChain,
              placeholder: "chain",
            }),
            file: text("ABI or IDL JSON file", { placeholder: "path" }),
            address: many("A deployment (repeatable)", "chain=address"),
            root: rootFlag,
            package: packageFlag,
          },
          [
            arg("Label, [a-z0-9-]", "label"),
            arg("Address or program id to look up", "address", true),
          ],
          build.addContract,
        ),
      }),
      tool: routes("A package's tools", {
        add: command(
          "Add a tool stub to src/lib.rs",
          { ...json, root: rootFlag, package: packageFlag },
          [arg("Tool name, [a-z][a-z0-9_]*", "name")],
          build.addTool,
        ),
      }),
      gen: command(
        "Write generated/ from the package's contracts",
        { ...json, root: rootFlag, package: packageFlag },
        [],
        build.gen,
      ),
      migrate: command(
        "Convert a 1.x package or project (aomi.toml) to aomi.yaml",
        {
          ...json,
          out: text("Write the converted copy here instead of in place", {
            placeholder: "dir",
          }),
        },
        [arg("Package or project folder (default .)", "dir", true)],
        build.migrate,
      ),
      check: command(
        "Check a package folder or bundle and show its version and provenance",
        {
          ...json,
          wasm: text("Built component for a package folder", {
            placeholder: "path",
          }),
        },
        [arg("Package folder or tar bundle (default .)", "path", true)],
        build.check,
      ),
      doctor: command(
        "Run publish's checks without building",
        {
          ...json,
          root: rootFlag,
          package: many("Only this package (repeatable)", "name"),
        },
        [],
        build.doctor,
      ),
      test: command(
        "Build each package and run its fixture cases in the sandbox",
        {
          ...json,
          ...building,
          root: rootFlag,
          package: many("Only this package (repeatable)", "name"),
          case: many("Only this fixture file stem (repeatable)", "stem"),
        },
        [],
        build.test,
      ),
      record: command(
        "Write a test case from one live tool call",
        {
          ...json,
          root: rootFlag,
          package: packageFlag,
          tool: text("The tool to call", {
            optional: false,
            placeholder: "name",
          }),
          args: text("The tool's arguments, as JSON (default {})", {
            placeholder: "json",
          }),
          rpc: many("Where to read a chain (repeatable)", "chain=url"),
          secret: many(
            "A secret's value, from an environment variable (repeatable)",
            "slot=variable",
          ),
          evmWallet: text("The EVM wallet the call sees", {
            placeholder: "address",
          }),
          svmWallet: text("The Solana wallet the call sees", {
            placeholder: "address",
          }),
        },
        [arg("Case name: the file is fixtures/<case>.json", "case")],
        build.record,
      ),
      pack: command(
        "Write each package's checked bundle",
        {
          ...json,
          ...building,
          root: rootFlag,
          package: many("Only this package (repeatable)", "name"),
          out: text("Folder for the bundles (default .)", {
            placeholder: "dir",
          }),
        },
        [],
        build.pack,
      ),
      publish: command(
        "Build and upload packages and agents",
        {
          ...builder,
          ...building,
          root: rootFlag,
          package: many("Only this package (repeatable)", "name"),
          agent: many("Only this agent (repeatable)", "name"),
          list: yes("List each published package in the Library"),
          promote: yes("Make each new release live"),
        },
        [],
        release.publish,
      ),
      list: command(
        "List a package in the public Library",
        builder,
        [arg("Package name", "package")],
        (flags, name) => release.setListing(flags, name, true),
      ),
      unlist: command(
        "Remove a package from the public Library",
        builder,
        [arg("Package name", "package")],
        (flags, name) => release.setListing(flags, name, false),
      ),
      archive: command(
        "Stop a package or agent; its name and releases stay yours",
        builder,
        [arg("package or agent", "kind"), arg("Name", "name")],
        (flags, kind, name) => release.setArchived(flags, kind, name, true),
      ),
      restore: command(
        "Bring back an archived package or agent",
        builder,
        [arg("package or agent", "kind"), arg("Name", "name")],
        (flags, kind, name) => release.setArchived(flags, kind, name, false),
      ),
      sites: command(
        "Show or replace the extra sites that may embed an agent",
        { ...builder, clear: yes("Remove every extra site") },
        { rest: arg("Agent name, then the sites' origins", "agent|site") },
        release.sites,
      ),
      promote: command(
        "Promote a package version or release, or an agent config",
        {
          ...builder,
          keepLive: yes("Promote the package version without moving live"),
        },
        [
          arg(
            "Package name, or explicit kind (package or agent)",
            "package-or-kind",
          ),
          arg(
            "Release number or version, or name after an explicit kind",
            "release-or-name",
          ),
          arg(
            "Release number or package version after an explicit kind",
            "release",
            true,
          ),
        ],
        release.promote,
      ),
      rollback: command(
        "Make an earlier release live",
        builder,
        [
          arg("package or agent", "kind"),
          arg("Name", "name"),
          arg("Release to go back to (see releases)", "number"),
        ],
        release.promote,
      ),
      releases: command(
        "A package's or agent's releases",
        builder,
        [arg("package or agent", "kind"), arg("Name", "name")],
        release.releases,
      ),
      secret: routes("Builder secrets for a package", {
        set: command(
          "Set a builder secret's value (from stdin or a prompt)",
          builder,
          [arg("Package name", "package"), arg("Slot name", "slot")],
          release.setSecret,
        ),
        clear: command(
          "Remove a builder secret's value",
          builder,
          [arg("Package name", "package"), arg("Slot name", "slot")],
          release.clearSecret,
        ),
        list: command(
          "A package's secret slots and whether each is set",
          builder,
          [arg("Package name", "package")],
          release.listSecrets,
        ),
      }),
      whoami: command(
        "Your publisher, what this key may do, your packages and agents",
        builder,
        [],
        release.whoami,
        {
          fullDescription:
            "Build identity; for your Chat sign-in use aomi whoami",
        },
      ),
      codes: routes("Activation codes for a private package", {
        create: command(
          "Make a code (shown once)",
          {
            ...builder,
            agent: text("Give the package to this agent too", {
              placeholder: "publisher/name",
            }),
          },
          [arg("Package", "package")],
          release.createCode,
        ),
        list: command(
          "Codes and who holds them",
          builder,
          [arg("Package", "package")],
          release.listCodes,
        ),
        revoke: command(
          "End a code for everyone who used it",
          builder,
          [arg("Package", "package"), arg("Code id", "id")],
          release.revokeCode,
        ),
      }),
    },
    { hidden: ["rollback"] },
  ),
  model: routes(
    BRIEFS.model,
    {
      current: command("The model in use", {}, [], settings.currentModel),
      list: command(
        "Models you can use",
        { ...json, ...conn },
        [],
        settings.models,
      ),
      set: command(
        "Use this model",
        {},
        [arg("Model", "name")],
        settings.setModel,
      ),
    },
    { default: "current" },
  ),
  chain: routes(
    BRIEFS.chain,
    {
      current: command("The chain in use", {}, [], settings.currentChain),
      list: command("Supported chains", json, [], settings.chains),
      set: command(
        "Use this default EVM chain",
        {},
        [{ ...arg("EVM chain word or id", "chain"), parse: parseChain }],
        settings.setChain,
      ),
    },
    { default: "current" },
  ),
  "model-keys": routes(
    BRIEFS["model-keys"],
    {
      list: command(
        "Providers with a saved key",
        { ...json, ...conn },
        [],
        settings.keys,
      ),
      set: command(
        "Save a model key (from stdin or a prompt)",
        conn,
        [arg("Provider, e.g. anthropic", "provider")],
        settings.setKey,
      ),
      remove: command(
        "Remove a model key",
        conn,
        [arg("Provider", "provider")],
        settings.removeKey,
      ),
    },
    { default: "list" },
  ),
  secrets: sessionSecrets,
  secret: sessionSecrets,
  config: routes(
    BRIEFS.config,
    {
      current: command(
        "Backend, thread, model, agent, chain",
        { ...json, backendUrl: conn.backendUrl },
        [],
        settings.config,
      ),
      "set-backend": command(
        "Point at another Aomi",
        {},
        [arg("URL", "url")],
        settings.setBackend,
      ),
    },
    { default: "current" },
  ),
  completion: command(
    BRIEFS.completion,
    {},
    [arg("bash or zsh", "shell", true)],
    completion,
  ),
};

const root = routes("the Aomi agent in your terminal", commands, {
  hidden: ["secret"],
});

export const app = buildApplication(root, {
  name: "aomi",
  localization: {
    text: {
      ...text_en,
      exceptionWhileParsingArguments(error, color) {
        // An extra positional argument can be a secret accidentally passed in argv.
        if (error instanceof UnexpectedPositionalError)
          return "Too many arguments, expected " + error.expectedCount;
        return text_en.exceptionWhileParsingArguments(error, color);
      },
    },
  },
  scanner: { caseStyle: "allow-kebab-for-camel" },
  documentation: { disableAnsiColor: !process.stdout.isTTY },
  determineExitCode: exitCodeOf,
});

const GROUPS: [string, (keyof typeof BRIEFS)[]][] = [
  ["CHAT", ["chat", "threads"]],
  ["ACCOUNT", ["login", "logout", "whoami", "account"]],
  ["WALLETS & TRADES", ["wallets", "portfolio", "rules", "tx"]],
  ["AGENTS", ["library", "workflows", "pipeline"]],
  ["BUILD", ["build"]],
];
const SETTINGS: (keyof typeof BRIEFS)[] = [
  "model",
  "chain",
  "model-keys",
  "secrets",
  "config",
  "completion",
];

/** `aomi --help`: the command tree grouped by purpose. */
export function rootHelp(color = Boolean(process.stdout.isTTY)): string {
  const [b, c, d] = color
    ? ["\u001b[1m", "\u001b[36m", "\u001b[2m"].map(
        (on) => (s: string) => `${on}${s}\u001b[0m`,
      )
    : [(s: string) => s, (s: string) => s, (s: string) => s];
  const lines = [
    `${b!(`aomi ${packageJson.version}`)}  the Aomi agent in your terminal`,
    "",
    b!("USAGE"),
    "  aomi                    Open the chat",
    '  aomi -p "<message>"     Ask once, print the answer',
    "  aomi <command> [flags]",
  ];
  for (const [group, names] of GROUPS) {
    lines.push("", b!(group));
    for (const name of names) {
      const row = `  ${c!(name.padEnd(10))} ${BRIEFS[name]}`;
      lines.push(row);
    }
  }
  lines.push(
    "",
    b!("SETTINGS"),
    `  ${SETTINGS.map((name) => `${c!(name)}`).join("  ")}`,
    "",
    d!("aomi <command> --help for flags"),
  );
  return `${lines.join("\n")}\n`;
}

const SCRIPT = `# aomi completion: eval "$(aomi completion)"
_aomi() { COMPREPLY=($(aomi __complete "\${COMP_WORDS[@]:1:COMP_CWORD}")); }
complete -o default -F _aomi aomi
`;

async function completion(_flags: object, shell = "bash"): Promise<void> {
  process.stdout.write(
    shell === "zsh"
      ? `autoload -Uz bashcompinit && bashcompinit\n${SCRIPT}`
      : SCRIPT,
  );
}

/** `aomi __complete <words…>`, for the script above. Not parsed: words may look like flags. */
async function complete(words: string[]): Promise<void> {
  // A half-typed flag is not an error while completing.
  const proposals = await proposeCompletions(app, words.length ? words : [""], {
    process,
  }).catch(() => []);
  for (const proposal of proposals)
    process.stdout.write(`${proposal.completion}\n`);
}

/** Root flags that mean "chat": `aomi`, `aomi -p …`, `aomi --thread …`. */
function routed(argv: string[]): string[] {
  const first = argv[0];
  if (first === undefined) return ["chat"];
  if (
    first.startsWith("-") &&
    !["-h", "--help", "--help-all", "--helpAll", "-H"].includes(first)
  )
    return ["chat", ...argv];
  return argv;
}

/** Usage errors from the parser are 2; everything else keeps its code. */
export async function main(argv: string[]): Promise<number> {
  process.exitCode = undefined;
  if (argv[0] === "__complete") {
    await complete(argv.slice(1));
    return 0;
  }
  if (argv.length === 1 && ["-h", "--help"].includes(argv[0]!)) {
    process.stdout.write(rootHelp());
    return 0;
  }
  if (argv.length === 1 && ["-v", "--version"].includes(argv[0]!)) {
    process.stdout.write(`${packageJson.version}\n`);
    return 0;
  }
  await run(app, routed(argv), { process });
  const code = Number(process.exitCode ?? 0);
  return code < 0 ? 2 : code;
}
