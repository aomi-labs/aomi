import { createScopedStorage } from "@aomi-labs/client";
import React, { forwardRef, useImperativeHandle } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ControlContextProvider,
  useControl,
  type ControlContextApi,
} from "./control-context";
import { initThreadControl, type ThreadMetadata } from "../state/thread-store";

type HarnessHandle = {
  control: ControlContextApi;
};

const Harness = forwardRef<HarnessHandle>((_, ref) => {
  const control = useControl();
  useImperativeHandle(ref, () => ({ control }), [control]);
  return null;
});

Harness.displayName = "Harness";

const renderControlContext = (
  clientOverrides?: Record<string, unknown>,
  threadMetadata = new Map<string, ThreadMetadata>(),
  accountOverrides?: Record<string, unknown>,
) => {
  const ref = React.createRef<HarnessHandle>();
  const raw = {
    getAgents: vi.fn(async () => [{ name: "default" }]),
    getModels: vi.fn(async () => []),
    getPublicCatalog: vi.fn(async () => ({ models: [], agents: [] })),
    setModel: vi.fn(async () => ({})),
    ...clientOverrides,
  };
  const aomi = {
    raw,
    account: {
      credits: vi.fn(async () => ({})),
      keys: {
        set: vi.fn(async () => ({})),
        list: vi.fn(async () => []),
        remove: vi.fn(async () => true),
        clear: vi.fn(async () => undefined),
      },
      agents: { credentials: vi.fn(() => ({})) },
      ...accountOverrides,
    },
  };

  const result = render(
    <ControlContextProvider
      accountSessionAvailable
      aomi={aomi as never}
      sessionId="session-1"
      getThreadMetadata={(threadId) => threadMetadata.get(threadId)}
      updateThreadMetadata={(threadId, updates) => {
        const previous = threadMetadata.get(threadId);
        if (!previous) return;
        threadMetadata.set(threadId, { ...previous, ...updates });
      }}
    >
      <Harness ref={ref} />
    </ControlContextProvider>,
  );

  if (!ref.current) {
    throw new Error("Harness did not mount");
  }

  return {
    ...result,
    aomi,
    getControl: () => ref.current!.control,
    threadMetadata,
  };
};

const createThreadMetadata = () =>
  new Map<string, ThreadMetadata>([
    [
      "session-1",
      {
        title: "New Chat",
        status: "regular",
        control: initThreadControl(),
      },
    ],
  ]);

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  });
});

afterEach(() => {
  cleanup();
});

