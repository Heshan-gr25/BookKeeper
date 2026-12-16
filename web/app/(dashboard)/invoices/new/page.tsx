"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Receipt, Trash2 } from "lucide-react";
import { useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import {
  useCreateWorkspaceInvoiceMutation,
  useWorkspaceCustomers,
} from "@/hooks/use-workspace-queries";
import { Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { formatLKR } from "@/components/admin/admin-types";

type DraftInvoiceLine = {
  description: string;
  quantity: string;
  unit_price: string;
  tax_rate: string;
};

export default function NewInvoicePage() {
  const router = useRouter();
  const { accessToken } = useWorkspaceSession();

  const [customerId, setCustomerId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [lines, setLines] = useState<DraftInvoiceLine[]>([
    { description: "", quantity: "1", unit_price: "", tax_rate: "0" },
  ]);
  const [error, setError] = useState<string | null>(null);

  const customersQuery = useWorkspaceCustomers(accessToken, { limit: 200, offset: 0 });
  const createMutation = useCreateWorkspaceInvoiceMutation(accessToken);

  const activeCustomers = (customersQuery.data?.customers ?? []).filter((c) => c.is_active);

  const totals = lines.reduce(
    (acc, line) => {
      const qty = parseFloat(line.quantity) || 0;
      const unit = parseFloat(line.unit_price) || 0;
      const taxPct = parseFloat(line.tax_rate) || 0;
      const sub = qty * unit;
      const tax = sub * (taxPct / 100);
      return {
        subtotal: acc.subtotal + sub,
        tax: acc.tax + tax,
        total: acc.total + sub + tax,
      };
    },
    { subtotal: 0, tax: 0, total: 0 }
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!customerId) {
      setError("Select a customer for this invoice.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        customer_id: customerId,
        invoice_number: invoiceNumber.trim(),
        invoice_date: invoiceDate,
        due_date: dueDate,
        lines: lines.map((l) => ({
          description: l.description.trim(),
          quantity: l.quantity || "1",
          unit_price: Number(l.unit_price || 0).toFixed(2),
          tax_rate: l.tax_rate || "0",
        })),
      });
      router.push("/invoices");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invoice.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-24 md:pb-8">
      <div>
        <Link
          href="/invoices"
          className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5c6f64] transition-colors hover:text-[#16261e]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Invoices
        </Link>
        <PageHeader
          title="New invoice"
          subtitle="Create a customer invoice with line items, tax calculations, and payment terms."
        />
      </div>

      {error && (
        <Card className="border-[#f3c6cc] bg-[#fdf2f4] py-2.5 text-xs font-medium text-[#a32035]">
          {error}
        </Card>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2 lg:col-span-1">
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Customer</label>
              <CustomSelect
                value={customerId}
                onChange={setCustomerId}
                options={[
                  { value: "", label: "Select customer..." },
                  ...activeCustomers.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Invoice #</label>
              <Input
                required
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="INV-2026-001"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Issued</label>
              <Input
                type="date"
                required
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#4a5c53]">Due date</label>
              <Input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#16261e]">Line items</h2>
              <p className="text-xs text-[#6b7d73]">Add products or services billed on this invoice.</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { description: "", quantity: "1", unit_price: "", tax_rate: "0" },
                ])
              }
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add line
            </Button>
          </div>

          {/* Desktop header */}
          <div className="hidden grid-cols-12 gap-3 border-b border-[#e8efeb] pb-2 text-[11px] font-semibold uppercase tracking-wide text-[#7c8982] md:grid">
            <div className="col-span-5">Item / Service</div>
            <div className="col-span-2">Qty</div>
            <div className="col-span-2">Unit price (LKR)</div>
            <div className="col-span-2">Tax (%)</div>
            <div className="col-span-1 text-right">Remove</div>
          </div>

          <div className="space-y-3">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[#e8efeb] bg-[#fafcfb] p-3 md:grid-cols-12 md:items-center md:border-0 md:bg-transparent md:p-0"
              >
                <div className="md:col-span-5">
                  <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                    Item or service
                  </label>
                  <Input
                    required
                    placeholder="Item or service description"
                    value={line.description}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l))
                      )
                    }
                  />
                </div>
                <div className="grid grid-cols-3 gap-2.5 md:col-span-6 md:grid-cols-6">
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                      Qty
                    </label>
                    <Input
                      type="number"
                      step="1"
                      min="1"
                      required
                      placeholder="1"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l))
                        )
                      }
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                      Unit LKR
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="0.00"
                      value={line.unit_price}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, unit_price: e.target.value } : l))
                        )
                      }
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-[11px] font-semibold text-[#5c6f64] md:hidden">
                      Tax %
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="0"
                      value={line.tax_rate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, tax_rate: e.target.value } : l))
                        )
                      }
                    />
                  </div>
                </div>
                <div className="flex justify-end md:col-span-1">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove line ${idx + 1}`}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#829089] hover:bg-[#fdf2f4] hover:text-[#a32035]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Totals Summary */}
          <div className="flex flex-col items-end gap-1.5 rounded-xl border border-[#e4ebe7] bg-[#f5f8f6] px-4 py-3 text-xs">
            <div className="flex w-full max-w-[260px] justify-between text-[#5c6f64]">
              <span>Subtotal</span>
              <span className="font-mono font-semibold text-[#16261e]">
                {formatLKR(totals.subtotal.toFixed(2))}
              </span>
            </div>
            <div className="flex w-full max-w-[260px] justify-between text-[#5c6f64]">
              <span>Tax</span>
              <span className="font-mono font-semibold text-[#16261e]">
                {formatLKR(totals.tax.toFixed(2))}
              </span>
            </div>
            <div className="mt-1 flex w-full max-w-[260px] justify-between border-t border-[#d6e2dc] pt-1.5 text-sm font-bold text-[#16261e]">
              <span className="inline-flex items-center gap-1.5">
                <Receipt className="h-4 w-4 text-[#07865e]" />
                Total
              </span>
              <span className="font-mono text-[#056b4b]">
                {formatLKR(totals.total.toFixed(2))}
              </span>
            </div>
          </div>

          {/* Desktop actions */}
          <div className="hidden items-center justify-end gap-2.5 border-t border-[#e8efeb] pt-4 md:flex">
            <Link href="/invoices">
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create draft invoice"}
            </Button>
          </div>
        </Card>

        {/* Mobile Sticky Bottom Action Bar */}
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-[#e4ebe7] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
          <Link href="/invoices" className="flex-1">
            <Button type="button" variant="secondary" className="h-11 w-full">
              Cancel
            </Button>
          </Link>
          <Button type="submit" disabled={createMutation.isPending} className="h-11 flex-1">
            {createMutation.isPending ? "Creating..." : "Create draft"}
          </Button>
        </div>
      </form>
    </div>
  );
}
