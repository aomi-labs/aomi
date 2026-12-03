import type { AomiPackage } from "./";
type Why = NonNullable<AomiPackage["running"]>["why"];
const waiting: Why = "needs_consent";
// @ts-expect-error The host no longer says a package runs because it was accepted.
const accepted: Why = "consented";
void [waiting, accepted];
