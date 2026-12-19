import type { PageMeta, PageQuery } from "@/lib/api/types";
export async function allStatementPages<R extends { pagination?: PageMeta }, K extends string>(fetchPage: (params: PageQuery) => Promise<R>, key: K): Promise<R> {
  let result: R | undefined;
  const rows: unknown[] = [];
  let offset = 0;
  for (;;) {
    const page = await fetchPage({ limit: 200, offset });
    const items = (page as Record<string, unknown>)[key] as unknown[];
    rows.push(...items);
    result = page;
    if (!page.pagination?.has_more) break;
    if (!items.length) throw new Error("Incomplete statement response");
    offset += items.length;
  }
  return { ...result, [key]: rows };
}
