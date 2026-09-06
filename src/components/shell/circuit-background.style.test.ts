import { readFileSync } from "node:fs";
import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const cssSource = readFileSync(
  new URL("./circuit-background.module.css", import.meta.url),
  "utf8",
);
const css = postcss.parse(cssSource);

function declarationsFor(selector: string) {
  const declarations: Record<string, string> = {};
  css.walkRules((rule: Rule) => {
    if (rule.parent?.type !== "root" || !rule.selectors.includes(selector)) return;
    rule.walkDecls((declaration) => {
      declarations[declaration.prop] = declaration.value;
    });
  });
  return declarations;
}

describe("automatic circuit styling", () => {
  it("animates lightweight current dashes along subdued vector traces", () => {
    const background = declarationsFor(".background");
    const trace = declarationsFor(".traces path");
    const signal = declarationsFor(".signals path");

    expect(background.contain).toBe("strict");
    expect(trace.stroke).toContain("/ 19%");
    expect(signal.animation).toContain("electric-current");
    expect(signal["stroke-dasharray"]).toBe(".012 .012 .035 .941");
    expect(signal["vector-effect"]).toBe("non-scaling-stroke");
    expect(cssSource).not.toContain("url(");
    expect(cssSource).not.toContain("pointer-active");
  });
});
