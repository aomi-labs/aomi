import { shortName, type Publisher } from "@/features/packages/client";
import { useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "@tanstack/react-router";
import {
  ArrowsLeftRightIcon,
  ChartBarIcon,
  GearSixIcon,
  CpuIcon,
  type IconComponent,
  KeyIcon,
  PackageIcon,
  BroadcastIcon,
  PlanetIcon,
  PenNibIcon,
} from "@aomi-labs/widget/icons";

type CommandItem = {
  id: string;
  label: string;
  hint: string;
  href: string;
  icon: IconComponent;
  keywords?: string;
};

const COMMANDS: CommandItem[] = [
  {
    id: "packages",
    label: "Packages",
    hint: "Your packages, their releases and secrets",
    href: "/packages",
    icon: PackageIcon,
    keywords: "package release promote rollback secrets",
  },
  {
    id: "agents",
    label: "Agents",
    hint: "Your agents, their releases and channels",
    href: "/agents",
    icon: PlanetIcon,
    keywords: "agent release channel telegram",
  },
  {
    id: "create",
    label: "Create with AI",
    hint: "Describe an idea or explore a template",
    href: "/create",
    icon: PenNibIcon,
    keywords: "new build template generate",
  },
  {
    id: "keys",
    label: "Keys",
    hint: "Builder keys and activation codes",
    href: "/keys",
    icon: KeyIcon,
    keywords: "builder key ci cli capabilities",
  },
  {
    id: "transactions",
    label: "Transactions",
    hint: "Activity → Transactions",
    href: "/operate/transactions",
    icon: ArrowsLeftRightIcon,
    keywords: "tx spend",
  },
  {
    id: "usage",
    label: "Usage",
    hint: "Credits and tokens meter",
    href: "/operate/usage",
    icon: ChartBarIcon,
    keywords: "credits tokens meter",
  },
  {
    id: "settings",
    label: "Settings",
    hint: "Account settings",
    href: "/settings",
    icon: GearSixIcon,
  },
  {
    id: "models",
    label: "Models",
    hint: "Your own model keys",
    href: "/model-keys",
    icon: CpuIcon,
    keywords: "provider keys llm openai anthropic openrouter byok",
  },
  {
    id: "integrations",
    label: "Channels",
    hint: "Telegram and other ways people reach your agents",
    href: "/channels",
    icon: BroadcastIcon,
  },
];

const OPEN_EVENT = "aomi-build:open-command-palette";

export function openCommandPalette() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_EVENT));
}

function matches(item: CommandItem, query: string) {
  if (!query) return true;
  const hay = `${item.label} ${item.hint} ${item.keywords ?? ""}`.toLowerCase();
  return hay.includes(query.toLowerCase());
}

export function CommandPalette({
  publisher,
  loading,
  failed,
}: {
  publisher?: Publisher;
  loading?: boolean;
  failed?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // What had focus before the search field took it, so closing gives it back.
  const opener = useRef<Element | null>(null);
  const filtered = useMemo(() => {
    const term = query.trim();
    if (!term) return COMMANDS;
    const items = [...COMMANDS];
    for (const kind of ["packages", "agents"] as const) {
      for (const entry of publisher?.[kind] ?? []) {
        const name = shortName(entry.id);
        items.push({
          id: kind + ":" + entry.id,
          label: entry.display_name || name,
          hint: (kind === "agents" ? "Agent" : "Package") + " · " + entry.id,
          href: "/" + kind + "/" + encodeURIComponent(name),
          icon: kind === "agents" ? PlanetIcon : PackageIcon,
        });
      }
    }
    const exact = (item: CommandItem) =>
      [item.label, item.href.split("/").pop()].some(
        (value) => value?.toLowerCase() === term.toLowerCase(),
      );
    return items
      .filter((item) => matches(item, term))
      .sort((a, b) => Number(exact(b)) - Number(exact(a)));
  }, [query, publisher]);

  useEffect(() => {
    function remember() {
      if (!document.activeElement?.closest("[data-palette]"))
        opener.current = document.activeElement;
    }
    function onKeyDown(event: KeyboardEvent) {
      // Prefer event.code so layout/IME quirks don't miss "k".
      // Capture phase so we see the chord before focused inputs swallow it.
      const isK = event.code === "KeyK" || event.key.toLowerCase() === "k";
      const isPalette =
        (event.metaKey || event.ctrlKey) && isK && !event.altKey;
      if (isPalette) {
        event.preventDefault();
        event.stopPropagation();
        remember();
        setOpen((value) => !value);
        return;
      }
    }
    function onOpen() {
      remember();
      setOpen(true);
    }
    window.addEventListener("keydown", onKeyDown, { capture: true });
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) return;
    setQuery("");
    setActive(0);
    if (opener.current instanceof HTMLElement && opener.current.isConnected)
      opener.current.focus({ preventScroll: true });
    opener.current = null;
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    if (open)
      document
        .getElementById(`build-option-${active}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [active, open]);

  function run(href: string) {
    setOpen(false);
    router.navigate({ href });
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="z-modal bg-aomi-backdrop backdrop-blur-aomi data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:duration-base data-[state=closed]:duration-fast fixed inset-0" />
        <Dialog.Content
          data-palette
          aria-describedby={undefined}
          className="border-aomi-border bg-aomi-raised text-aomi-fg z-modal data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-98 data-[state=open]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:duration-base data-[state=closed]:duration-fast ease-aomi rounded-card shadow-modal fixed inset-x-4 top-[12vh] mx-auto max-w-lg overflow-hidden border outline-none"
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <div className="border-aomi-border border-b px-3 py-2">
            <input
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls="build-results"
              aria-activedescendant={
                filtered[active] ? `build-option-${active}` : undefined
              }
              aria-label="Search Build"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((i) =>
                    Math.min(i + 1, Math.max(filtered.length - 1, 0)),
                  );
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((i) => Math.max(i - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  const item = filtered[active];
                  if (item) run(item.href);
                }
              }}
              placeholder="Jump to packages, agents, keys…"
              className="text-aomi-fg placeholder:text-aomi-muted type-control h-9 w-full bg-transparent outline-none"
            />
          </div>
          <ul
            className="max-h-80 overflow-y-auto p-1"
            role="listbox"
            id="build-results"
          >
            {filtered.length === 0 ? (
              <li className="text-aomi-muted type-row px-3 py-6 text-center font-normal">
                {loading
                  ? "Searching…"
                  : failed
                    ? "Could not load packages and agents."
                    : "No matches."}
              </li>
            ) : (
              filtered.map((item, index) => {
                const Icon = item.icon;
                const selected = index === active;
                return (
                  <li
                    id={`build-option-${index}`}
                    key={item.id}
                    role="option"
                    aria-selected={selected}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => run(item.href)}
                      className={`rounded-control type-control flex w-full items-center gap-3 px-3 py-2 text-left ${
                        selected
                          ? "bg-aomi-hover text-aomi-fg"
                          : "text-aomi-fg hover:bg-aomi-hover"
                      }`}
                    >
                      <Icon className="text-aomi-muted size-4 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          {item.label}
                        </span>
                        <span className="text-aomi-muted type-meta block truncate">
                          {item.hint}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
          <div className="border-aomi-border text-aomi-muted type-label border-t px-3 py-2">
            ↑↓ to move · Enter to open · Esc to close
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
