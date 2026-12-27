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

type ChannelDetail = { username: string | null; chats: string | null };

/**
 * Each channel's username (`hyperlabai_bot`) and how people chat in it, by its
 * bot id, read from the Channels page's own query, so a page that lists
 * channels by id can name them as people know them. Empty until loaded, or
 * outside a session.
 */
export function useChannelDetails(): Map<string, ChannelDetail> {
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
        (query.data?.channels ?? []).map((channel) => [
          channel.externalBotId,
          {
            username: channel.platformUsername?.trim() || null,
            chats: channel.threadMode
              ? channel.threadMode === "multi"
                ? "many chats per person"
                : "one chat per person"
              : null,
          },
        ]),
      ),
    [query.data],
  );
}
