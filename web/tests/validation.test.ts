import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  evaluatePasswordPolicy,
  generateCompliantPassword,
  journalEntrySchema,
  onboardFirmSchema,
  parseLkrToCents,
  resetPasswordSchema,
  strongPasswordSchema,
} from "../lib/validation/schemas";

describe("parseLkrToCents", () => {
  it("parses exact LKR decimal strings without floating-point drift", () => {
    expect(parseLkrToCents("100")).toBe(10000);
    expect(parseLkrToCents("19.99")).toBe(1999);
    expect(parseLkrToCents("0.1")).toBe(10);
    expect(parseLkrToCents("123456.78")).toBe(12345678);
  });

  it("rejects malformed or negative amounts", () => {
    expect(parseLkrToCents("-50.00")).toBeNull();
    expect(parseLkrToCents("12.345")).toBeNull();
    expect(parseLkrToCents("abc")).toBeNull();
  });
});

describe("journalEntrySchema", () => {
  it("accepts a balanced double-entry journal", () => {
    const res = journalEntrySchema.safeParse({
      reference: "JV-2026-001",
      description: "Cash sales deposit",
      entryDate: "2026-12-15",
      lines: [
        { accountId: "acc-1000", debitCredit: "debit", amount: "1500.25" },
        { accountId: "acc-4000", debitCredit: "credit", amount: "1500.25" },
      ],
    });
    expect(res.success).toBe(true);
  });

  it("rejects an unbalanced double-entry journal", () => {
    const res = journalEntrySchema.safeParse({
      reference: "JV-2026-002",
      description: "Unbalanced test",
      entryDate: "2026-12-15",
      lines: [
        { accountId: "acc-1000", debitCredit: "debit", amount: "1500.25" },
        { accountId: "acc-4000", debitCredit: "credit", amount: "1500.00" },
      ],
    });
    expect(res.success).toBe(false);
  });
});

describe("onboardFirmSchema", () => {
  it("enforces lowercase hyphenated tenant domains and 8+ char passwords", () => {
    expect(
      onboardFirmSchema.safeParse({
        companyName: "Serendib Partners",
        domain: "serendib-partners",
        email: "admin@serendib.lk",
        password: "StrongPassword1!",
      }).success
    ).toBe(true);

    expect(
      onboardFirmSchema.safeParse({
        companyName: "Serendib Partners",
        domain: "Bad Domain!",
        email: "admin@serendib.lk",
        password: "short",
      }).success
    ).toBe(false);
  });
});

describe("password policy enforcement", () => {
  it("rejects weak passwords missing any required character class or exceeding 72 bytes", () => {
    const weakCases = [
      "Aa1!xyz", // too short (7)
      "shehan-gr25", // missing uppercase
      "SHEHAN-GR25", // missing lowercase
      "Shehan-Gr!!", // missing digit
      "ShehanGr2026", // missing special character
      "Aa1!" + "x".repeat(70), // >72 bytes
    ];
    for (const pw of weakCases) {
      expect(evaluatePasswordPolicy(pw).isCompliant).toBe(false);
      expect(strongPasswordSchema.safeParse(pw).success).toBe(false);
    }
  });

  it("accepts compliant passwords and rates 12+ char compliant passwords as Strong", () => {
    const good = evaluatePasswordPolicy("Book#26a");
    expect(good.isCompliant).toBe(true);
    expect(good.label).toBe("Good");

    const strong = evaluatePasswordPolicy("BookKeeper#2026!");
    expect(strong.isCompliant).toBe(true);
    expect(strong.label).toBe("Strong");
    expect(strongPasswordSchema.safeParse("BookKeeper#2026!").success).toBe(true);
  });

  it("generates cryptographically random compliant passwords", () => {
    for (let i = 0; i < 20; i++) {
      const pw = generateCompliantPassword();
      expect(pw.length).toBeGreaterThanOrEqual(12);
      expect(evaluatePasswordPolicy(pw).isCompliant).toBe(true);
    }
  });

  it("rejects reusing the current password in changePasswordSchema", () => {
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "BookKeeper#2026!",
        newPassword: "BookKeeper#2026!",
        confirmPassword: "BookKeeper#2026!",
      }).success
    ).toBe(false);

    expect(
      changePasswordSchema.safeParse({
        currentPassword: "BookKeeper#2026!",
        newPassword: "NewStrong#2027!",
        confirmPassword: "NewStrong#2027!",
      }).success
    ).toBe(true);
  });

  it("validates resetPasswordSchema with strong password and matching confirmation", () => {
    expect(
      resetPasswordSchema.safeParse({
        token: "abc-token-123",
        newPassword: "weak",
        confirmPassword: "weak",
      }).success
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        token: "abc-token-123",
        newPassword: "BookKeeper#2026!",
        confirmPassword: "BookKeeper#2026!",
      }).success
    ).toBe(true);
  });
});
