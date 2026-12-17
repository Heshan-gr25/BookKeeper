"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Building2,
  Download,
  FileText,
  Printer,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  listWorkspaceBills,
  listWorkspaceCustomers,
  listWorkspaceInvoices,
  listWorkspaceSuppliers,
} from "@/lib/api/workspace";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { WorkspaceStatCard } from "@/components/branch/stat-card";
import { formatLKR } from "@/components/admin/admin-types";
import { csvLabel } from "@/features/workspace/report-display";
import { getStatementTab, type StatementTab } from "@/features/workspace/navigation-state";

function StatementsContent({ tab }: { tab: StatementTab }) {
  const { accessToken, tenant } = useWorkspaceSession();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");

  const customersQ = useQuery({
    queryKey: ["workspace", "statements", "customers", tenant?.id],
    queryFn: () => listWorkspaceCustomers(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken) && tab === "customers",
  });

  const invoicesQ = useQuery({
    queryKey: ["workspace", "statements", "invoices", tenant?.id],
    queryFn: () => listWorkspaceInvoices(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken) && tab === "customers",
  });

  const suppliersQ = useQuery({
    queryKey: ["workspace", "statements", "suppliers", tenant?.id],
    queryFn: () => listWorkspaceSuppliers(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken) && tab === "suppliers",
  });

  const billsQ = useQuery({
    queryKey: ["workspace", "statements", "bills", tenant?.id],
    queryFn: () => listWorkspaceBills(accessToken!, { limit: 200, offset: 0 }),
    enabled: Boolean(accessToken) && tab === "suppliers",
  });

  const customers = customersQ.data?.customers ?? [];
  const suppliers = suppliersQ.data?.suppliers ?? [];
  const invoices = invoicesQ.data?.invoices ?? [];
  const bills = billsQ.data?.bills ?? [];

  const q = search.trim().toLowerCase();

  const filteredCustomerInvoices = useMemo(() => {
    const selectedCustomer = customers.find((c) => c.id === selectedId);
    return invoices.filter((inv) => {
      if (selectedCustomer && inv.customer_name !== selectedCustomer.name) return false;
      if (!q) return true;
      return (
        inv.invoice_number.toLowerCase().includes(q) ||
        inv.customer_name.toLowerCase().includes(q)
      );
    });
  }, [invoices, customers, selectedId, q]);

  const filteredSupplierBills = useMemo(() => {
    const selectedSupplier = suppliers.find((s) => s.id === selectedId);
    return bills.filter((b) => {
      if (selectedSupplier && b.supplier_name !== selectedSupplier.name) return false;
      if (!q) return true;
      return (
        b.bill_number.toLowerCase().includes(q) ||
        b.supplier_name.toLowerCase().includes(q)
      );
    });
  }, [bills, suppliers, selectedId, q]);

  const totalBilled = useMemo(() => {
    if (tab === "customers") {
      return filteredCustomerInvoices
        .filter((i) => i.status !== "cancelled" && i.status !== "draft")
        .reduce((s, i) => s + Number(i.total_amount || 0), 0);
    }
    return filteredSupplierBills.reduce((s, b) => s + Number(b.total_amount || 0), 0);
  }, [tab, filteredCustomerInvoices, filteredSupplierBills]);

  const totalPaid = useMemo(() => {
    if (tab === "customers") {
      return filteredCustomerInvoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
    }
    return filteredSupplierBills.reduce((s, b) => s + Number(b.paid_amount || 0), 0);
  }, [tab, filteredCustomerInvoices, filteredSupplierBills]);

  const totalOutstanding = Math.max(totalBilled - totalPaid, 0);

  const exportCSV = () => {
    let csv = "";
    if (tab === "customers") {
      csv =
        "InvoiceNumber,Customer,IssuedDate,DueDate,Total,Paid,Outstanding,Status\n" +
        filteredCustomerInvoices
          .map(
            (i) =>
              `${i.invoice_number},${csvLabel(i.customer_name)},${i.invoice_date},${i.due_date},${i.total_amount},${i.paid_amount},${(Number(i.total_amount) - Number(i.paid_amount)).toFixed(2)},${i.status}`,
          )
          .join("\n");
    } else {
      csv =
        "BillNumber,Supplier,BillDate,DueDate,Total,Paid,Outstanding,Status\n" +
        filteredSupplierBills
          .map(
            (b) =>
              `${b.bill_number},${csvLabel(b.supplier_name)},${b.bill_date},${b.due_date},${b.total_amount},${b.paid_amount},${b.outstanding},${b.status}`,
          )
          .join("\n");
    }
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bookkeeper-${tab}-statement.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto min-w-0 max-w-screen-2xl space-y-5">
      <div className="hidden border-b border-[#16261e] pb-3 print:block">
        <p className="text-lg font-bold text-[#16261e]">{tenant?.name || "BookKeeper Branch"}</p>
        <p className="text-sm font-semibold text-[#4a5c53]">
          {tab === "customers" ? "Customer Statement of Account" : "Supplier Statement of Account"}
        </p>
      </div>

      <div className="print:hidden">
        <PageHeader
          title={tab === "customers" ? "Customer statements" : "Supplier statements"}
          subtitle="Review billed totals, payments received, and open balances by customer or vendor."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={exportCSV}>
                <Download className="mr-1.5 h-4 w-4" />
                Export CSV
              </Button>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print
              </Button>
            </div>
          }
        />
      </div>

      {/* Unified Emerald Pill Tabs */}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {(
          [
            ["customers", "Customer statements"],
            ["suppliers", "Supplier statements"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={`/statements?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
              tab === key
                ? "bg-[#07865e] text-white shadow-[0_1px_2px_rgba(7,134,94,0.25)]"
                : "border border-[#dfe8e3] bg-white text-[#4a5c53] hover:border-[#c4d6cc] hover:text-[#16261e]"
            }`}
          >
            {label}
          </Link>
        ))}
      </div>

      {/* 3-Card KPI Stat Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <WorkspaceStatCard
          icon={FileText}
          iconTone="slate"
          label={tab === "customers" ? "Total invoiced" : "Total billed"}
          value={formatLKR(totalBilled.toFixed(2))}
          caption={
            tab === "customers"
              ? `${filteredCustomerInvoices.length} invoices`
              : `${filteredSupplierBills.length} bills`
          }
        />
        <WorkspaceStatCard
          icon={Wallet}
          iconTone="emerald"
          valueTone="emerald"
          label={tab === "customers" ? "Payments received" : "Payments made"}
          value={formatLKR(totalPaid.toFixed(2))}
          caption="Settled against statements"
        />
        <WorkspaceStatCard
          icon={tab === "customers" ? Users : Building2}
          iconTone={totalOutstanding > 0 ? "amber" : "emerald"}
          valueTone={totalOutstanding > 0 ? "amber" : "emerald"}
          label="Open balance"
          value={formatLKR(totalOutstanding.toFixed(2))}
          caption={totalOutstanding > 0 ? "Outstanding balance due" : "All settled"}
        />
      </section>

      <Card className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-[#eef3f0] pb-4 sm:flex-row sm:items-center sm:justify-between print:hidden">
          <div className="w-full sm:w-64">
            <CustomSelect
              ariaLabel={tab === "customers" ? "Filter customer" : "Filter supplier"}
              variant="form"
              value={selectedId}
              onChange={setSelectedId}
              options={[
                { value: "", label: tab === "customers" ? "All customers" : "All suppliers" },
                ...(tab === "customers" ? customers : suppliers).map((item) => ({
                  value: item.id,
                  label: `${item.code} · ${item.name}`,
                })),
              ]}
            />
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7c8982]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference or name..."
              className="pl-9"
            />
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#e8eeea]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f5f8f6] text-xs font-semibold text-[#4a5c53]">
              <tr>
                <th className="px-4 py-3">{tab === "customers" ? "Invoice #" : "Bill #"}</th>
                <th className="px-4 py-3">{tab === "customers" ? "Customer" : "Supplier"}</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Due date</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef3f0]">
              {tab === "customers" ? (
                filteredCustomerInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-xs text-[#6b7d73]">
                      No customer statement entries found.
                    </td>
                  </tr>
                ) : (
                  filteredCustomerInvoices.map((inv) => {
                    const bal =
                      inv.status === "cancelled" || inv.status === "draft"
                        ? 0
                        : Math.max(Number(inv.total_amount) - Number(inv.paid_amount), 0);
                    return (
                      <tr key={inv.id} className="hover:bg-[#fafcfb]">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-[#16261e]">
                          {inv.invoice_number}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-[#16261e]">
                          {inv.customer_name}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">
                          {inv.invoice_date}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">
                          {inv.due_date}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatLKR(inv.total_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#056b4b]">
                          {formatLKR(inv.paid_amount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatLKR(bal.toFixed(2))}
                        </td>
                        <td className="px-4 py-3 text-xs capitalize text-[#4a5c53]">
                          {inv.status}
                        </td>
                      </tr>
                    );
                  })
                )
              ) : filteredSupplierBills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-xs text-[#6b7d73]">
                    No supplier statement entries found.
                  </td>
                </tr>
              ) : (
                filteredSupplierBills.map((b) => (
                  <tr key={b.id} className="hover:bg-[#fafcfb]">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#16261e]">
                      {b.bill_number}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#16261e]">
                      {b.supplier_name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">{b.bill_date}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4a5c53]">{b.due_date}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {formatLKR(b.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-[#056b4b]">
                      {formatLKR(b.paid_amount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatLKR(b.outstanding)}
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-[#4a5c53]">{b.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function StatementsRoute() {
  const params = useSearchParams();
  const tab = getStatementTab(params);
  return <StatementsContent key={tab} tab={tab} />;
}

export default function StatementsPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-[#eff4f1]" />}>
      <StatementsRoute />
    </Suspense>
  );
}
