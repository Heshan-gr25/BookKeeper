import { expect, it } from "vitest";
import { mapApiRoleToUserRole, roleNavigation } from "../features/workspace/dashboard-config";

it.each([
  ["product_owner", true], ["firm_admin", true],
  ["business_owner", true], ["branch_admin", true],
  ["accountant", false], ["cashier", false],
  ["salesperson", false], ["viewer", false],
] as const)("restricts audit navigation for %s", (apiRole, allowed) => {
  const role = mapApiRoleToUserRole(apiRole);
  const pages = roleNavigation[role].flatMap(section => section.items.map(item => item.label));
  expect(pages.includes("Audit log")).toBe(allowed);
});