describe("ControlContextProvider", () => {
  it("defaults fresh threads to GPT-6.1 Sol", async () => {
    const threadMetadata = createThreadMetadata();
    const { getControl } = renderControlContext(
      {
        getModels: vi.fn(async () => ["GPT-6 Sol", "GPT-6.1 Sol"]),
      },
      threadMetadata,
    );
    await waitFor(() => {
      expect(getControl().state.defaultModel).toBe("GPT-6.1 Sol");
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model: "GPT-6.1 Sol",
        modelMode: "auto",
      });
    });
  });

  it.each(["auto", "manual"] as const)(
    "refreshes %s selection when GPT-6.1 Sol appears",
    async (mode) => {
      const threadMetadata = createThreadMetadata();
      const getModels = vi
        .fn<() => Promise<string[]>>()
        .mockResolvedValueOnce(["GPT-6 Sol"])
        .mockResolvedValueOnce(["GPT-6 Sol", "GPT-6.1 Sol"]);
      const { getControl } = renderControlContext(
        { getModels },
        threadMetadata,
      );
      await waitFor(() => {
        expect(threadMetadata.get("session-1")?.control.model).toBe(
          "GPT-6 Sol",
        );
      });
      await act(async () => {
        await getControl().onModelSelect("GPT-6 Sol", { mode });
        await getControl().getAvailableModels();
      });
      await waitFor(() => {
        expect(getControl().state.defaultModel).toBe("GPT-6.1 Sol");
        expect(threadMetadata.get("session-1")?.control).toMatchObject({
          model: mode === "auto" ? "GPT-6.1 Sol" : "GPT-6 Sol",
          modelMode: mode,
        });
        expect(getControl().getPreferredThreadControl()).toMatchObject({
          model: mode === "auto" ? "GPT-6.1 Sol" : "GPT-6 Sol",
          modelMode: mode,
        });
      });
    },
  );

  it("initializes client id synchronously on first render", () => {
    const { getControl } = renderControlContext();
    expect(getControl().state.clientId).toBeTruthy();
  });

  it("reuses the stored client id across remounts", async () => {
    const first = renderControlContext();

    await waitFor(() => {
      expect(first.getControl().state.clientId).toBeTruthy();
    });

    const firstClientId = first.getControl().state.clientId!;
    expect(createScopedStorage({ backendUrl: "" }).get("clientId")).toBe(
      firstClientId,
    );

    first.unmount();

    const second = renderControlContext();
    await waitFor(() => {
      expect(second.getControl().state.clientId).toBe(firstClientId);
    });
  });

  it("remembers a manually selected model for fresh threads", async () => {
    const threadMetadata = createThreadMetadata();
    const setModel = vi.fn(async () => ({}));
    const { getControl } = renderControlContext(
      {
        getModels: vi.fn(async () => ["gpt-4o-mini", "gpt-5"]),
        setModel,
      },
      threadMetadata,
    );

    await waitFor(() => {
      expect(getControl().state.availableModels).toContain("gpt-5");
    });

    await act(async () => {
      await getControl().onModelSelect("gpt-5", { mode: "manual" });
    });

    expect(setModel).not.toHaveBeenCalled();
    const selectedControl = threadMetadata.get("session-1")?.control;
    expect(selectedControl).toMatchObject({
      model: "gpt-5",
      modelMode: "manual",
      agent: null,
      controlDirty: true,
    });
    expect(
      JSON.parse(
        createScopedStorage({ backendUrl: "" }).get("modelSelection")!,
      ),
    ).toMatchObject({ mode: "manual", model: "gpt-5" });
    expect(getControl().getPreferredThreadControl()).toMatchObject({
      model: "gpt-5",
      modelMode: "manual",
    });
  });

  it.each(["preference", "thread"] as const)(
    "migrates a saved supplier route in the %s without changing the manual model",
    async (source) => {
      const oldModel = "openrouter:openai/gpt-6-luna";
      const model = "openai:gpt-6-luna";
      const threadMetadata = createThreadMetadata();
      globalThis.localStorage.setItem(
        "aomi_model_selection",
        JSON.stringify({ mode: "manual", model: oldModel }),
      );
      if (source === "thread") {
        threadMetadata.get("session-1")!.control = {
          ...initThreadControl(),
          model: oldModel,
          modelMode: "manual",
        };
      }
      const { getControl } = renderControlContext(
        {
          getModels: vi.fn(async () => ["openai:gpt-6.1-sol", model]),
        },
        threadMetadata,
      );
      await waitFor(() => {
        expect(getControl().state.availableModels).toContain(model);
        expect(threadMetadata.get("session-1")?.control).toMatchObject({
          model,
          modelMode: "manual",
          controlDirty: true,
        });
      });
      expect(getControl().getPreferredThreadControl()).toMatchObject({
        model,
        modelMode: "manual",
      });
      expect(
        JSON.parse(
          createScopedStorage({ backendUrl: "" }).get("modelSelection")!,
        ),
      ).toEqual({ mode: "manual", model });
    },
  );

  it("recovers a saved chat without replacing a different remembered manual model", async () => {
    const preferred = "openai:gpt-6.1-sol";
    const model = "openai:gpt-6-luna";
    createScopedStorage({ backendUrl: "" }).set(
      "modelSelection",
      JSON.stringify({ mode: "manual", model: preferred }),
    );
    const threadMetadata = createThreadMetadata();
    threadMetadata.get("session-1")!.control = {
      ...initThreadControl(),
      model: "openrouter:openai/gpt-6-luna",
      modelMode: "manual",
    };
    const { getControl } = renderControlContext(
      { getModels: vi.fn(async () => [preferred, model]) },
      threadMetadata,
    );
    await waitFor(() => {
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model,
        modelMode: "manual",
      });
    });
    expect(getControl().getPreferredThreadControl()).toMatchObject({
      model: preferred,
      modelMode: "manual",
    });
    expect(
      JSON.parse(
        createScopedStorage({ backendUrl: "" }).get("modelSelection")!,
      ),
    ).toEqual({ mode: "manual", model: preferred });
  });

  it("revalidates a stale stored model after models load", async () => {
    globalThis.localStorage.setItem(
      "aomi_model_selection",
      JSON.stringify({ mode: "manual", model: "old-model" }),
    );
    const threadMetadata = createThreadMetadata();
    const setModel = vi.fn(async () => ({}));
    const { getControl } = renderControlContext(
      {
        getModels: vi.fn(async () => ["gpt-4o-mini", "gpt-5"]),
        setModel,
      },
      threadMetadata,
    );

    await waitFor(() => {
      expect(getControl().state.availableModels).toContain("gpt-4o-mini");
    });

    await waitFor(() => {
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model: "gpt-4o-mini",
        modelMode: "auto",
        controlDirty: true,
      });
    });

    expect(setModel).not.toHaveBeenCalled();
    expect(threadMetadata.get("session-1")?.control).toMatchObject({
      model: "gpt-4o-mini",
      modelMode: "auto",
      controlDirty: true,
    });
  });

  it("does not seed fresh threads with a stored manual model before models load", async () => {
    globalThis.localStorage.setItem(
      "aomi_model_selection",
      JSON.stringify({ mode: "manual", model: "old-model" }),
    );

    const models = createDeferred<string[]>();
    const threadMetadata = createThreadMetadata();
    const setModel = vi.fn(async () => ({}));
    const { getControl } = renderControlContext(
      {
        getModels: vi.fn(() => models.promise),
        setModel,
      },
      threadMetadata,
    );

    expect(getControl().getPreferredThreadControl()).toMatchObject({
      model: null,
      modelMode: "auto",
      controlDirty: false,
    });

    expect(setModel).not.toHaveBeenCalled();
    expect(threadMetadata.get("session-1")?.control).toMatchObject({
      model: null,
      modelMode: "auto",
      controlDirty: false,
    });

    await act(async () => {
      models.resolve(["gpt-4o-mini", "gpt-5"]);
      await models.promise;
    });

    await waitFor(() => {
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model: "gpt-4o-mini",
        modelMode: "auto",
        controlDirty: true,
      });
    });
  });

  it("can switch back to auto mode after a manual model selection", async () => {
    const threadMetadata = createThreadMetadata();
    const { getControl } = renderControlContext(
      {
        getModels: vi.fn(async () => ["gpt-4o-mini", "gpt-5"]),
      },
      threadMetadata,
    );

    await waitFor(() => {
      expect(getControl().state.availableModels).toContain("gpt-4o-mini");
    });

    await act(async () => {
      await getControl().onModelSelect("gpt-5", { mode: "manual" });
      await getControl().onModelSelect("gpt-4o-mini", { mode: "auto" });
    });

    expect(threadMetadata.get("session-1")?.control).toMatchObject({
      model: "gpt-4o-mini",
      modelMode: "auto",
      controlDirty: true,
    });
    expect(
      JSON.parse(
        createScopedStorage({ backendUrl: "" }).get("modelSelection")!,
      ),
    ).toMatchObject({ mode: "auto", model: null });
  });

  it("updates auto threads when a newly available model becomes preferred", async () => {
    const threadMetadata = createThreadMetadata();
    const getModels = vi
      .fn<() => Promise<string[]>>()
      .mockResolvedValueOnce(["gpt-4o", "gpt-4o-mini"])
      .mockResolvedValueOnce([
        "claude-opus-4.6",
        "claude-4.5-haiku",
        "gpt-4o",
        "gpt-4o-mini",
      ]);

    const { getControl } = renderControlContext({ getModels }, threadMetadata);

    await waitFor(() => {
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model: "gpt-4o-mini",
        modelMode: "auto",
        controlDirty: true,
      });
    });

    await act(async () => {
      await getControl().getAvailableModels();
    });

    await waitFor(() => {
      expect(threadMetadata.get("session-1")?.control).toMatchObject({
        model: "claude-opus-4.6",
        modelMode: "auto",
        controlDirty: true,
      });
    });
  });

  it("keeps model selection dirty when the agent changes before send", async () => {
    const threadMetadata = createThreadMetadata();
    const setModel = vi.fn(async () => ({}));
    const { getControl } = renderControlContext(
      {
        getAgents: vi.fn(async () => [{ name: "default" }, { name: "docs" }]),
        getModels: vi.fn(async () => ["gpt-4o-mini", "gpt-5"]),
        setModel,
      },
      threadMetadata,
    );

    await waitFor(() => {
      expect(getControl().state.availableModels).toContain("gpt-5");
    });

    await act(async () => {
      await getControl().onModelSelect("gpt-5", {
        mode: "manual",
      });
    });

    expect(setModel).not.toHaveBeenCalled();

    await act(async () => {
      getControl().onAgentSelect("docs");
    });

    expect(threadMetadata.get("session-1")?.control).toMatchObject({
      model: "gpt-5",
      agent: "docs",
      controlDirty: true,
    });
  });

  it("defaults fresh threads to aomi/main and names a picked agent", () => {
    const threadMetadata = createThreadMetadata();
    const { getControl } = renderControlContext({}, threadMetadata);

    expect(getControl().getCurrentThreadTarget()).toEqual({});

    act(() => {
      getControl().onAgentTargetSelect({ agent: "publisher/agent" });
    });
    expect(getControl().getCurrentThreadTarget()).toEqual({
      agent: "publisher/agent",
    });

    act(() => {
      getControl().onAgentTargetSelect({});
    });
    expect(threadMetadata.get("session-1")?.control.agent).toBeNull();
    expect(getControl().getCurrentThreadTarget()).toEqual({});
  });

  it("drops a mode saved by an older session without naming an agent", () => {
    localStorage.setItem("aomi_agent_mode", "direct");
    const threadMetadata = createThreadMetadata();
    const { getControl } = renderControlContext({}, threadMetadata);

    expect(localStorage.getItem("aomi_agent_mode")).toBeNull();
    expect(createScopedStorage({ backendUrl: "" }).get("agentMode")).toBeNull();
    expect(getControl().getPreferredThreadControl().agent).toBeNull();
    expect(getControl().getCurrentThreadTarget()).toEqual({});
  });
});
