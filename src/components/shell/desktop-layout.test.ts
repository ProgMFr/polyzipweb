import { readFileSync } from "node:fs";
import postcss, { type AtRule, type Rule } from "postcss";
import { describe, expect, it } from "vitest";

// Source-level regression guards, not a replacement for real browser geometry.
// PostCSS is already part of Next's installed CSS toolchain.
const stylesheets = {
  shell: "../../app/globals.css",
  create: "../../features/create/create-vault-screen.module.css",
  extract: "../../features/extract/extract-vault-screen.module.css",
  text: "../../features/text-vault/text-vault-screen.module.css",
  settings: "../../features/settings/settings-screen.module.css",
  intro: "../../features/intro/intro-screen.module.css",
} as const;

function responsiveRule(file: keyof typeof stylesheets, selector: string, mediaQuery: string) {
  const css = postcss.parse(readFileSync(new URL(stylesheets[file], import.meta.url), "utf8"));
  const declarations: Record<string, string> = {};
  css.walkRules((rule: Rule) => {
    if (!rule.selectors.includes(selector)) return;
    const media = rule.parent as AtRule;
    if (media.type !== "atrule" || media.name !== "media") return;
    if (media.params !== mediaQuery) return;
    rule.walkDecls((declaration) => { declarations[declaration.prop] = declaration.value; });
  });
  return declarations;
}

function desktopRule(file: keyof typeof stylesheets, selector: string) {
  return responsiveRule(file, selector, "(min-width: 961px) and (min-height: 600px)");
}

describe("Desktop viewport layout contract", () => {
  it("allocates remaining height between auto-sized header/footer instead of subtracting fixed bars", () => {
    expect(desktopRule("shell", ".app-shell")).toMatchObject({
      display: "grid", "grid-template-rows": "auto minmax(0, 1fr) auto",
      "block-size": "100dvh", "min-height": "0",
    });
    expect(desktopRule("shell", ".workspace-content")["min-height"]).toBe("0");
    expect(desktopRule("shell", ".screen")).toMatchObject({ "min-height": "0", overflow: "auto" });
  });

  it.each([
    ["create", ".workspaceGrid", "1"],
    ["extract", ".screen > .workspace", "1 1 0%"],
    ["text", ".screen > .workspace", "1 1 0%"],
  ] as const)(
    "%s lets its workspace shrink rather than impose a desktop height floor",
    (file, selector, flex) => {
      expect(desktopRule(file, selector)).toMatchObject({
        flex, "min-height": "0", "grid-template-rows": "minmax(0, 1fr)",
      });
    },
  );

  it("bounds settings panels while retaining accessible overflow", () => {
    expect(desktopRule("settings", ".screen")).toMatchObject({
      "min-height": "0", "block-size": "100%",
      "grid-template-rows": "auto minmax(0, 1fr) minmax(0, 1fr) auto",
    });
    expect(desktopRule("settings", ".panel:global(.app-panel)")).toMatchObject({
      "min-height": "0", overflow: "auto",
    });
    expect(desktopRule("settings", ".historyStatus")["overflow-wrap"]).toBe("anywhere");
    expect(desktopRule("create", ".filesPanel:global(.app-panel)")["overflow"]).toBe("auto");
  });

  it("keeps the desktop text editor resizable only within a viewport-aware maximum", () => {
    expect(desktopRule("text", ".message")).toMatchObject({
      "min-height": "96px", "max-height": "min(28dvh, 320px)",
    });
  });

  it("adapts the introduction from laptop columns to a single mobile reading flow", () => {
    const css = postcss.parse(readFileSync(new URL(stylesheets.intro, import.meta.url), "utf8"));
    const hero = css.nodes.find((node): node is Rule =>
      node.type === "rule" && node.selectors.includes(".hero"),
    );
    expect(hero?.nodes.some((node) =>
      node.type === "decl" && node.prop === "grid-template-columns" && node.value.includes("1.45fr"),
    )).toBe(true);
    expect(responsiveRule("intro", ".hero", "(max-width: 900px)")["grid-template-columns"]).toBe("minmax(0, 1fr)");
    expect(responsiveRule("intro", ".primaryActions", "(max-width: 640px)")).toMatchObject({
      display: "grid", "grid-template-columns": "minmax(0, 1fr)",
    });
    expect(responsiveRule("intro", ".textRoute", "(max-width: 640px)")["flex-direction"]).toBe("column");
  });

  it("only locks viewport height inside the desktop width and height guard", () => {
    const css = postcss.parse(readFileSync(new URL(stylesheets.shell, import.meta.url), "utf8"));
    css.walkRules(".app-shell", (rule) => {
      rule.walkDecls(/^(height|block-size)$/, (declaration) => {
        const media = rule.parent as AtRule;
        expect(media.type).toBe("atrule");
        expect(media.params).toBe("(min-width: 961px) and (min-height: 600px)");
        expect(declaration.value).toBe("100dvh");
      });
    });
    expect(desktopRule("shell", "body")["font-size"]).toBe("clamp(16px, min(2dvh, 1.4vw), 20px)");
  });
});

describe("Mobile task-flow layout contract", () => {
  const phone = "(max-width: 700px)";

  it("replaces the desktop command strip with a fixed touch navigation", () => {
    expect(responsiveRule("shell", ".terminal-nav", phone)["display"]).toBe("none");
    expect(responsiveRule("shell", ".mobile-nav", phone)).toMatchObject({
      position: "fixed",
      display: "grid",
      "grid-template-columns": "repeat(4, minmax(0, 1fr))",
    });
    expect(responsiveRule("shell", ".terminal-key-help", phone)["display"]).toBe("none");
  });

  it("turns Create into staged controls and mobile file cards", () => {
    expect(responsiveRule("create", ".coverTypes", phone)).toMatchObject({
      display: "grid",
      "grid-template-columns": "repeat(2, minmax(0, 1fr))",
    });
    expect(responsiveRule("create", ".manifestPane", phone)["block-size"]).toBe("auto");
    expect(responsiveRule("create", ".manifest thead", phone)["display"]).toBe("none");
    expect(responsiveRule("create", '.manifest tr[data-active="true"] > td:not(.removeCell)', phone)).toMatchObject({
      color: "var(--background)",
      "font-weight": "600",
    });
    expect(responsiveRule("create", '.manifest tr[data-active="true"] > td:not(.removeCell)::before', phone).color).toBe("var(--background)");
  });

  it("progressively reveals Extract and moves the text action before output", () => {
    expect(responsiveRule("extract", '.entriesPanel[data-ready="false"]', phone)["display"]).toBe("none");
    expect(responsiveRule("extract", ".entryTable thead", phone)["display"]).toBe("none");
    expect(responsiveRule("text", ".workspace", phone)["display"]).toBe("contents");
    expect(responsiveRule("text", ".inputFrame legend", phone)["display"]).toBe("inline-flex");
    expect(responsiveRule("text", ".actionBar", phone)["order"]).toBe("2");
    expect(responsiveRule("text", ".outputPanel", phone)["order"]).toBe("3");
  });

  it("removes the inactive cleanup setting from the phone task flow", () => {
    expect(responsiveRule("settings", ".cleanupBlock", phone)["display"]).toBe("none");
  });
});
