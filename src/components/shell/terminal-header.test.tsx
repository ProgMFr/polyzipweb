// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { usePathname } from "next/navigation";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/context/workspace-context";

import { TerminalHeader } from "./terminal-header";

vi.mock("next/navigation", () => ({ usePathname: vi.fn() }));
vi.mock("next/link", () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} />,
}));
vi.mock("next/image", () => ({
  default: ({ alt, src, width, height }: { alt: string; src: string; width: number; height: number }) => (
    // eslint-disable-next-line @next/next/no-img-element -- Unit-test stand-in for next/image; no network/image behavior under test.
    <img alt={alt} src={src} width={width} height={height} />
  ),
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
  vi.mocked(usePathname).mockReturnValue("/create");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("data-reduce-motion");
});

async function renderHeader() {
  render(<WorkspaceProvider><TerminalHeader /></WorkspaceProvider>);
  return screen.findByRole("navigation", { name: "Primary navigation" });
}

describe("terminal header navigation", () => {
  it.each([
    ["/create", "Create"],
    ["/extract/", "Extract"],
    ["/extract/details", "Extract"],
    ["/text-vault", "Hidden text"],
    ["/settings", "Settings"],
  ])("marks only the actual route active for %s", async (pathname, label) => {
    vi.mocked(usePathname).mockReturnValue(pathname);
    const nav = await renderHeader();
    const active = within(nav).getByRole("link", { name: label });
    expect(active).toHaveAttribute("aria-current", "page");
    expect(within(nav).getAllByRole("link")).toHaveLength(4);
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(active).toHaveAccessibleName(label);
  });

  it("does not activate a route for a similarly prefixed path", async () => {
    vi.mocked(usePathname).mockReturnValue("/extract-not-a-child");
    const nav = await renderHeader();
    expect(nav.querySelector('[aria-current="page"]')).toBeNull();
  });

  it("keeps bracket decoration out of link names and exposes actual route hrefs", async () => {
    const nav = await renderHeader();
    for (const [label, href] of [
      ["Create", "/create"], ["Extract", "/extract"],
      ["Hidden text", "/text-vault"], ["Settings", "/settings"],
    ]) {
      expect(within(nav).getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
    const brand = screen.getByRole("link", { name: "PolyZip" });
    expect(brand).toHaveAttribute("href", "/");
    expect(brand.querySelector("img")).toHaveAttribute("alt", "");
    expect(brand.querySelector("img")).toHaveAttribute("src", "/brand/polyzip-logo-nightwire.png");
  });

  it("presents the developer name as an accessible code signature", async () => {
    await renderHeader();
    const credit = screen.getByLabelText("Muhamed Farqad, Developer");

    expect(credit).toHaveTextContent("Muhamed Farqad");
    expect(credit).not.toHaveTextContent("Developer");
    expect(credit.querySelector(".scramble-label__output")).toHaveTextContent("Muhamed Farqad");
  });

  it("changes language, pressed states, navigation labels, direction and saved preference", async () => {
    await renderHeader();
    const group = screen.getByRole("group", { name: "Language" });
    const english = within(group).getByRole("button", { name: "EN" });
    const arabic = within(group).getByRole("button", { name: "العربية" });
    expect(english).toHaveAttribute("aria-pressed", "true");
    expect(arabic).toHaveAttribute("aria-pressed", "false");
    expect(english).toHaveAttribute("lang", "en");
    expect(arabic).toHaveAttribute("lang", "ar");
    fireEvent.click(arabic);
    expect(english).toHaveAttribute("aria-pressed", "false");
    expect(arabic).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("navigation", { name: "التنقل الرئيسي" })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    await waitFor(() => expect(localStorage.getItem("polyzip.locale")).toBe("ar"));
    fireEvent.click(english);
    expect(screen.getByRole("navigation", { name: "Primary navigation" })).toBeInTheDocument();
    expect(english).toHaveAttribute("aria-pressed", "true");
    expect(arabic).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement).toHaveAttribute("dir", "ltr");
  });
});
