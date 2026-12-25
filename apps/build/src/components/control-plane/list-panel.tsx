import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { SearchField, Segmented } from "@aomi-labs/widget/host-composition";
import { plural, EmptyState } from "@aomi-labs/widget/controls";

/** One choice of a list's filter; the first is usually "All". */
export type ListFilter<T> = {
  value: string;
  label: string;
  match: (item: T) => boolean;
};

/** A list this long gets a search; a shorter one is read at a glance. */
export const SEARCH_FROM = 8;

/** The scroll area's height: about 7½ Library rows, never over 60% of the screen. */
export const LIST_MAX_HEIGHT = "max-h-[min(27rem,60dvh)]";

/** The scroll area of a page that is one long list (Logs, Transactions). */
export const PAGE_LIST_MAX_HEIGHT = "max-h-[min(44rem,70dvh)]";

/** Up and Down move between a list's focusable rows (`data-list-row`). */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-list-row]"),
  ];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  const next = rows[at + (event.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/** Items in the filter whose search text holds every word of the query. */
export function filterItems<T>(
  items: T[],
  query: string,
  searchText?: (item: T) => (string | null | undefined)[],
  filter?: ListFilter<T>,
): T[] {
  const needle = query.trim().toLowerCase();
  return items.filter(
    (item) =>
      (!filter || filter.match(item)) &&
      (!needle ||
        !searchText ||
        searchText(item).some((text) => text?.toLowerCase().includes(needle))),
  );
}

/**
 * Any list in Build that can grow: a search field and an optional filter at
 * the top, an optional column header, then the rows in a scroll area of fixed
 * maximum height, so the page stays the same height however many rows there
 * are. It sits inside a `Card` (a `ListGroup`), which draws the frame, the
 * section title and the count.
 *
 * - `searchText` turns the search on, from `searchFrom` rows up (8, or 2 on
 *   the page that is this list).
 * - `filters` show as a segmented control with counts, only when they split
 *   the list (some rows match the second choice, but not all).
 * - `layout="table"` keeps hairlines between rows (`Row`s with columns);
 *   `"rows"` spaces Library rows with rounded hover instead.
 * - Rows that can take focus carry `data-list-row`: Up and Down move between
 *   them. When none can, the scroll area itself takes focus once it scrolls.
 */
export function ListPanel<T>({
  items,
  itemKey,
  renderItem,
  noun,
  label,
  searchText,
  searchFrom = SEARCH_FROM,
  filters,
  header,
  empty,
  action,
  layout = "table",
  height = "panel",
}: {
  items: T[];
  itemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /** Singular noun for counts and the placeholder: `package` → "Search 12 packages". */
  noun: string;
  /** The list's accessible name, e.g. "Agent packages". */
  label: string;
  searchText?: (item: T) => (string | null | undefined)[];
  searchFrom?: number;
  filters?: ListFilter<T>[];
  header?: ReactNode;
  /** Shown in place of the list when there are no rows at all. */
  empty: ReactNode;
  /** The page's own button, last on the search line. */
  action?: ReactNode;
  layout?: "table" | "rows";
  /** `page` for a list that is the page's main content (taller scroll area). */
  height?: "panel" | "page";
}) {
  const [query, setQuery] = useState("");
  const [filterValue, setFilterValue] = useState(filters?.[0]?.value ?? "");
  const [focusable, setFocusable] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const filter = filters?.find((choice) => choice.value === filterValue);
  const shown = filterItems(items, query, searchText, filter);
  const counts = (filters ?? []).map(
    (choice) => items.filter(choice.match).length,
  );
  const showFilter =
    filters !== undefined &&
    filters.length > 1 &&
    counts.slice(1).some((n) => n > 0 && n < items.length);
  const showSearch = searchText !== undefined && items.length >= searchFrom;
  const nouns = `${noun}s`;
  const regionLabel = `${label} list`;

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [filterValue, query]);

  useLayoutEffect(() => {
    const element = listRef.current;
    if (!element) return;
    // The area takes focus only when it scrolls and no row inside can.
    const measure = () =>
      setFocusable(
        element.scrollHeight > element.clientHeight + 1 &&
          element.querySelector("[data-list-row]") === null,
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [shown.length]);

  if (items.length === 0) return <>{empty}</>;

  return (
    <>
      {showSearch || showFilter || action ? (
        <div className="flex flex-wrap items-center gap-2 p-2.5">
          <p role="status" className="sr-only">
            {shown.length === items.length
              ? plural(items.length, noun)
              : `${shown.length} of ${plural(items.length, noun)}`}
          </p>
          {showSearch ? (
            <div className="min-w-48 flex-1">
              <SearchField
                query={query}
                onQueryChange={setQuery}
                searchRef={searchRef}
                label={`Search ${label.toLowerCase()}`}
                placeholder={`Search ${items.length} ${items.length === 1 ? noun : nouns}`}
                shortcut={null}
                clearOnEscape
              />
            </div>
          ) : null}
          {showFilter ? (
            <Segmented
              label={`Show ${nouns}`}
              size="sm"
              value={filterValue}
              onChange={setFilterValue}
              options={filters.map((choice, index) => ({
                value: choice.value,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {choice.label}
                    <span className="font-normal opacity-70">
                      {counts[index]}
                    </span>
                  </span>
                ),
              }))}
            />
          ) : null}
          {action ? <div className="ml-auto">{action}</div> : null}
        </div>
      ) : null}
      {header}
      <div
        ref={listRef}
        role="region"
        aria-label={regionLabel}
        tabIndex={focusable ? 0 : undefined}
        data-list-scroll
        className={`focus-visible:ring-aomi-ring ${height === "page" ? PAGE_LIST_MAX_HEIGHT : LIST_MAX_HEIGHT} overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset ${layout === "rows" ? "p-1.5" : ""}`}
      >
        {shown.length === 0 ? (
          <EmptyState
            compact
            title={
              query.trim()
                ? `No ${nouns} match “${query.trim()}”`
                : `No ${nouns} here`
            }
          />
        ) : (
          <ul
            aria-label={label}
            className={
              layout === "rows"
                ? "space-y-0.5"
                : "divide-aomi-border divide-y"
            }
            onKeyDown={moveFocus}
          >
            {shown.map((item) => (
              <li key={itemKey(item)}>{renderItem(item)}</li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
