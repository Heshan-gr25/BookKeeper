type QueryParams = Pick<URLSearchParams, "get">;
export type StatementTab = "customers" | "suppliers";

export function getStatementTab(params: QueryParams): StatementTab {
  return params.get("tab") === "suppliers" ? "suppliers" : "customers";
}

export function isWorkspaceHrefActive(href: string, pathname: string | null, params: QueryParams): boolean {
  const [path, query = ""] = href.split("?");
  const expected = new URLSearchParams(query);
  if (path === "/") return pathname === "/" && (params.get("page") || null) === expected.get("page");
  if (!pathname || (pathname !== path && !pathname.startsWith(`${path}/`))) return false;
  if (expected.has("tab") && path === "/statements") return getStatementTab(params) === expected.get("tab");
  for (const [key, value] of expected) if (params.get(key) !== value) return false;
  return true;
}
