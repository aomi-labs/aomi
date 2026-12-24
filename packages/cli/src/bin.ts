import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { main } from "./app";

// Node gives each address 250 ms to connect. On a slow network without IPv6
// that refuses a healthy server, so allow a second per address.
setDefaultAutoSelectFamilyAttemptTimeout(1000);

process.exitCode = await main(process.argv.slice(2));
