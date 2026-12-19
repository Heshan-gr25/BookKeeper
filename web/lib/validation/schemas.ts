import { z } from "zod";
import { colomboBusinessDate } from "../cash-opening";

export const cashFundingSchema = z.object({
  source: z.enum(["opening", "transfer"], { errorMap: () => ({ message: "Choose opening business cash or a transfer." }) }),
  debit_account_id: z.string().uuid("Choose the receiving cash account."),
  credit_account_id: z.string().uuid("Choose the source account."),
  amount: z.string().trim().refine((value) => /^\d{1,13}(\.\d{1,2})?$/.test(value) && /[1-9]/.test(value), "Enter a positive amount with at most two decimals."),
  entry_date: z.string().refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value && value <= colomboBusinessDate(), "Choose a valid entry date, today or earlier."),
  reference: z.string().trim().min(1, "Enter a reference.").max(100),
  description: z.string().trim().min(2, "Explain the source of the money.").max(1000),
}).refine((value) => value.debit_account_id !== value.credit_account_id, { message: "The receiving and source accounts must differ.", path: ["credit_account_id"] });

export const optionalCreditLimitSchema = z.string().trim().refine(
  (value) => value === "" || /^\d{1,13}(\.\d{1,2})?$/.test(value),
  "Leave blank for no limit, or enter a nonnegative amount with up to two decimal places",
);

export const invoiceCollectionTenderSchema = z.object({
  payment_method: z.enum(["cash", "bank_transfer", "card"]),
  amount: z.string().trim(),
  reference: z.string().trim().max(100),
});

export const invoiceCollectionSchema = z.object({
  amount: z.string().trim().regex(/^\d{1,13}(\.\d{1,2})?$/, "Enter an amount with up to two decimal places").refine((value) => /[1-9]/.test(value), "Amount must be greater than zero"),
  payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((date) => {
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date && date <= colomboBusinessDate();
  }, "Choose a valid payment date no later than today"),
  payment_method: z.enum(["cash", "bank_transfer", "card"]).optional(),
  reference: z.string().trim().max(100),
  notes: z.string().trim().max(500),
  tenders: z.array(invoiceCollectionTenderSchema).max(5).optional(),
}).superRefine((value, ctx) => {
  const amountPattern = /^\d{1,13}(\.\d{1,2})?$/;
  if (value.tenders && value.tenders.length > 0) {
    let sum = 0;
    value.tenders.forEach((tender, index) => {
      if (!amountPattern.test(tender.amount) || !/[1-9]/.test(tender.amount)) {
        ctx.addIssue({ code: "custom", message: "Each tender needs a positive amount with up to two decimals.", path: ["tenders", index, "amount"] });
        return;
      }
      sum += Number(tender.amount);
    });
    if (Math.abs(sum - Number(value.amount)) > 0.0001) {
      ctx.addIssue({ code: "custom", message: "Tender amounts must add up to the collection amount.", path: ["tenders"] });
    }
  } else if (!value.payment_method) {
    ctx.addIssue({ code: "custom", message: "Choose a payment method.", path: ["payment_method"] });
  }
});

export const dailyCashOpeningSchema = z.object({
  counted_cash: z.string().trim().regex(/^\d{1,13}(\.\d{1,2})?$/, "Enter a nonnegative amount with up to two decimal places"),
  notes: z.string().trim().refine((value) => new TextEncoder().encode(value).length <= 1000, "Notes must not exceed 1000 bytes"),
});

export const dailyCashCloseSchema = dailyCashOpeningSchema;

export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_POLICY_MESSAGE =
  "Password must be at least 8 characters and include uppercase, lowercase, number, and special character";

export interface PasswordPolicyEvaluation {
  hasMinLength: boolean;
  withinMaxBytes: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  hasRecommendedLength: boolean;
  isCompliant: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  label: "" | "Weak" | "Fair" | "Good" | "Strong";
  barColor: string;
}

