import { ArrowRight, ArrowUpRight } from "lucide-react";
import { type LandingMetadata as Metadata } from "@/lib/metadata";
import { PackageFileExplorer } from "./package-file-explorer";
import { OperateWorkbench } from "./operate-workbench";
import { PolymarketPackageDemo } from "./polymarket-package-demo";
import styles from "./package-sdk-marketing.module.css";

export const metadata: Metadata = {
  title: "Package SDK | Aomi",
  description:
    "An Aomi package is a set of typed tools compiled to a sandboxed WebAssembly component with aomi-sdk. Test it against fixtures, publish it with aomi build, and operate it on aomi.build.",
  robots: { index: false, follow: false },
};

export default function PackageSdkPage() {
  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.shell}>
          <div className={styles.heroGrid}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>AOMI PACKAGE SDK</p>
              <h1>Bring your API. Ship an agent that can transact.</h1>
              <p className={styles.heroLede}>
                Package your proprietary product context and API operations as
                typed tools. Aomi hosts the agent, manages its releases, and
                connects every selected tool call to the transaction pipeline
                shared across Aomi surfaces.
              </p>
            </div>
            <div className={styles.heroAside}>
              <p>
                Developers build the <strong>polymarket-trader</strong> package,
                which reads their market API and hands the selected order to
                Aomi for construction, simulation, policy checks, and
                signer-controlled submission.
              </p>
              <div className={styles.heroActions}>
                <a
                  className={styles.btnPrimary}
                  href="https://aomi.dev/docs/build/quickstart"
                  target="_blank"
                  rel="noreferrer"
                >
                  Build your first package <ArrowUpRight aria-hidden />
                </a>
                <a
                  className={styles.btnSecondary}
                  href="https://aomi.dev/docs/build/packages/rust"
                  target="_blank"
                  rel="noreferrer"
                >
                  Rust package guide <ArrowRight aria-hidden />
                </a>
              </div>
            </div>
          </div>
          <PolymarketPackageDemo />
        </div>
      </section>

      <section className={`${styles.section} ${styles.capabilitySection}`}>
        <div className={styles.shell}>
          <header className={styles.sectionHead}>
            <p className={styles.eyebrow}>
              ONE RUNTIME · TWO CAPABILITY LAYERS
            </p>
            <h2>
              Your API supplies the product. Aomi supplies the transaction path.
            </h2>
            <p>
              Each package is a Rust crate compiled to a WebAssembly component:
              typed tools, the hosts it may call, and the secret slots Aomi
              fills. Aomi runs each call in a fresh sandbox and stages any
              transaction a tool returns through the shared transaction
              pipeline.
            </p>
          </header>

          <PackageFileExplorer />
        </div>
      </section>

      <section className={styles.operate}>
        <div className={styles.shell}>
          <header className={styles.sectionHead}>
            <p className={styles.eyebrow}>OPERATE · AOMI.BUILD</p>
            <h2>
              Institution-grade monitoring for transactions, tool calls, and
              fees.
            </h2>
            <p>
              Aomi Build keeps every numbered release with its review status,
              secrets, activation codes, tool health, transaction outcomes, and
              operating cost.
            </p>
          </header>

          <OperateWorkbench />

          <div className={styles.operateActions}>
            <a
              className={styles.btnPrimary}
              href="https://aomi.build/"
              target="_blank"
              rel="noreferrer"
            >
              Open Aomi Build <ArrowUpRight aria-hidden />
            </a>
            <a
              className={styles.btnSecondary}
              href="https://aomi.dev/docs/build/developer-platform"
              target="_blank"
              rel="noreferrer"
            >
              Read the docs <ArrowRight aria-hidden />
            </a>
            <p className={styles.operateNote}>
              deterministic fixtures · no live account is contacted
            </p>
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={styles.shell}>
          <header className={styles.sectionHead}>
            <p className={styles.eyebrow}>BUILD → TEST → PUBLISH → OPERATE</p>
            <h2>Integration tooling and release pipeline.</h2>
            <p>
              One CLI carries a package from scaffold through fixture tests to
              an immutable release on Aomi Build. You compile on your machine or
              in your own CI; Aomi never needs your source.
            </p>
          </header>

          <div
            className={styles.toolchainPipeline}
            aria-label="Aomi Agent delivery pipeline"
          >
            <a
              className={styles.pipelineStage}
              href="https://aomi.dev/docs/build/reference/cli"
              target="_blank"
              rel="noreferrer"
            >
              <div className={styles.pipelineStageMeta}>
                <span>01</span>
                <code>aomi build</code>
              </div>
              <h3>Build</h3>
              <p>
                Scaffold a package, add contracts and tools, and compile it to a
                sandboxed <code>wasm32-wasip2</code> component.
              </p>
              <strong>aomi build init · tool add</strong>
            </a>

            <span className={styles.pipelineConnector} aria-hidden>
              <i />
              <ArrowRight />
            </span>

            <a
              className={styles.pipelineStage}
              href="https://aomi.dev/docs/build/testing"
              target="_blank"
              rel="noreferrer"
            >
              <div className={styles.pipelineStageMeta}>
                <span>02</span>
                <code>fixtures</code>
              </div>
              <h3>Test</h3>
              <p>
                Replay recorded HTTP, chain reads, and simulations against the
                built component in the same sandbox Aomi runs.
              </p>
              <strong>aomi build test</strong>
            </a>

            <span className={styles.pipelineConnector} aria-hidden>
              <i />
              <ArrowRight />
            </span>

            <a
              className={styles.pipelineStage}
              href="https://aomi.dev/docs/build/publishing"
              target="_blank"
              rel="noreferrer"
            >
              <div className={styles.pipelineStageMeta}>
                <span>03</span>
                <code>release</code>
              </div>
              <h3>Publish</h3>
              <p>
                Upload an immutable, numbered release from your machine or CI
                and promote it live. Roll back by promoting an older number.
              </p>
              <strong>aomi build publish --promote</strong>
            </a>

            <span className={styles.pipelineConnector} aria-hidden>
              <i />
              <ArrowRight />
            </span>

            <a
              className={styles.pipelineStage}
              href="https://aomi.dev/docs/build/developer-platform"
              target="_blank"
              rel="noreferrer"
            >
              <div className={styles.pipelineStageMeta}>
                <span>04</span>
                <code>aomi.build</code>
              </div>
              <h3>Operate</h3>
              <p>
                Track releases, review and listing, secrets, activation codes,
                tool health, usage, logs, and channel integrations.
              </p>
              <strong>status · logs · metrics</strong>
            </a>
          </div>
        </div>
      </section>

      <section className={`${styles.section} ${styles.managedPlatformSection}`}>
        <div className={styles.shell}>
          <div className={styles.managedPlatformLayout}>
            <div className={styles.managedPlatformCopy}>
              <p className={styles.eyebrow}>
                THE MANAGED DESTINATION · AOMI.BUILD
              </p>
              <h2>Developer console just like Vercel</h2>
              <p>
                Every release ends up on Aomi Build: publish from your own repo
                or CI, promote what is live, and see how each package and Agent
                performs. A new package stays unlisted, open to testers through
                activation codes, until Aomi reviews what it may do and lists
                it.
              </p>
              <a
                className={styles.btnPrimary}
                href="https://aomi.build/"
                target="_blank"
                rel="noreferrer"
              >
                Manage your Agents <ArrowUpRight aria-hidden />
              </a>

              <ol className={styles.managedPlatformSteps}>
                <li>
                  <span>01</span>
                  <strong>Publish from your CI</strong>
                </li>
                <li>
                  <span>02</span>
                  <strong>Manage every release</strong>
                </li>
                <li>
                  <span>03</span>
                  <strong>Operate the live Agent</strong>
                </li>
              </ol>
            </div>

            <div
              className={styles.managedPlatformStack}
              aria-label="Aomi Build managed platform views"
            >
              <figure
                className={`${styles.managedPlatformFrame} ${styles.managedPlatformOverview}`}
              >
                <img
                  src="/assets/landing/package-sdk/aomi-build-overview-anonymized.png"
                  alt="Aomi Build overview showing projects, live deployments, recent releases, and operational navigation"
                  width={1630}
                  height={965}
                  loading="lazy"
                  decoding="async"
                />
              </figure>

              <figure
                className={`${styles.managedPlatformFrame} ${styles.managedPlatformProject}`}
              >
                <img
                  src="/assets/landing/package-sdk/aomi-build-project-home-anonymized.png"
                  alt="Aomi Build project home showing live status, environment readiness, chat access, and project management details"
                  width={1378}
                  height={1142}
                  loading="lazy"
                  decoding="async"
                />
              </figure>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
