import { z } from "zod";

const domainPattern = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export const onboardFirmSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(2, "Enter the firm name.")
    .max(160, "Firm name is too long."),
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Domain must be at least 3 characters.")
    .max(64, "Domain is too long.")
    .regex(domainPattern, "Use lowercase letters, numbers and hyphens only."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(72, "Password must be 72 characters or fewer."),
});

export type OnboardFirmFormValues = z.infer<typeof onboardFirmSchema>;
