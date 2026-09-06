// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TerminalStatusProvider, useTerminalStatusValue } from "@/context/terminal-status-context";
import { type OperationRecord, WorkspaceProvider, useWorkspace } from "@/context/workspace-context";

import { SettingsScreen } from "./settings-screen";

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-reduce-motion");
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

const sessionRecords: OperationRecord[] = Array.from({ length: 6 }, (_, index) => ({
  id: `test-operation-${index}`,
  kind: (["create", "extract", "export"] as const)[index % 3],
  status: (["completed", "failed", "cancelled"] as const)[index % 3],
  fileName: index === 5 ? "أرشيف-notes.zip" : `fixture-${index}.zip`,
  timestamp: Date.UTC(2026, 0, 1, 10, index),
}));

function SessionHistoryControls() {
  const { addHistory } = useWorkspace();
  return (
    <button type="button" onClick={() => sessionRecords.forEach(addHistory)}>
      Add test session history
    </button>
  );
}

function TerminalStatusProbe() {
  const status = useTerminalStatusValue();
  return <output aria-label="Terminal context">{status.state}: {status.detail}</output>;
}

async function renderSettings(withHistoryControls = false) {
  render(
    <WorkspaceProvider>
      {withHistoryControls ? <SessionHistoryControls /> : null}
      <SettingsScreen />
    </WorkspaceProvider>,
  );
  await screen.findByRole("radiogroup", { name: "Language" });
}

