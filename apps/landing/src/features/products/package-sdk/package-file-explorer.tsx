import { useState } from "react";
import { ChevronDown, FileCode2, Folder, FolderOpen } from "lucide-react";
import styles from "./package-sdk-marketing.module.css";

type ProjectFile = {
  path: string;
  label: string;
  language: "rust" | "toml" | "yaml" | "json";
  purpose: string;
  source: readonly string[];
};

const projectFiles: readonly ProjectFile[] = [
  {
    path: "src/lib.rs",
    label: "lib.rs",
    language: "rust",
    purpose: "Register the package's tools in the WebAssembly component.",
    source: [
      "mod tools;",
      "mod types;",
      "use tools::{QuoteOrder, ReadMarket};",
      "",
      "aomi_sdk::package!(ReadMarket, QuoteOrder);",
    ],
  },
  {
    path: "src/tools.rs",
    label: "tools.rs",
    language: "rust",
    purpose: "Expose intent-shaped tools instead of every upstream endpoint.",
    source: [
      "use aomi_sdk::{http, output_schema, Ctx, Outcome, Result, Tool};",
      "use crate::types::{Book, OrderArgs, OrderQuote};",
      "",
      "pub struct QuoteOrder;",
      "",
      "impl Tool for QuoteOrder {",
      '    const NAME: &\'static str = "quote_order";',
      '    const DESCRIPTION: &\'static str = "Quote a bounded order.";',
      "    type Args = OrderArgs;",
      "",
      "    fn output_schema() -> serde_json::Value {",
      "        output_schema::<OrderQuote>()",
      "    }",
      "",
      "    async fn run(args: OrderArgs, _ctx: &Ctx) -> Result<Outcome> {",
      '        let book: Book = http::get("https://clob.polymarket.com/book")',
      '            .query(&[("token_id", &args.token_id)])',
      "            .send()",
      "            .await?",
      "            .json()?;",
      "        let quote = book.quote_bounded(args.limit, args.max_loss);",
      "        Ok(Outcome::data(quote))",
      "    }",
      "}",
    ],
  },
  {
    path: "src/types.rs",
    label: "types.rs",
    language: "rust",
    purpose: "Typed arguments and replies become the tool's JSON schemas.",
    source: [
      "#[derive(Deserialize, schemars::JsonSchema)]",
      "pub struct OrderArgs {",
      "    /// Outcome token to buy.",
      "    pub token_id: String,",
      "    /// Highest price per share.",
      "    pub limit: Decimal,",
      "    /// Most the person may lose, in USD.",
      "    pub max_loss: Decimal,",
      "}",
      "",
      "#[derive(Serialize, schemars::JsonSchema)]",
      "pub struct OrderQuote {",
      "    pub shares: Decimal,",
      "    pub average_price: Decimal,",
      "}",
    ],
  },
  {
    path: "fixtures/quote-order.json",
    label: "quote-order.json",
    language: "json",
    purpose:
      "A recorded case: aomi build test replays it against the built component.",
    source: [
      "{",
      '  "tool": "quote_order",',
      '  "args": { "token_id": "7132", "limit": "0.42", "max_loss": "50" },',
      '  "exchanges": [{',
      '    "request": { "method": "GET", "host": "clob.polymarket.com",',
      '                 "path": "/book", "query": { "token_id": "7132" } },',
      '    "reply": { "status": 200, "body": { "asks": [["0.41", "200"]] } }',
      "  }],",
      '  "expect": { "data": { "shares": "121.95", "average_price": "0.41" } }',
      "}",
    ],
  },
  {
    path: "aomi.yaml",
    label: "aomi.yaml",
    language: "yaml",
    purpose: "Declare the package and the hosts it can call.",
    source: [
      "package:",
      "  name: polymarket-trader",
      "  display_name: Polymarket Trader",
      "  description: Read Polymarket markets and quote bounded orders.",
      "  version: 0.1.0",
      "  engine: ^2.0",
      "permissions:",
      "  http: [gamma-api.polymarket.com, clob.polymarket.com]",
    ],
  },
  {
    path: "Cargo.toml",
    label: "Cargo.toml",
    language: "toml",
    purpose:
      "Build for wasm32-wasip2 against aomi-sdk 8, pinned by git revision.",
    source: [
      "[package]",
      'name = "polymarket-trader"',
      'version = "0.1.0"',
      'edition = "2024"',
      "",
      "[lib]",
      'crate-type = ["cdylib"]',
      "",
      "[dependencies]",
      'serde = { version = "1", features = ["derive"] }',
      'serde_json = "1"',
      'schemars = "1"',
      "",
      "[dependencies.aomi-sdk]",
      'git = "https://github.com/aomi-labs/aomi-sdk"',
      'rev = "64bf0e21c84e4340b9f9bd48b676dae95552e85a"',
    ],
  },
] as const;

