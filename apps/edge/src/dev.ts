// Local admission only. Browser contracts run this entry without wallet routes.
import worker, { type WaitUntil } from "./index";
import { localAdmission, type EdgeEnv } from "./env";
import { list } from "./kernel/config";

function localOrigin(origin: string): boolean {
  if (!URL.canParse(origin)) return false;
  const url = new URL(origin);
  if (url.origin !== origin) return false;
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    return url.protocol === "http:" || url.protocol === "https:";
  return url.protocol === "https:" && url.hostname.endsWith(".ts.net");
}

export default {
  fetch(
    request: Request,
    env: EdgeEnv & { LOCAL_BACKENDS?: string },
    ctx: WaitUntil,
  ) {
    return worker.fetch(
      request,
      {
        ...env,
        [localAdmission]: () => list(env.LOCAL_BACKENDS).filter(localOrigin),
      },
      ctx,
    );
  },
};
