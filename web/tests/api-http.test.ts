import { describe, expect, it } from "vitest";
import { buildPageQuery } from "../lib/api/http";

describe("buildPageQuery", () => {
  it("returns empty string when params are omitted", () => {
    expect(buildPageQuery()).toBe("");
    expect(buildPageQuery({})).toBe("");
  });

  it("serializes pagination, search, and status query params", () => {
    const qs = buildPageQuery({
      limit: 25,
      offset: 50,
      search: "  invoice  ",
      status: "posted",
    });
    expect(qs).toBe("?limit=25&offset=50&search=invoice&status=posted");
  });
});
