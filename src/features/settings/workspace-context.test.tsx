/** @vitest-environment jsdom */

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { WorkspaceProvider, useWorkspace } from "@/context/workspace-context";

function wrapper({ children }: PropsWithChildren) {
  return <WorkspaceProvider>{children}</WorkspaceProvider>;
}

describe("WorkspaceProvider", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "";
    document.documentElement.dir = "";
    delete document.documentElement.dataset.reduceMotion;
  });

  afterEach(() => cleanup());

  it("defaults to English and synchronizes document preferences", async () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });

    await waitFor(() => {
      expect(result.current.locale).toBe("en");
      expect(document.documentElement.lang).toBe("en");
      expect(document.documentElement.dir).toBe("ltr");
    });

    act(() => {
      result.current.setLocale("ar");
      result.current.setReduceMotion(true);
      result.current.setCleanupSchedule("oneWeek");
    });

    await waitFor(() => {
      expect(document.documentElement.lang).toBe("ar");
      expect(document.documentElement.dir).toBe("rtl");
      expect(document.documentElement.dataset.reduceMotion).toBe("true");
      expect(window.localStorage.getItem("polyzip.locale")).toBe("ar");
      expect(window.localStorage.getItem("polyzip.reduceMotion")).toBe("true");
      expect(window.localStorage.getItem("polyzip.cleanupSchedule")).toBe("oneWeek");
    });
  });

  it("keeps only the latest twenty operation records in memory", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });

    act(() => {
      for (let index = 0; index < 24; index += 1) {
        result.current.addHistory({
          kind: "create",
          status: "completed",
          fileName: `vault-${index}.png`,
          timestamp: index,
        });
      }
    });

    expect(result.current.history).toHaveLength(20);
    expect(result.current.history[0].fileName).toBe("vault-23.png");
    expect(result.current.history.at(-1)?.fileName).toBe("vault-4.png");

    act(() => result.current.clearHistory());
    expect(result.current.history).toEqual([]);
    expect(window.localStorage.getItem("polyzip.history")).toBeNull();
  });
});
