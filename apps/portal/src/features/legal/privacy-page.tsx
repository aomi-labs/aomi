import { Link } from "@tanstack/react-router";
import { AomiButton } from "@aomi-labs/widget/host-composition";
import { useCookieConsent } from "@aomi-labs/app-kit/analytics";

export function PrivacyPolicy() {
  return (
    <div className="bg-background h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <Link
          to="/"
          className="text-muted-foreground hover:text-foreground mb-8 inline-flex items-center type-row font-normal"
        >
          ← Back to Aomi
        </Link>

        <h1 className="type-title-page mb-2">
          Privacy Policy
        </h1>
        <p className="text-muted-foreground mb-12 type-row font-normal">
          Last Updated: December 28, 2026
        </p>

        <div className="prose prose-neutral dark:prose-invert max-w-none">
          <section className="mb-10">
            <h2 className="type-section-page mb-4">The Short Version</h2>
            <p className="text-muted-foreground">
              We collect what we need to run the service (your wallet address,
              messages, transaction data). If you accept, we use PostHog to
              understand how people use our site and service. We don&apos;t sell
              your data. You can ask us to delete your data anytime.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">What We Collect</h2>
            <p className="mb-3 font-medium">When you use Aomi:</p>
            <ul className="text-muted-foreground mb-4 list-disc space-y-1 pl-6">
              <li>
                Your public wallet address (required to execute transactions)
              </li>
              <li>Messages you send to our AI assistant</li>
              <li>
                Transaction records (which are already public on the blockchain)
              </li>
              <li>Optional username if you choose to set one</li>
            </ul>
            <p className="mb-3 font-medium">Automatically:</p>
            <ul className="text-muted-foreground list-disc space-y-1 pl-6">
              <li>
                If you accept: basic analytics via PostHog (pages visited,
                device type, the campaign link that brought you here)
              </li>
              <li>
                If you accept: the country you connect from, as Cloudflare
                derives it, on those analytics events. We don&apos;t include
                your IP address, region, city or precise location in these event
                properties, and we instruct PostHog to disable its own location
                lookup
              </li>
              <li>
                If you accept: service activity our servers report to PostHog
                under your account or guest ID: sign-ins, and when a task you
                ask for on this site starts and finishes and how it went. It
                never includes your transactions, messages or wallet address
              </li>
              <li>Session information (when you started, last activity)</li>
            </ul>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">How We Use It</h2>
            <ul className="text-muted-foreground mb-4 list-disc space-y-1 pl-6">
              <li>
                To provide the service and execute transactions you request
              </li>
              <li>To maintain conversation context within your session</li>
              <li>To understand how people use the product and improve it</li>
              <li>To identify and fix technical issues</li>
            </ul>
            <p className="text-muted-foreground">
              We <strong className="text-foreground">don&apos;t</strong> sell
              your data, use it for ad targeting, or share your conversations
              with other users.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Cookies</h2>
            <p className="text-muted-foreground">
              Analytics (PostHog) runs only after you accept in this browser. It
              keeps its state in your browser&apos;s local storage, and one
              cookie tells our servers that you accepted. Turning it off removes
              both. A task you started before turning it off may still report
              how it ended. You can change your choice here at any time.
            </p>
            <AnalyticsChoice />
            <p className="text-muted-foreground mt-3">
              We also set a cookie that remembers this browser has used Aomi, so
              the introduction for new visitors is not shown again. It holds no
              identifier and lasts up to 400 days after your last visit.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Third-Party Services</h2>
            <p className="text-muted-foreground mb-3">
              We use these services that may process your data:
            </p>
            <ul className="text-muted-foreground list-disc space-y-1 pl-6">
              <li>
                <strong className="text-foreground">PostHog</strong> — website
                analytics
              </li>
              <li>
                <strong className="text-foreground">Vercel</strong> — hosting
              </li>
              <li>
                <strong className="text-foreground">Anthropic / OpenAI</strong>{" "}
                — AI models
              </li>
              <li>
                <strong className="text-foreground">Alchemy</strong> —
                blockchain data
              </li>
            </ul>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">
              Your Wallet, Your Keys
            </h2>
            <p className="text-muted-foreground">
              We can see your public wallet address and transaction history
              (which is public anyway). We{" "}
              <strong className="text-foreground">cannot</strong> access your
              private keys, seed phrase, or funds. Every transaction requires
              your signature — we&apos;re just the interface.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Your Rights</h2>
            <p className="text-muted-foreground mb-3">You can:</p>
            <ul className="text-muted-foreground list-disc space-y-1 pl-6">
              <li>Request a copy of your data</li>
              <li>Ask us to correct inaccurate data</li>
              <li>Ask us to delete your data</li>
              <li>Opt out of analytics tracking</li>
            </ul>
            <p className="text-muted-foreground mt-3">
              This applies whether you&apos;re in the EU, California, or
              anywhere else.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Data Retention</h2>
            <p className="text-muted-foreground">
              We keep your data as long as needed to provide the service. You
              can request deletion anytime and we&apos;ll remove it within 30
              days, unless we&apos;re legally required to keep it.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Security</h2>
            <p className="text-muted-foreground">
              We use HTTPS, secure databases, and access controls. No system is
              perfect — if you find a vulnerability, please let us know.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Changes</h2>
            <p className="text-muted-foreground">
              If we make significant changes to this policy, we&apos;ll update
              the date above and post a notice on the site.
            </p>
          </section>

          <section className="mb-10">
            <h2 className="type-section-page mb-4">Contact</h2>
            <p className="text-muted-foreground">
              Questions about privacy? Email us at{" "}
              <a
                href="mailto:business@foameo.ai"
                className="text-foreground underline hover:no-underline"
              >
                business@foameo.ai
              </a>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

/** The visitor's analytics choice, changeable after the banner is gone. */
function AnalyticsChoice() {
  const { consent, isLoaded, acceptCookies, declineCookies } =
    useCookieConsent();
  const on = consent === "accepted";
  return (
    <div className="mt-4 flex items-center gap-3">
      <span className="text-muted-foreground" role="status">
        {isLoaded
          ? `Analytics preference: ${on ? "on" : "off"} in this browser.`
          : "Loading analytics preference…"}
      </span>
      <AomiButton
        variant="secondary"
        size="sm"
        disabled={!isLoaded}
        onClick={on ? declineCookies : acceptCookies}
      >
        {on ? "Turn off analytics" : "Turn on analytics"}
      </AomiButton>
    </div>
  );
}
