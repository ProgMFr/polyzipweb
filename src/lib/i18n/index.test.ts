import { describe, expect, it } from "vitest";

import {
  createTranslator,
  dictionaries,
  formatFileSize,
  getTextDirection,
  translate,
} from "./index";

describe("i18n helpers", () => {
  it("keeps English and Arabic dictionaries in parity", () => {
    expect(Object.keys(dictionaries.ar).sort()).toEqual(Object.keys(dictionaries.en).sort());
  });

  it("translates, interpolates, and safely exposes unknown keys", () => {
    expect(translate("ar", "settings.title")).toBe("الإعدادات");
    expect(translate("en", "password.strength.label", { strength: "Strong" })).toBe(
      "Password strength: Strong",
    );
    expect(createTranslator("en")("feature.key.added.later")).toBe("feature.key.added.later");
  });

  it("provides locale direction and localized file units", () => {
    expect(getTextDirection("ar")).toBe("rtl");
    expect(getTextDirection("en")).toBe("ltr");
    expect(formatFileSize("en", 1024)).toBe("1 KB");
    expect(formatFileSize("ar", 1024)).toContain("ك.ب");
  });
});
