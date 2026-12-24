import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  AomiButton,
  fieldClass,
  Notice,
} from "@aomi-labs/widget/host-composition";
import { useConfirmDialog } from "@aomi-labs/widget/controls";

export const Route = createFileRoute("/settings/projects")({
  component: Projects,
});
type Project = {
  id: string;
  name: string;
  daily_microusd: string;
  revoked_at: string | null;
};
const endpoint = "/api/developer/projects";
async function request(body?: object) {
  const response = await fetch(
    endpoint,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (!response.ok)
    throw new Error(
      [401, 403].includes(response.status)
        ? "Sign in again to manage project keys."
        : "Could not update projects. Refresh before retrying.",
    );
  return response.json();
}
function Projects() {
  const [items, setItems] = useState<Project[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState("");
  const { confirm, dialog } = useConfirmDialog();
  useEffect(() => {
    let active = true;
    request()
      .then((data) => {
        if (active) setItems(data.projects);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function change(body: object) {
    setBusy(true);
    setError("");
    setSecret("");
    try {
      const { project, key } = await request(body);
      setItems((rows) => [
        project,
        ...rows.filter((row) => row.id !== project.id),
      ]);
      setSecret(key ?? "");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="text-foreground mx-auto h-full max-w-2xl overflow-y-auto px-6 py-12">
      <a className="type-row underline" href="/">
        Back to Aomi
      </a>
      <h1 className="type-title-page mt-8 font-semibold">Project keys</h1>
      <p className="text-muted-foreground type-row mt-3 leading-6">
        Let a backend prepare unsigned transactions for customer wallets.
        Retrieval spends your credits up to each project’s daily limit. Limits
        reset at midnight UTC. Keys cannot sign transactions.
      </p>
      {error && <Notice className="mt-4">{error}</Notice>}
      {secret && (
        <section className="rounded-card mt-6 border p-4">
          <h2 className="font-semibold">Save this key now</h2>
          <p className="type-row my-2">
            Store it in your server’s secret manager. Aomi won’t show it again.
          </p>
          <code
            data-private
            className="type-address block break-all select-all"
          >
            {secret}
          </code>
          <AomiButton className="mt-4" onClick={() => setSecret("")}>
            I’ve saved it
          </AomiButton>
        </section>
      )}
      <form
        className="my-8 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const [whole, fraction = ""] = String(data.get("limit")).split(".");
          const daily_microusd = BigInt(
            whole + fraction.padEnd(6, "0"),
          ).toString();
          if (daily_microusd === "0")
            return setError("Enter a positive daily limit.");
          void change({
            action: "create",
            name: data.get("name"),
            daily_microusd,
          });
        }}
      >
        <label className="type-row flex-1">
          Project name
          <input
            className={fieldClass + " mt-2"}
            required
            name="name"
            maxLength={80}
          />
        </label>
        <label className="type-row">
          Daily limit in USDC
          <input
            className={fieldClass + " mt-2 block sm:w-40"}
            required
            name="limit"
            inputMode="decimal"
            pattern="[0-9]{1,9}([.][0-9]{1,6})?"
          />
        </label>
        <AomiButton
          type="submit"
          variant="primary"
          size="lg"
          disabled={busy || !!secret}
        >
          Create key
        </AomiButton>
      </form>
      {items.map((p) => (
        <section
          key={p.id}
          className="flex flex-wrap items-center gap-3 border-t py-5"
        >
          <div className="mr-auto">
            <h2 className="font-medium">{p.name}</h2>
            <p className="text-muted-foreground type-meta">
              {Number(p.daily_microusd) / 1e6} USDC per day
            </p>
          </div>
          {p.revoked_at ? (
            <span>Revoked</span>
          ) : (
            ["Rotate", "Revoke"].map((action) => (
              <AomiButton
                key={action}
                disabled={busy || !!secret}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `${action} the key for ${p.name}?`,
                      description:
                        "The current key will stop working immediately.",
                      confirmLabel: `${action} key`,
                      tone: "danger",
                    })
                  )
                    void change({ action: action.toLowerCase(), id: p.id });
                }}
              >
                {action}
              </AomiButton>
            ))
          )}
        </section>
      ))}
      {dialog}
    </main>
  );
}
