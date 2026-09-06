// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TerminalStatusProvider } from "@/context/terminal-status-context";
import { WorkspaceProvider } from "@/context/workspace-context";

import { IntroScreen } from "./intro-screen";

vi.mock("next/link", () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

function view() {
  return render(
    <WorkspaceProvider>
      <TerminalStatusProvider><IntroScreen /></TerminalStatusProvider>
    </WorkspaceProvider>,
  );
}

describe("PolyZip introduction", () => {
  it("explains the complete workflow with direct actions and only factual limits", async () => {
    view();
    expect(await screen.findByRole("heading", { level: 1, name: "Hide files in plain sight. Keep the key." })).toBeInTheDocument();
    const guide = screen.getByRole("list", { name: "Pack. Send. Unlock." });
    expect(within(guide).getAllByRole("listitem")).toHaveLength(3);
    expect(guide).toHaveTextContent("Pick a cover");
    expect(guide).toHaveTextContent("send it as a file or document");
    expect(guide).toHaveTextContent("check the list");
    expect(screen.getByText(/500 MiB/)).toBeInTheDocument();
    expect(screen.getByText(/No password recovery/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Build a vault" })).toHaveAttribute("href", "/create");
    expect(screen.getByRole("link", { name: "Open a vault" })).toHaveAttribute("href", "/extract");
    expect(screen.getByRole("link", { name: "Open Hidden text" })).toHaveAttribute("href", "/text-vault");
  });

  it("switches every intro instruction to Arabic", async () => {
    localStorage.setItem("polyzip.locale", "ar");
    view();
    expect(await screen.findByRole("heading", { level: 1, name: "أخفِ ملفاتك على مرأى الجميع. واحتفظ بالمفتاح." })).toBeInTheDocument();
    expect(screen.getByText(/لا تُرفع الملفات أو كلمات المرور/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "إنشاء خزنة" })).toHaveAttribute("href", "/create");
    expect(screen.getByText(/أرسل كلمة المرور بطريقة أخرى/)).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement).toHaveAttribute("dir", "rtl"));
  });
});
