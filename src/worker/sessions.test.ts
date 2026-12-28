import { describe, expect, it } from "vitest";

import { describeUserAgent } from "./sessions";

describe("describeUserAgent", () => {
  it("formats browser and OS combinations", () => {
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
      ),
    ).toBe("Chrome on macOS");
    expect(
      describeUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0",
      ),
    ).toBe("Firefox on Windows");
    expect(describeUserAgent(null)).toBe("Unknown browser");
  });
});
