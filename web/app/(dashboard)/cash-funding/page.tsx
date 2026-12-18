"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useCreateWorkspaceJournalMutation, useWorkspaceAccounts, useWorkspaceBooks, useWorkspaceSubscription } from "@/hooks/use-workspace-queries";
import { Button, Card, Input, LoadError, PageHeader } from "@/components/ui/primitives";
import { CustomSelect } from "@/components/ui/custom-select";
import { useDailyCashOpening } from "@/hooks/use-daily-opening-queries";
import { useToast } from "@/components/ui/toast-provider";
import { colomboBusinessDate } from "@/lib/cash-opening";
import { getWorkspaceAccessState, getWorkspaceAccessMessage } from "@/lib/subscription-access";
import { cashFundingSchema } from "@/lib/validation/schemas";

export default function CashFundingPage() {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const accounts = useWorkspaceAccounts(accessToken, { limit: 200, offset: 0 });
  const books = useWorkspaceBooks(accessToken);
  const subscription = useWorkspaceSubscription(accessToken);
  const access = getWorkspaceAccessState(subscription.data, subscription.error, subscription.isPending);
  const create = useCreateWorkspaceJournalMutation(accessToken);
  const { notify } = useToast();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const saving = useRef(false);
  const form = useForm({ defaultValues: { source: "", debit_account_id: "", credit_account_id: "", amount: "", entry_date: colomboBusinessDate(), reference: "", description: "" } });
  const source = form.watch("source");
  const opening = useDailyCashOpening(accessToken, tenant?.id, form.watch("entry_date"));
  const active = (accounts.data?.accounts ?? []).filter((item) => item.is_active);
  const destinations = active.filter((item) => item.type === "asset" && /cash/i.test(item.name) && !/petty|bank/i.test(item.name));
  const sources = active.filter((item) => source === "opening" ? item.type === "equity" : item.type === "asset" && /cash|bank/i.test(item.name));
  const options = (items: typeof active) => items.map((item) => ({ value: item.id, label: `${item.code} - ${item.name}` }));
  const canWrite = user?.permissions?.includes("journal:write") && access.canWrite;
  const submit = form.handleSubmit(async (values) => {
    if (saving.current || saved || !canWrite) return;
    setError("");
    const parsed = cashFundingSchema.safeParse(values);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    if (values.source === "opening" && opening.data?.current && opening.data.current.status !== "rejected") { setError("This date already has a drawer opening. Date the initial business balance before the first count that includes it."); return; }
    const book = books.data?.books.find((item) => item.book_type === "cash");
    if (!book || !destinations.some((item) => item.id === values.debit_account_id) || !sources.some((item) => item.id === values.credit_account_id)) { setError("Select an active cash account and a valid source account. A Cash Book must be configured."); return; }
    saving.current = true;
    try {
      await create.mutateAsync({ book_id: book.id, entry_date: `${values.entry_date}T00:00:00Z`, reference: values.reference.trim(), description: values.description.trim(), line_items: [{ account_id: values.debit_account_id, debit_credit: "debit", amount: values.amount.trim() }, { account_id: values.credit_account_id, debit_credit: "credit", amount: values.amount.trim() }] });
      setSaved(true);
      notify({ id: "cash-funding-saved", title: "Cash entry saved as a draft", body: "Submit, approve, and post the entry before it changes Cash on hand or reports.", tone: "success" });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save the cash entry."); }
    finally { saving.current = false; }
  });
  return <div className="mx-auto max-w-3xl space-y-5"><PageHeader title="Record business cash" subtitle="Record where the money came from before reconciling the drawer." backHref="/transactions?book=cash" backLabel="Cash Book" />
    {saved ? <Card className="space-y-3"><h2 className="font-semibold">Draft ready for review</h2><p className="text-sm text-[#61756a]">The ledger stays unchanged until the entry is posted. Do not create another entry for the same cash.</p><Link className="text-sm font-semibold text-[#056b4b] underline" href="/journals">Review journal drafts</Link></Card> : !canWrite ? <Card>{getWorkspaceAccessMessage(access) || "An accountant with journal access can record opening business balances or transfers."}</Card> : accounts.isError || books.isError ? <LoadError resource="cash accounts" retry={() => { accounts.refetch(); books.refetch(); }} /> : <Card>
      <form className="space-y-5" onSubmit={submit}>
        <div className="space-y-2"><p className="text-sm font-medium">Where did the cash come from?</p><CustomSelect ariaLabel="Where did the cash come from?" value={source} onChange={(value) => { form.setValue("source", value); form.setValue("credit_account_id", ""); const day = new Date(`${colomboBusinessDate()}T00:00:00Z`); if (value === "opening") day.setUTCDate(day.getUTCDate() - 1); form.setValue("entry_date", day.toISOString().slice(0, 10)); }} options={[{ value: "opening", label: "Existing business cash - opening equity" }, { value: "transfer", label: "Transfer from another business account" }]} placeholder="Choose the source" /><p className="text-xs leading-5 text-[#61756a]">{source === "opening" ? "Use once when bringing an existing business balance into this system. Debit cash and credit the appropriate opening equity account. Date it before the first daily opening count that already includes this cash, so it is not counted again as a receipt." : source === "transfer" ? "Debit the receiving cash account and credit the account the money leaves. Do not use this if the transfer is already posted. If the transfer happens today, the morning opening count must be the cash held before the transfer." : "A daily opening count does not create money or replace a ledger entry."}</p></div>
        <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><p className="text-sm font-medium">Receiving cash account</p><CustomSelect ariaLabel="Receiving cash account" value={form.watch("debit_account_id")} onChange={(value) => form.setValue("debit_account_id", value)} options={options(destinations)} placeholder="Choose cash account" /></div><div className="space-y-2"><p className="text-sm font-medium">{source === "opening" ? "Opening equity account" : "Source account"}</p><CustomSelect ariaLabel="Source account" value={form.watch("credit_account_id")} onChange={(value) => form.setValue("credit_account_id", value)} options={options(sources.filter((item) => item.id !== form.watch("debit_account_id")))} placeholder="Choose source account" /></div><label className="space-y-2 text-sm">Amount (LKR)<Input inputMode="decimal" placeholder="5000.00" {...form.register("amount")} /></label><label className="space-y-2 text-sm">Entry date<Input type="date" max={colomboBusinessDate()} {...form.register("entry_date")} /></label></div>
        <label className="block space-y-2 text-sm">Reference<Input {...form.register("reference")} placeholder="Opening cash or transfer reference" /></label><label className="block space-y-2 text-sm">Description<Input {...form.register("description")} placeholder="Explain the source and purpose" /></label>
        {opening.isError && <LoadError resource="opening cash check" retry={() => void opening.refetch()} />}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}<Button type="submit" variant="primary" disabled={create.isPending || accounts.isPending || books.isPending || opening.isPending || opening.isError}>{create.isPending ? "Saving..." : "Save draft for review"}</Button>
      </form>
    </Card>}
  </div>;
}