function SourceLine({ line, index }: { line: string; index: number }) {
  const trimmed = line.trim();
  const className = trimmed.startsWith("//")
    ? styles.fileCodeComment
    : trimmed.startsWith("#") || trimmed.startsWith("aomi_sdk::package!")
      ? styles.fileCodeAccent
      : undefined;

  return (
    <span className={className}>
      <i>{index + 1}</i>
      <code>{line || " "}</code>
    </span>
  );
}

export function PackageFileExplorer() {
  const [selectedPath, setSelectedPath] = useState("src/lib.rs");
  const selected =
    projectFiles.find((file) => file.path === selectedPath) ?? projectFiles[0];
  const folders = ["src", "fixtures"] as const;
  const rootFiles = projectFiles.filter((file) => !file.path.includes("/"));

  return (
    <div className={styles.fileExplorer}>
      <aside className={styles.fileTree} aria-label="polymarket-trader files">
        <header>
          <span>FILES</span>
          <small>polymarket-trader</small>
        </header>

        <div className={styles.fileRoot}>
          <span>
            <ChevronDown aria-hidden />
            <FolderOpen aria-hidden />
            <strong>polymarket-trader</strong>
          </span>

          {folders.map((folder) => (
            <div key={folder} className={styles.fileFolder}>
              <span>
                <ChevronDown aria-hidden />
                <Folder aria-hidden />
                <strong>{folder}</strong>
              </span>
              <div>
                {projectFiles
                  .filter((file) => file.path.startsWith(`${folder}/`))
                  .map((file) => (
                    <button
                      key={file.path}
                      type="button"
                      className={
                        selected.path === file.path
                          ? styles.fileSelected
                          : undefined
                      }
                      onClick={() => setSelectedPath(file.path)}
                      aria-pressed={selected.path === file.path}
                    >
                      <FileCode2 aria-hidden />
                      {file.label}
                    </button>
                  ))}
              </div>
            </div>
          ))}

          <div className={styles.fileRootFiles}>
            {rootFiles.map((file) => (
              <button
                key={file.path}
                type="button"
                className={
                  selected.path === file.path ? styles.fileSelected : undefined
                }
                onClick={() => setSelectedPath(file.path)}
                aria-pressed={selected.path === file.path}
              >
                <FileCode2 aria-hidden />
                {file.label}
              </button>
            ))}
          </div>
        </div>
      </aside>

      <section className={styles.filePreview} aria-live="polite">
        <header>
          <nav aria-label="Selected file path">
            <span>polymarket-trader</span>
            {selected.path.split("/").map((part) => (
              <span key={part}>{part}</span>
            ))}
          </nav>
          <small>{selected.language}</small>
        </header>
        <p>{selected.purpose}</p>
        <pre>
          {selected.source.map((line, index) => (
            <SourceLine
              key={`${selected.path}-${index}`}
              line={line}
              index={index}
            />
          ))}
        </pre>
      </section>
    </div>
  );
}
