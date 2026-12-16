import { expect, it } from "vitest";
import { assignmentOptions } from "../lib/assignment";

const tenants = [
  { id: "f", type: "firm", name: "Firm", status: "active" },
  { id: "b", type: "business", name: "Retail", status: "active", parent_id: "f" },
  { id: "r", type: "branch", name: "Central", status: "active", parent_id: "b" },
  { id: "s", type: "business", name: "Wholesale", status: "suspended", parent_id: "f" },
  { id: "t", type: "branch", name: "Central", status: "active", parent_id: "s" },
];

it.each([
  ["product_owner", []], ["firm_admin", ["f"]], ["business_owner", ["b"]],
  ["branch_admin", ["r"]], ["accountant", ["r"]], ["cashier", ["r"]],
  ["salesperson", ["r"]], ["viewer", ["r"]],
] as const)("limits %s assignment options", (role, expected) => {
  expect(assignmentOptions(tenants, role).map(option => option.value)).toEqual(expected);
});

it("distinguishes same-name branches and respects a branch-only workspace", () => {
  expect(assignmentOptions(tenants, "viewer")[0].label).toBe("Firm / Retail / Central");
  expect(assignmentOptions([tenants[2]], "viewer")[0].label).toBe("Central");
});
