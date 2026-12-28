import { describe, expect, it } from "vitest";

import { parseReturnTo } from "./return-to";

describe("parseReturnTo", () => {
  it("keeps relative same-origin paths including query and hash", () => {
    expect(parseReturnTo("/app")).toBe("/app");
    expect(parseReturnTo("/app/settings?tab=sessions#top")).toBe(
      "/app/settings?tab=sessions#top",
    );
  });

  it("rejects non-strings, empty values, and off-origin URLs", () => {
    expect(parseReturnTo(undefined)).toBeUndefined();
    expect(parseReturnTo(123)).toBeUndefined();
    expect(parseReturnTo("")).toBeUndefined();
    expect(parseReturnTo("https://evil.example/app")).toBeUndefined();
    expect(parseReturnTo("//evil.example/app")).toBeUndefined();
    expect(parseReturnTo("/\\evil.example/app")).toBeUndefined();
    expect(parseReturnTo("/\t/evil.example/app")).toBeUndefined();
  });
});
