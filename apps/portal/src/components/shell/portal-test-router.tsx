import { act, cleanup, render } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { useReducer, type ComponentType } from "react";
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import {
  parseUrlSearch,
  stringifyUrlSearch,
} from "@aomi-labs/app-kit/url-search";
import { Route as Home } from "@/routes/_app.index";

// Each router patches `window.history`. Undo it before the next test sets a URL.
let leave: (() => void) | undefined;
afterEach(() => {
  cleanup();
  leave?.();
});

/** Mounts `Frame` under the Portal's page routes at the current URL. */
export async function mountPortal(Frame: ComponentType) {
  vi.stubGlobal("scrollTo", vi.fn());
  const history = createBrowserHistory();
  leave = history.destroy;
  let bump = () => {};
  const root = createRootRoute();
  const app = createRoute({
    id: "_app",
    getParentRoute: () => root,
    component: function Layout() {
      [, bump] = useReducer((n: number) => n + 1, 0);
      return <Frame />;
    },
  });
  const page = (path: string) =>
    createRoute({ path, getParentRoute: () => app });
  const router = createRouter({
    history,
    parseSearch: parseUrlSearch,
    stringifySearch: stringifyUrlSearch,
    routeTree: root.addChildren([
      app.addChildren([
        createRoute({
          path: "/",
          getParentRoute: () => app,
          beforeLoad: Home.options.beforeLoad as () => void,
        }),
        page("start"),
        page("agent/$publisher/$name/{-$thread}"),
        page("chat/$thread"),
        page("portfolio"),
        page("rules"),
        page("workflows/{-$tab}/{-$id}"),
      ]),
    ]),
  });
  await router.load();
  const view = await act(async () =>
    render(<RouterProvider router={router as never} />),
  );
  return {
    ...view,
    router,
    /** Renders the frame again after a mocked hook's value changed. */
    rerender: () => act(async () => bump()),
  };
}
