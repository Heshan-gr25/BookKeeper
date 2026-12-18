"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  listWorkspaceInvoices,
  recordWorkspaceInvoicePayment,
  sendWorkspaceInvoice,
} from "@/lib/api/workspace";
import { receiveCheque } from "@/lib/api/cheques";
import {
  executeInvoicePaymentPlan,
  type InvoicePaymentPlan,
} from "@/features/workspace/invoice-payment-plan";
import type { WorkspaceInvoiceItem } from "@/lib/api/types";

export function useInvoicePaymentMutation(
  token: string | null,
  invoice: WorkspaceInvoiceItem,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (plan: InvoicePaymentPlan) => {
      if (!token) throw new Error("Workspace session is unavailable.");
      // Read the current status before issuing. Retrying after a lost response must
      // not try to issue an invoice a second time.
      const result = await listWorkspaceInvoices(token, {
        limit: 200,
        search: invoice.invoice_number,
      });
      const current = result.invoices.find((item) => item.id === invoice.id);
      if (!current)
        throw new Error(
          "Could not verify this invoice. Open the Invoices list to continue.",
        );
      if (current.status === "draft")
        await sendWorkspaceInvoice(token, invoice.id);
      else if (
        !["sent", "partial", "paid"].includes(current.status) &&
        !plan.receiptResult
      )
        throw new Error("This invoice is no longer available for collection.");
      await executeInvoicePaymentPlan(
        plan,
        (payload) => recordWorkspaceInvoicePayment(token, invoice.id, payload),
        (payload) => receiveCheque(token, payload),
      );
      return plan;
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["workspace"] }),
  });
}
