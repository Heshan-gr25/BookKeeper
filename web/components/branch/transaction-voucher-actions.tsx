"use client";
import { useEffect, useRef, useState } from "react";
import { useWorkspaceSession } from "@/features/auth/workspace-session";
import { useWorkspacePDFMutation } from "@/hooks/use-workspace-queries";
import { PDFFolderSettings } from "./pdf-folder-settings";
import { BranchDialog } from "@/components/branch/branch-dialog";
import { Button } from "@/components/ui/primitives";
import { Download, Eye, Loader2, Printer } from "lucide-react";
import {
  pdfFilename,
  savePDF,
  preparePDFDownload,
  restoreBookkeeperFolder,
} from "@/lib/pdf-downloads";

export function TransactionVoucherActions({
  id,
  reference = "",
  kind = "voucher",
  date,
  book,
  compact = false,
}: {
  id: string;
  reference?: string;
  kind?: "voucher" | "invoice" | "cheque-receipt" | "cheque-deposit";
  date?: string;
  book?: string;
  /** Icon-only buttons for dense table rows. */
  compact?: boolean;
}) {
  const { accessToken, user, tenant } = useWorkspaceSession();
  const request = useWorkspacePDFMutation(accessToken, kind);
  const documentTitle=kind==="invoice"?"Invoice":kind==="cheque-receipt"?"Cheque received acknowledgment":kind==="cheque-deposit"?"Cheque deposit record":"Transaction voucher";
  const [open, setOpen] = useState(false),
    [blob, setBlob] = useState<Blob | null>(null),
    [url, setURL] = useState(""),
    [message, setMessage] = useState(""),
    [saving, setSaving] = useState(false),
    [loaded, setLoaded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const printRequested = useRef(false);
  const [folderOptions, setFolderOptions] = useState(false);
  const active = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    active.current = true;
    void restoreBookkeeperFolder();
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open || !blob) {
      setURL("");
      return;
    }
    const next = URL.createObjectURL(blob);
    setURL(next);
    setLoaded(false);
    return () => URL.revokeObjectURL(next);
  }, [blob, open]);
  useEffect(() => {
    generation.current++;
    setBlob(null);
    setOpen(false);
    setMessage("");
  }, [id, user?.id, tenant?.id]);
  async function fetchPDF() {
    const result = await request.mutateAsync(id);
    if (result.type !== "application/pdf" || result.size === 0)
      throw new Error("The server did not return a PDF.");
    return result;
  }
  async function preview(shouldPrint = false) {
    printRequested.current = shouldPrint;
    setMessage("");
    setBlob(null);
    setOpen(true);
    const current = ++generation.current;
    try {
      const result = await fetchPDF();
      if (active.current && current === generation.current) setBlob(result);
    } catch (e) {
      if (active.current && current === generation.current)
        setMessage(
          e instanceof Error ? e.message : "Could not load PDF. Retry Preview.",
        );
    }
  }
  async function download() {
    setMessage("");
    setSaving(true);
    try {
      const destination = await preparePDFDownload();
      const result = await fetchPDF();
      const status = await savePDF(
        result,
        pdfFilename(kind, reference, id, {
          date,
          book,
          workspace: tenant?.name,
        }),
        destination,
      );
      if (active.current) setMessage(status);
    } catch (e) {
      if (active.current)
        setMessage(
          e instanceof DOMException && e.name === "AbortError"
            ? "Download cancelled. No PDF was saved."
            : e instanceof DOMException && e.name === "SecurityError"
              ? "Folder access was blocked. Open Bookkeeper in a browser tab, or choose browser downloads in Download folder."
              : e instanceof Error
                ? e.message
                : "Could not download PDF.",
        );
    } finally {
      if (active.current) setSaving(false);
    }
  }
  function print() {
    try {
      if (!frame.current?.contentWindow || !loaded) return;
      frame.current.contentWindow.focus();
      frame.current.contentWindow.print();
    } catch {
      setMessage(
        "Use Open PDF and the PDF viewer's Print command in this browser.",
      );
    }
  }
  const busy = request.isPending || saving;
  return (
    <div className="space-y-2">
      {compact ? (
        <div className="flex items-center gap-0.5">
          {[
            { label: `Preview ${kind} ${reference || id}`, title: "Preview", icon: request.isPending ? Loader2 : Eye, run: () => void preview() },
            { label: `Download PDF ${reference || id}`, title: "Download PDF", icon: saving ? Loader2 : Download, run: () => void download() },
            { label: `Print ${kind} ${reference || id}`, title: "Print", icon: Printer, run: () => void preview(true) },
          ].map(({ label, title, icon: Icon, run }) => (
            <button
              key={title}
              type="button"
              disabled={busy}
              onClick={run}
              aria-label={label}
              title={title}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4b5d54] transition-colors hover:bg-[#eef3f0] hover:text-[#16261e] disabled:opacity-50"
            >
              <Icon className={"h-4 w-4" + (Icon === Loader2 ? " animate-spin" : "")} aria-hidden />
            </button>
          ))}
        </div>
      ) : (
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void preview()}
          aria-label={`Preview ${kind} ${reference || id}`}
        >
          {request.isPending ? "Loading..." : "Preview"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void download()}
          aria-label={`Download PDF ${reference || id}`}
        >
          {saving ? "Saving..." : "Download PDF"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void preview(true)}
          aria-label={`Print ${kind} ${reference || id}`}
        >
          Print
        </Button>
      </div>
      )}
      {message && !open && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
      <BranchDialog
        open={open}
        onClose={() => {
          generation.current++;
          request.reset();
          setOpen(false);
          setBlob(null);
          setMessage("");
        }}
        title={`${documentTitle} ${reference || id.slice(0, 8)}`}
        maxWidthClassName="md:max-w-5xl"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!blob || busy} onClick={() => void download()}>
              Download PDF
            </Button>
            <Button disabled={!loaded} onClick={print}>
              Print
            </Button>
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center px-2 text-sm underline"
              >
                Open PDF
              </a>
            )}
          </div>
        }
      >
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setFolderOptions(!folderOptions)}
        >
          Download folder
        </Button>
        {folderOptions && <PDFFolderSettings />}
        {message && (
          <p role="status" className="mb-3 text-sm">
            {message}
          </p>
        )}
        {url ? (
          <iframe
            ref={frame}
            src={url}
            title={`${kind} PDF preview`}
            onLoad={() => {
              setLoaded(true);
              if (printRequested.current) {
                printRequested.current = false;
                try {
                  frame.current?.contentWindow?.print();
                } catch {
                  setMessage("Use Open PDF and the viewer's Print command.");
                }
              }
            }}
            className="h-[65vh] w-full rounded-lg border"
          />
        ) : (
          <p role="status">
            {request.isPending ? "Loading PDF..." : "PDF unavailable."}
          </p>
        )}
        {!request.isPending && !blob && (
          <Button onClick={() => void preview()}>Retry Preview</Button>
        )}
      </BranchDialog>
    </div>
  );
}
