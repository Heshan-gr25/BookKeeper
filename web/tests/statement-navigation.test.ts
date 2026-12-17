import { describe, expect, it } from "vitest";
import { getStatementTab, isWorkspaceHrefActive } from "../features/workspace/navigation-state";

describe("statement navigation", () => {
  it.each(["customers", "suppliers"])("selects only the %s link", (tab) => {
    const params = new URLSearchParams({ tab });
    expect(getStatementTab(params)).toBe(tab);
    const active = ["customers", "suppliers"].filter((candidate) =>
      isWorkspaceHrefActive(`/statements?tab=${candidate}`, "/statements", params),
    );
    expect(active).toEqual([tab]);
  });
  it("uses customer statements for omitted or unknown tabs", () => {
    for (const query of ["", "tab=unknown"]) {
      const params = new URLSearchParams(query);
      expect(getStatementTab(params)).toBe("customers");
      expect(isWorkspaceHrefActive("/statements?tab=customers", "/statements", params)).toBe(true);
      expect(isWorkspaceHrefActive("/statements?tab=suppliers", "/statements", params)).toBe(false);
    }
  });
  it("follows query-only navigation and browser history without stale selection", () => {
    const params = new URLSearchParams("tab=customers");
    params.set("tab", "suppliers");
    expect(getStatementTab(params)).toBe("suppliers");
    expect(isWorkspaceHrefActive("/statements?tab=customers", "/statements", params)).toBe(false);
    params.set("tab", "customers");
    expect(getStatementTab(params)).toBe("customers");
  });
  it("preserves book links, legacy dashboard pages, and nested routes", () => {
    expect(isWorkspaceHrefActive("/transactions?book=bank", "/transactions", new URLSearchParams("book=bank"))).toBe(true);
    expect(isWorkspaceHrefActive("/transactions?book=cash", "/transactions", new URLSearchParams("book=bank"))).toBe(false);
    expect(isWorkspaceHrefActive("/?page=Users", "/", new URLSearchParams("page=Users"))).toBe(true);
    expect(isWorkspaceHrefActive("/", "/", new URLSearchParams("page=Users"))).toBe(false);
    expect(isWorkspaceHrefActive("/invoices", "/invoices/new", new URLSearchParams())).toBe(true);
    expect(isWorkspaceHrefActive("/invoices", "/invoices-old", new URLSearchParams())).toBe(false);
  });
});
