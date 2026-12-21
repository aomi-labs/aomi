import { expect, it } from "vitest";
import { cadence, shortTime } from "./model";

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime() / 1000;

it("reads near times as distances and later ones as local days", () => {
  const now = at(21, 12);
  expect(shortTime(now + 40, now)).toBe("in 40 s");
  expect(shortTime(now - 60 * 12, now)).toBe("12 min ago");
  expect(shortTime(at(22, 8), now)).toMatch(/^Tomorrow, 0?8:00/);
  expect(shortTime(at(20, 23), now)).toMatch(/^Yesterday, /);
  expect(shortTime(at(26, 8), now)).toMatch(/26.*8:00/);
});

it("names the local time a schedule repeats at", () => {
  const trigger_at = at(21, 8);
  const every = (recurrence_seconds: number | null) =>
    cadence({ recurrence_seconds, trigger_at });
  expect(every(86_400)).toMatch(/^Every day at 0?8:00/);
  expect(every(604_800)).toMatch(/^Every Monday at 0?8:00/);
  expect(every(21_600)).toBe("Every 6 hours");
  expect(every(null)).toBe("Once");
});
