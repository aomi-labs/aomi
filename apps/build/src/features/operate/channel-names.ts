import type { UserChannelsResult } from "@aomi-labs/deploy";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useOptionalGitHubSession } from "@/components/control-plane/github-session-context";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";

import { operateFetch } from "./client";

/**
 * Each channel's username (`hyperlabai_bot`) by its bot id, read from the
 * Channels page's own query, so a page that lists channels by id can name
 * them as people know them. Empty until loaded, or outside a session.
 */
export function useChannelUsernames(): Map<string, string> {
  const session = useOptionalGitHubSession();
  const accountKey = githubAccountKey(session?.account.githubLogin ?? null);
  const query = useQuery({
    queryKey: buildQueryKeys.channels(accountKey ?? "unavailable"),
    queryFn: () => operateFetch<Partial<UserChannelsResult>>("channels"),
    enabled: Boolean(session?.account.signedIn) && accountKey !== null,
    staleTime: buildQueryStaleTime.operate,
  });
  return useMemo(
    () =>
      new Map(
        (query.data?.channels ?? []).flatMap((channel) =>
          channel.platformUsername?.trim()
            ? [[channel.externalBotId, channel.platformUsername.trim()] as const]
            : [],
        ),
      ),
    [query.data],
  );
}
