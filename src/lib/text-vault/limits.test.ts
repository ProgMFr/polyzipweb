import { describe, expect, it } from "vitest";

import * as codec from "./codec";
import * as publicApi from "./index";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "./limits";

describe("lightweight Text Vault policy exports", () => {
  it("preserves both existing public entry points while sharing the UI-safe constants", () => {
    expect(MAX_TEXT_MESSAGE_BYTES).toBe(256 * 1024);
    expect(MAX_TEXT_CARRIER_CHARACTERS).toBe(2 * 1024 * 1024);
    for (const api of [codec, publicApi]) {
      expect(api.MAX_TEXT_MESSAGE_BYTES).toBe(MAX_TEXT_MESSAGE_BYTES);
      expect(api.MAX_TEXT_CARRIER_CHARACTERS).toBe(MAX_TEXT_CARRIER_CHARACTERS);
    }
  });
});