describe("Settings accessibility and truthful preferences", () => {
  it("keeps each desktop panel named and keyboard focusable, including a populated history", async () => {
    await renderSettings(true);
    expect(screen.queryByText(/Hero Patterns/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add test session history" }));
    for (const name of ["Preferences", "Security and privacy", "Recent operations"]) {
      const pane = screen.getByRole("region", { name });
      expect(pane).toHaveAttribute("tabindex", "0");
      pane.focus();
      expect(pane).toHaveFocus();
    }
    expect(screen.getByRole("region", { name: "Recent operations" }))
      .toContainElement(screen.getByRole("list", { name: "Recent operations" }));
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    expect(screen.getByRole("region", { name: "التفضيلات" })).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("region", { name: "العمليات الأخيرة" })).toHaveAttribute("tabindex", "0");
  });

  it("uses real same-name radio inputs so the browser provides radio keyboard navigation", async () => {
    await renderSettings();
    const group = screen.getByRole("radiogroup", { name: "Language" });
    const english = within(group).getByRole("radio", { name: "English" }) as HTMLInputElement;
    const arabic = within(group).getByRole("radio", { name: "Arabic" }) as HTMLInputElement;
    expect(english.tagName).toBe("INPUT");
    expect(arabic.tagName).toBe("INPUT");
    expect(english.type).toBe("radio");
    expect(arabic.type).toBe("radio");
    expect(english.name).not.toBe("");
    expect(english.name).toBe(arabic.name);
    expect(english).toBeChecked();
    expect(arabic).not.toBeChecked();
    expect(english.closest("label")).toHaveTextContent("English");
    expect(arabic.closest("label")).toHaveTextContent("العربية");
  });

  it("changes the locale, checked radio, direction, and persisted preference together", async () => {
    await renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    expect(screen.getByRole("radio", { name: "العربية" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "الإنجليزية" })).not.toBeChecked();
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    await waitFor(() => expect(localStorage.getItem("polyzip.locale")).toBe("ar"));

    fireEvent.click(screen.getByRole("radio", { name: "الإنجليزية" }));
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
    expect(document.documentElement).toHaveAttribute("dir", "ltr");
  });

  it("keeps terminal marks decorative while native inputs remain the only focus targets", async () => {
    await renderSettings();
    const english = screen.getByRole("radio", { name: "English" });
    const arabic = screen.getByRole("radio", { name: "Arabic" });
    const englishLabel = english.closest("label")!;
    const arabicLabel = arabic.closest("label")!;
    const englishMark = within(englishLabel).getByText("[x]");
    expect(englishMark).toHaveAttribute("aria-hidden", "true");
    expect(englishMark).not.toHaveAttribute("tabindex");
    expect(within(arabicLabel).getByText("[ ]")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(arabicLabel);
    expect(arabic).toBeChecked();
    expect(within(arabicLabel).getByText("[x]")).toHaveAttribute("aria-hidden", "true");
    expect(within(englishLabel).getByText("[ ]")).toBeInTheDocument();
    arabic.focus();
    expect(arabic).toHaveFocus();
    expect(arabic).toHaveAccessibleName("العربية");
  });

  it("has a named, described motion switch that changes and persists its state", async () => {
    await renderSettings();
    const motionSwitch = screen.getByRole("switch", { name: "Reduce motion" });
    expect(motionSwitch.tagName).toBe("INPUT");
    expect(motionSwitch).toHaveAttribute("type", "checkbox");
    expect(motionSwitch.closest("label")).toHaveTextContent("Reduce motion");
    expect(motionSwitch).toHaveAccessibleDescription("Keep the circuit background static and disable terminal typing, blinking, and tab text scrambling.");
    expect(motionSwitch).toHaveAttribute("aria-checked", "false");
    const motionLabel = motionSwitch.closest("label")!;
    expect(within(motionLabel).getByText("[ ]")).toHaveAttribute("aria-hidden", "true");
    fireEvent.click(motionLabel);
    expect(motionSwitch).toHaveAttribute("aria-checked", "true");
    expect(within(motionLabel).getByText("[x]")).toHaveAttribute("aria-hidden", "true");
    expect(document.documentElement).toHaveAttribute("data-reduce-motion", "true");
    await waitFor(() => expect(localStorage.getItem("polyzip.reduceMotion")).toBe("true"));
    fireEvent.click(motionSwitch);
    expect(motionSwitch).toHaveAttribute("aria-checked", "false");
    expect(document.documentElement).not.toHaveAttribute("data-reduce-motion");
  });

  it("disables unimplemented cleanup, explains the limitation, and preserves the saved preference", async () => {
    localStorage.setItem("polyzip.cleanupSchedule", "oneWeek");
    await renderSettings();
    const schedule = screen.getByRole("combobox", { name: "Temporary work-file cleanup — inactive" });
    expect(schedule).toBeDisabled();
    await waitFor(() => expect(schedule).toHaveValue("oneWeek"));
    expect(schedule).toHaveAccessibleDescription(
      "Automatic cleanup is not implemented. Your saved preference has no effect on files in this version.",
    );
    fireEvent.click(screen.getByRole("switch", { name: "Reduce motion" }));
    expect(localStorage.getItem("polyzip.cleanupSchedule")).toBe("oneWeek");
  });

  it("also explains inactive cleanup in Arabic", async () => {
    await renderSettings();
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    const schedule = screen.getByRole("combobox", { name: "تنظيف ملفات العمل المؤقتة — غير مفعّل" });
    expect(schedule).toBeDisabled();
    expect(schedule).toHaveAccessibleDescription(
      "التنظيف التلقائي غير متاح بعد. تفضيلك المحفوظ لا يؤثر على الملفات في هذا الإصدار.",
    );
  });

  it("shows an honest empty history without fabricated rows or a clear action", async () => {
    await renderSettings();
    expect(screen.getByText("No operations in this session.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Recent operations" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear recent operation history" })).not.toBeInTheDocument();
  });

  it("renders the five most recent real session records and clears them", async () => {
    await renderSettings(true);
    fireEvent.click(screen.getByRole("button", { name: "Add test session history" }));
    const list = screen.getByRole("list", { name: "Recent operations" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Exported");
    expect(rows[0]).toHaveTextContent("Cancelled");
    expect(rows[0]).toHaveTextContent("أرشيف-notes.zip");
    expect(rows[0].querySelector("time")).toHaveAttribute("dateTime", "2026-01-01T10:05:00.000Z");
    expect(within(list).queryByText("fixture-0.zip")).not.toBeInTheDocument();
    expect(within(list).getByText("fixture-1.zip")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear recent operation history" }));
    expect(screen.getByText("No operations in this session.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Recent operations" })).not.toBeInTheDocument();
  });

  it("keeps mixed-script filenames isolated and history actions localized in RTL", async () => {
    await renderSettings(true);
    fireEvent.click(screen.getByRole("button", { name: "Add test session history" }));
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    const list = screen.getByRole("list", { name: "العمليات الأخيرة" });
    const filename = within(list).getByText("أرشيف-notes.zip");
    expect(filename.tagName).toBe("BDI");
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("تصدير");
    fireEvent.click(screen.getByRole("button", { name: "مسح سجل العمليات الأخيرة" }));
    expect(screen.getByText("لا توجد عمليات في هذه الجلسة.")).toBeInTheDocument();
  });

  it("publishes a truthful localized ready state to the terminal footer", async () => {
    render(
      <WorkspaceProvider>
        <TerminalStatusProvider>
          <SettingsScreen />
          <TerminalStatusProbe />
        </TerminalStatusProvider>
      </WorkspaceProvider>,
    );
    await screen.findByRole("radiogroup", { name: "Language" });
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Terminal context" })).toHaveTextContent("ready: Session preferences");
    });
    fireEvent.click(screen.getByRole("radio", { name: "Arabic" }));
    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Terminal context" })).toHaveTextContent("ready: تفضيلات الجلسة");
    });
  });
});
