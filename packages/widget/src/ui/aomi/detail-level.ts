"use client";

import { useSyncExternalStore } from "react";

/**
 * How much a review shows before you ask. Essential answers "what leaves, what
 * arrives, is it checked"; Pro opens the checks and lists each contract call.
 * Neither level hides a warning, a limit or a permission.
 */
export type DetailLevel = "essential" | "pro";
const KEY = "aomi:detail-level";
const listeners = new Set<() => void>();
let current: DetailLevel | undefined;

function read(): DetailLevel {
  if (current) return current;
  try {
    current = localStorage.getItem(KEY) === "pro" ? "pro" : "essential";
  } catch {
    current = "essential";
  }
  return current;
}

export function setDetailLevel(level: DetailLevel) {
  current = level;
  try {
    localStorage.setItem(KEY, level);
  } catch {
    // A blocked store keeps the choice for this page only.
  }
  listeners.forEach((listener) => listener());
}

export const useDetailLevel = () =>
  useSyncExternalStore<DetailLevel>(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => "essential",
  );
