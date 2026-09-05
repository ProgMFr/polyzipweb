import { readFileSync } from "node:fs";
import postcss, { type Rule } from "postcss";
import { describe, expect, it } from "vitest";

const css = postcss.parse(
  readFileSync(new URL("./circuit-background.module.css", import.meta.url), "utf8"),
);

function declarationsFor(selector: string) {
  const declarations: Record<string, string> = {};
  css.walkRules((rule: Rule) => {
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls((declaration) => {
      declarations[declaration.prop] = declaration.value;
    });
  });
  return declarations;
}

describe("circuit pointer light styling", () => {
  it("uses a low-intensity ring with a clear reading area under the cursor", () => {
    const pointer = declarationsFor('.background[data-pointer-active="true"] .pulse:first-child');
    const contrastCore = declarationsFor(".background::after");
    const activeCore = declarationsFor('.background[data-pointer-active="true"]::after');

    expect(Number(pointer.opacity)).toBeLessThanOrEqual(0.45);
    expect(pointer["mask-image"]).toContain("transparent 0 24%");
    expect(pointer["mask-image"]).toContain("#000 52%");
    expect(pointer.animation).toBe("none");
    expect(contrastCore).toMatchObject({ width: "184px", height: "184px", opacity: "0" });
    expect(contrastCore.background).toContain("rgb(4 9 13 / 88%)");
    expect(activeCore.opacity).toBe("1");
  });
});
