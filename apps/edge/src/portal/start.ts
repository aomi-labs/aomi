import { appendCookie, serializeCookie } from "../build/cookies";

/**
 * `/start` is the only way into onboarding, and only for a browser Aomi has
 * not seen. A session cookie counts even when its session has ended: someone
 * used Aomi here. The cookie below outlives sign-out and says nothing else.
 */
const SESSION = /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=[^;]/;
const SEEN = /(?:^|;\s*)(?:__Host-)?aomi-seen=1/;
/** The longest browsers keep a cookie. Every page load renews it. */
const SEEN_SECONDS = 400 * 24 * 60 * 60;

function known(request: Request): boolean {
  const cookies = request.headers.get("cookie") ?? "";
  return SEEN.test(cookies) || SESSION.test(cookies);
}

/** Sends a known browser to the app with its query kept. `show=1` opens onboarding anyway. */
export function skipStart(request: Request): Response | null {
  const { searchParams, search } = new URL(request.url);
  if (searchParams.get("show") === "1" || !known(request)) return null;
  return new Response(null, {
    status: 302,
    headers: { location: `/${search}`, "cache-control": "no-store" },
  });
}

export function markSeen(request: Request, response: Response): Response {
  const secure = new URL(request.url).protocol === "https:";
  const marked = new Response(response.body, response);
  appendCookie(
    marked,
    serializeCookie(`${secure ? "__Host-" : ""}aomi-seen`, "1", { secure, maxAge: SEEN_SECONDS }),
  );
  return marked;
}

/** Marks a browser that signs in, or becomes a guest by sending a message. */
export function markSession(request: Request, response: Response): Response {
  return response.headers.getSetCookie().some((cookie) => SESSION.test(cookie))
    ? markSeen(request, response)
    : response;
}

/** Renews the mark on a known browser's pages. Opening a page never sets it for a new one. */
export function markPage(request: Request, page: Response): Response {
  return known(request) && page.headers.get("content-type")?.startsWith("text/html")
    ? markSeen(request, page)
    : page;
}
