"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  createScopedStorage,
  type StorageScope,
  type ScopedStorage,
} from "@aomi-labs/client";

const StorageContext = createContext<ScopedStorage | null>(null);
const defaultStorage = createScopedStorage({ backendUrl: "" });
export const useWidgetStorage = () =>
  useContext(StorageContext) ?? defaultStorage;

/** The Aomi origin the widget talks to; "" when it is the page's own (the Portal). */
const OriginContext = createContext("");

/**
 * A host asset path (`/api/tokens/<id>/icon`, a Library `icon_url`) on the
 * Aomi origin, so a widget embedded on a partner's page loads it from Aomi,
 * not from that page. Any other URL is used as given.
 */
export const useHostAsset = (url?: string | null): string | null =>
  hostAsset(useHostOrigin(), url);

export const useHostOrigin = () => useContext(OriginContext);

export function hostAsset(origin: string, url?: string | null): string | null {
  if (!url) return null;
  return url.startsWith("/") && !url.startsWith("//") ? origin + url : url;
}

/** Scopes storage, and host asset paths, to the backend the widget is for. */
export function WidgetStorageProvider({
  scope,
  children,
}: {
  scope: StorageScope;
  children: ReactNode;
}) {
  const storage = useMemo(
    () => createScopedStorage(scope),
    [scope.backendUrl, scope.agentScope, scope.principal],
  );
  return (
    <StorageContext.Provider value={storage}>
      <OriginContext.Provider value={scope.backendUrl.replace(/\/+$/, "")}>
        {children}
      </OriginContext.Provider>
    </StorageContext.Provider>
  );
}
/** Keeps historical preference API signatures while migrating the underlying keys. */
export function preferenceStorage(storage: ScopedStorage) {
  return {
    getItem: (key: string) => storage.migrate(key, key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.remove(key),
  };
}
