import { describe, expect, it } from "vitest";

import { formatBytes } from "./formatters";

describe("binary byte labels", () => {
  it.each([
    [0, "0 B"], [-1, "0 B"], [Number.NaN, "0 B"], [512, "512 B"],
    [1024, "1 KiB"], [24 * 1024, "24 KiB"], [280 * 1024, "280 KiB"],
    [64 * 1024 ** 2, "64 MiB"], [Math.round(1.2 * 1024 ** 2), "1.2 MiB"],
  ])("formats %s as %s", (bytes, expected) => {
    expect(formatBytes(bytes as number)).toBe(expected);
  });
});
