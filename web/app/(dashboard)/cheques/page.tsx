import { ChequeRegister } from "@/components/branch/cheque-register";

// Read request-time parameters on the server so the authenticated workspace
// page is not emitted with a long-lived static HTML cache policy.
export default async function ChequesPage({
  searchParams,
}: {
  searchParams: Promise<{ invoice_id?: string | string[] }>;
}) {
  const params = await searchParams;
  const invoiceID = Array.isArray(params.invoice_id)
    ? params.invoice_id[0]
    : params.invoice_id;
  return <ChequeRegister invoiceID={invoiceID ?? ""} />;
}
