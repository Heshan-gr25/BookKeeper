"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ChequeRegister } from "@/components/branch/cheque-register";
function Content() {
  const params = useSearchParams();
  return <ChequeRegister invoiceID={params.get("invoice_id") ?? ""} />;
}
export default function ChequesPage() {
  return (
    <Suspense fallback={<p role="status">Loading cheque register...</p>}>
      <Content />
    </Suspense>
  );
}
