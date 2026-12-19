import { expect, it } from "vitest";
import { canUseAction, getPageActions, mapApiRoleToUserRole, roleNavigation } from "../features/workspace/dashboard-config";

it("limits business owners to business operations", () => {
  const role = mapApiRoleToUserRole("business_owner");
  expect(role).toBe("Business Owner");
  const pages = roleNavigation[role].flatMap(section => section.items.map(item => item.label));
  expect(pages).toEqual(["Dashboard", "Branches", "Users", "Approval queue", "Reports", "Audit log", "Announcements", "Business settings"]);
  expect(canUseAction(role, "branch-create")).toBe(true);
  expect(canUseAction(role, "business-create")).toBe(false);
  expect(canUseAction(role, "subscription-payment")).toBe(false);
  expect(getPageActions("Users", role)).toEqual([]);
  expect(canUseAction(mapApiRoleToUserRole("firm_admin"), "subscription-payment")).toBe(true);
});

const accessCases = [
  ["product_owner", "Product Owner", true, true],
  ["firm_admin", "Firm Administrator", true, true],
  ["business_owner", "Business Owner", false, true],
  ["branch_admin", "Branch Admin", false, true],
  ["accountant", "Accountant", false, false],
  ["cashier", "Cashier", false, false],
  ["salesperson", "Salesperson", false, false],
  ["viewer", "Viewer", false, false],
] as const;

it.each(accessCases)("checks management navigation for %s", (apiRole, label, billing, users) => {
  const role = mapApiRoleToUserRole(apiRole);
  expect(role).toBe(label);
  const pages = roleNavigation[role].flatMap(group => group.items.map(item => item.label));
  expect(pages.includes("Subscriptions")).toBe(billing);
  expect(pages.includes("Businesses")).toBe(billing);
  expect(pages.includes("Users") || pages.includes("System users")).toBe(users);
});