/** Evaluates a password against Book-Keeper's security policy (8+ chars, <=72 UTF-8 bytes, upper/lower/digit/special). */
export function evaluatePasswordPolicy(password: string): PasswordPolicyEvaluation {
  const runeLength = Array.from(password).length;
  const byteLength = new TextEncoder().encode(password).length;

  const hasMinLength = runeLength >= 8;
  const withinMaxBytes = byteLength <= PASSWORD_MAX_BYTES;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);
  const hasRecommendedLength = runeLength >= 12;

  const isCompliant =
    hasMinLength && withinMaxBytes && hasUppercase && hasLowercase && hasNumber && hasSpecial;

  if (password.length === 0) {
    return {
      hasMinLength,
      withinMaxBytes,
      hasUppercase,
      hasLowercase,
      hasNumber,
      hasSpecial,
      hasRecommendedLength,
      isCompliant: false,
      score: 0,
      label: "",
      barColor: "#e2e8f0",
    };
  }

  if (!withinMaxBytes) {
    return {
      hasMinLength,
      withinMaxBytes,
      hasUppercase,
      hasLowercase,
      hasNumber,
      hasSpecial,
      hasRecommendedLength,
      isCompliant: false,
      score: 1,
      label: "Weak",
      barColor: "#dc2626",
    };
  }

  const metCategories =
    Number(hasUppercase) + Number(hasLowercase) + Number(hasNumber) + Number(hasSpecial);

  let score: 1 | 2 | 3 | 4 = 1;
  if (isCompliant && hasRecommendedLength) {
    score = 4;
  } else if (isCompliant) {
    score = 3;
  } else if (hasMinLength && metCategories >= 2) {
    score = 2;
  }

  const meta: Record<1 | 2 | 3 | 4, { label: "Weak" | "Fair" | "Good" | "Strong"; color: string }> = {
    1: { label: "Weak", color: "#dc2626" },
    2: { label: "Fair", color: "#d97706" },
    3: { label: "Good", color: "#059669" },
    4: { label: "Strong", color: "#07865e" },
  };

  return {
    hasMinLength,
    withinMaxBytes,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    hasRecommendedLength,
    isCompliant,
    score,
    label: meta[score].label,
    barColor: meta[score].color,
  };
}

