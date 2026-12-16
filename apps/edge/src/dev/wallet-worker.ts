// Interactive local development only. Browser contracts and hosted Workers
// have no dependency on the wallet harness.
import dev from "../dev";
import { handleE2ERequest } from "./e2e-routes";

export default {
  async fetch(...args: Parameters<typeof dev.fetch>) {
    return (await handleE2ERequest(args[0])) ?? dev.fetch(...args);
  },
};
