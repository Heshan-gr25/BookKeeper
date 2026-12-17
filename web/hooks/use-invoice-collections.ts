"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { listInvoiceCollections } from "@/lib/api/workspace";

export function useInvoiceCollections(token: string | null, tenantID: string | undefined, invoiceID: string, offset: number) {
  return useQuery({
    queryKey: ["workspace", "invoice-collections", tenantID, invoiceID, offset],
    queryFn: token && tenantID ? () => listInvoiceCollections(token, invoiceID, { limit: 10, offset }) : skipToken,
  });
}
