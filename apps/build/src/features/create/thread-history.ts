export type CreateHistory = {
  active?: string;
  threads: string[];
  titles?: Record<string, string>;
};
export function historyKey(accountId: string) {
  return `aomi:build:create:${accountId}`;
}
export function readHistory(accountId?: string): CreateHistory {
  try {
    if (!accountId) return { threads: [] };
    const value = JSON.parse(
      localStorage.getItem(historyKey(accountId)) ?? "{}",
    );
    const threads = Array.isArray(value.threads)
      ? value.threads
          .filter((id: unknown): id is string => typeof id === "string")
          .slice(0, 20)
      : [];
    return {
      active: typeof value.active === "string" ? value.active : undefined,
      threads,
      ...(value.titles && typeof value.titles === "object"
        ? {
            titles: Object.fromEntries(
              Object.entries(value.titles).filter(
                ([id, title]) =>
                  threads.includes(id) && typeof title === "string",
              ),
            ) as Record<string, string>,
          }
        : {}),
    };
  } catch {
    return { threads: [] };
  }
}
export function saveHistory(
  accountId: string | undefined,
  previous: CreateHistory,
  active?: string,
  title?: string,
): CreateHistory {
  const next = {
    active,
    ...(previous.titles || (active && title)
      ? {
          titles: {
            ...previous.titles,
            ...(active && title ? { [active]: title.slice(0, 100) } : {}),
          },
        }
      : {}),
    threads: active
      ? [active, ...previous.threads.filter((id) => id !== active)].slice(0, 20)
      : previous.threads,
  };
  try {
    if (accountId)
      localStorage.setItem(historyKey(accountId), JSON.stringify(next));
  } catch {
    /* Storage is optional. */
  }
  return next;
}
