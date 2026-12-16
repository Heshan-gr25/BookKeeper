import type { AuthTenant } from "./api/types";

export function assignmentLevel(role: string) {
  switch (role) {
    case "firm_admin": return "firm";
    case "business_owner": return "business";
    case "branch_admin":
    case "accountant":
    case "cashier":
    case "salesperson":
    case "viewer": return "branch";
    default: return "owner";
  }
}

export function assignmentOptions(tenants: AuthTenant[], role?: string) {
  const byId = new Map(tenants.map(t => [t.id, t]));
  return tenants.flatMap(t => {
    if (t.type === "owner" || (role && t.type !== assignmentLevel(role))) return [];
    const names = [t.name];
    let node: AuthTenant | undefined = t;
    while (node && names.length <= 3) {
      if (role && node.status !== "active") return [];
      if (node.type === "firm") break;
      node = byId.get(node.parent_id ?? "");
      if (node) names.unshift(node.name);
    }
    return [{ value: t.id, label: names.join(" / "), description: t.type }];
  });
}