/** Generates a cryptographically random password guaranteed to satisfy all Book-Keeper password guidelines (14 chars). */
export function generateCompliantPassword(length = 14): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const specials = "!@#$%^&*-";
  const all = upper + lower + digits + specials;
  const targetLen = Math.max(12, Math.min(length, 32));

  const randomIndex = (max: number): number => {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0] % max;
  };

  const chars = [
    upper[randomIndex(upper.length)],
    lower[randomIndex(lower.length)],
    digits[randomIndex(digits.length)],
    specials[randomIndex(specials.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(all[randomIndex(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export const strongPasswordSchema = z
  .string()
  .superRefine((val, ctx) => {
    const result = evaluatePasswordPolicy(val);
    if (!result.withinMaxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Password must be at most 72 bytes",
      });
      return;
    }
    if (!result.isCompliant) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: PASSWORD_POLICY_MESSAGE,
      });
    }
  });

export const loginSchema = z.object({
  tenantDomain: z.string().trim().min(1, "Workspace domain is required"),
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export type LoginFormValues = z.infer<typeof loginSchema>;

export const adminLoginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export type AdminLoginFormValues = z.infer<typeof adminLoginSchema>;

export const onboardFirmSchema = z.object({
  companyName: z.string().trim().min(2, "Firm name must be at least 2 characters"),
  domain: z
    .string()
    .trim()
    .min(2, "Domain is required")
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers, and hyphens only"),
  email: z.string().trim().email("Enter a valid administrator email"),
  password: strongPasswordSchema,
});

export type OnboardFirmFormValues = z.infer<typeof onboardFirmSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(1, "Reset token is required"),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;

/** Converts a decimal currency string (e.g. "1250.50") to integer cents without float drift. */
export function parseLkrToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  const paddedFrac = (frac + "00").slice(0, 2);
  return Number(whole) * 100 + Number(paddedFrac);
}

export const journalLineSchema = z.object({
  accountId: z.string().min(1, "Select an account"),
  debitCredit: z.enum(["debit", "credit"]),
  amount: z
    .string()
    .trim()
    .refine((val) => {
      const cents = parseLkrToCents(val);
      return cents !== null && cents > 0;
    }, "Amount must be a positive number with up to 2 decimals"),
  memo: z.string().max(250).optional(),
});

export const journalEntrySchema = z
  .object({
    reference: z.string().trim().min(1, "Reference is required"),
    description: z.string().trim().min(2, "Description is required"),
    entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format"),
    lines: z.array(journalLineSchema).min(2, "At least two lines (debit & credit) are required"),
  })
  .refine(
    (entry) => {
      let debits = 0;
      let credits = 0;
      for (const line of entry.lines) {
        const cents = parseLkrToCents(line.amount) ?? 0;
        if (line.debitCredit === "debit") debits += cents;
        else credits += cents;
      }
      return debits > 0 && debits === credits;
    },
    {
      message: "Journal entry must balance: total debits must equal total credits",
      path: ["lines"],
    }
  );

export type JournalEntryFormValues = z.infer<typeof journalEntrySchema>;

export const transactionDraftSchema = z.object({
  transaction_date: z.string().min(1, "Select a transaction date."),
  reference: z.string().trim(),
  description: z.string().trim().min(1, "Enter a description."),
  debit_account_id: z.string().min(1, "Choose a debit account."),
  credit_account_id: z.string().min(1, "Choose a credit account."),
  amount: z.string().min(1, "Enter a positive amount with up to two decimal places."),
}).refine(entry => entry.debit_account_id !== entry.credit_account_id, {
  message: "Debit and credit accounts must be different.",
});

const chequeDateSchema=z.string().refine(value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value,"Choose a valid date");
export const receiveChequeSchema=z.object({
 bank_code:z.string().trim().regex(/^([0-9]{4})?$/, "Enter a four-digit bank code").optional(),
 branch_code:z.string().trim().regex(/^([0-9]{3})?$/, "Enter a three-digit branch code").optional(),
 invoice_id:z.string().uuid("Choose an issued invoice"),cheque_number:z.string().trim().min(1,"Enter the cheque number").max(100),bank_name:z.string().trim().min(1,"Enter the cheque's bank name").max(100),
 amount:z.string().trim().refine(value=>/^\d{1,13}(\.\d{1,2})?$/.test(value)&&/[1-9]/.test(value),"Enter a positive amount with at most two decimals"),
 received_date:chequeDateSchema.refine(value=>value<=colomboBusinessDate(),"Receipt cannot be future dated"),cheque_date:chequeDateSchema,notes:z.string().trim().max(500),
});
export const chequeActionSchema=z.object({date:chequeDateSchema.refine(value=>value<=colomboBusinessDate(),"Action cannot be future dated"),bank_account_id:z.string().optional(),reason:z.string().trim().max(500).optional()});

export const invoicePaymentFormSchema = z.object({
  payment_date: invoiceCollectionSchema.innerType().shape.payment_date,
  notes: z.string().trim().max(500),
  legs: z.array(z.object({
    method: z.enum(["cash", "card", "bank_transfer", "cheque"]),
    amount: receiveChequeSchema.shape.amount,
    reference: z.string().trim().max(60),
    card_network: z.string().trim().max(20),
    card_last4: z.string().trim(),
    cheque_number: z.string().trim().max(100),
    bank_name: z.string().trim().max(100),
    cheque_date: z.string(),
  }).superRefine((leg, ctx) => {
    if (leg.method === "card" && !/^([0-9]{4})?$/.test(leg.card_last4)) ctx.addIssue({ code: "custom", message: "Enter the last four digits only.", path: ["card_last4"] });
    if (leg.method === "cheque") {
      for (const field of ["cheque_number", "bank_name"] as const) {
        if (!leg[field]) ctx.addIssue({ code: "custom", message: field === "cheque_number" ? "Enter the cheque number." : "Enter the cheque bank.", path: [field] });
      }
      if (!chequeDateSchema.safeParse(leg.cheque_date).success) ctx.addIssue({ code: "custom", message: "Choose a valid cheque date.", path: ["cheque_date"] });
    }
  })).min(1).max(5),
});

export const correctChequeSchema=z.object({
 bank_code:receiveChequeSchema.shape.bank_code,
 branch_code:receiveChequeSchema.shape.branch_code,
 cheque_number:receiveChequeSchema.shape.cheque_number,
 bank_name:receiveChequeSchema.shape.bank_name,
 received_date:receiveChequeSchema.shape.received_date,
 cheque_date:receiveChequeSchema.shape.cheque_date,
 notes:receiveChequeSchema.shape.notes,
 reason:z.string().trim().min(1,"Enter a correction reason").max(500),
});
