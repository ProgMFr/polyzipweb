import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

// Stylesheet contracts only: these do not claim browser/pixel verification.
const css = postcss.parse(readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8"));

describe("terminal motion fallbacks", () => {
  it("reveals the actual current stage for the saved reduced-motion preference", () => {
    let revealed = false;
    let disabled = false;
    css.walkRules((rule) => {
      if (rule.selectors.includes('html[data-reduce-motion="true"] .terminal-typing')) {
        rule.walkDecls("clip-path", (decl) => { revealed ||= decl.value === "none"; });
      }
      if (rule.selectors.includes('html[data-reduce-motion="true"] *')) {
        rule.walkDecls("animation", (decl) => { disabled ||= decl.value === "none" && !!decl.important; });
      }
    });
    expect(revealed).toBe(true);
    expect(disabled).toBe(true);
  });

  it("reveals the actual current stage and disables animation for OS reduced motion", () => {
    let revealed = false;
    let disabled = false;
    css.walkAtRules("media", (media) => {
      if (media.params !== "(prefers-reduced-motion: reduce)") return;
      media.walkRules((rule) => {
        if (rule.selectors.includes(".terminal-typing")) {
          rule.walkDecls("clip-path", (decl) => { revealed ||= decl.value === "none"; });
        }
        if (rule.selectors.includes("*")) {
          rule.walkDecls("animation", (decl) => { disabled ||= decl.value === "none" && !!decl.important; });
        }
      });
    });
    expect(revealed).toBe(true);
    expect(disabled).toBe(true);
  });
});
