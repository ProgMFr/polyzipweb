// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/context/workspace-context";

import { MobileNavigation } from "./mobile-navigation";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));
vi.mock("next/link", () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
  vi.mocked(usePathname).mockReturnValue("/text-vault");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

describe("mobile task navigation", () => {
  it("exposes four labeled destinations and marks the current task", async () => {
    render(<WorkspaceProvider><MobileNavigation /></WorkspaceProvider>);
    const nav = await screen.findByRole("navigation", { name: "Primary navigation" });
    const links = within(nav).getAllByRole("link");

    expect(links).toHaveLength(4);
    expect(within(nav).getByRole("link", { name: "Create" })).toHaveAttribute("href", "/create");
    expect(within(nav).getByRole("link", { name: "Extract" })).toHaveAttribute("href", "/extract");
    expect(within(nav).getByRole("link", { name: "Hidden text" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
  });
});
