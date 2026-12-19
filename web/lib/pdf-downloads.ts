interface PDFDirectory {
  name?: string;
  queryPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
  getDirectoryHandle(
    name: string,
    options: { create: boolean },
  ): Promise<PDFDirectory>;
  getFileHandle(
    name: string,
    options: { create: boolean },
  ): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
      abort?(): Promise<void>;
    }>;
  }>;
}
export interface PDFDestination {
  directory: PDFDirectory | null;
}
interface StoredDestination {
  directory: PDFDirectory | null;
  browserDownloads: boolean;
}
let directory: PDFDirectory | null = null;
let browserDownloads = false;
let restored = false;
let restoring: Promise<void> | null = null;
let revision = 0;
const preferenceKey = "destination";

// File-system handles are structured-cloneable in IndexedDB, unlike localStorage.
async function preference(
  value?: StoredDestination | null,
): Promise<StoredDestination | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  return new Promise<StoredDestination | undefined>((resolve) => {
    const opening = indexedDB.open("bookkeeper-pdf-downloads", 1);
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore("preferences");
    };
    opening.onerror = () => resolve(undefined);
    opening.onblocked = () => resolve(undefined);
    opening.onsuccess = () => {
      const db = opening.result;
      try {
        const tx = db.transaction(
          "preferences",
          value === undefined ? "readonly" : "readwrite",
        );
        const store = tx.objectStore("preferences");
        const request =
          value === undefined
            ? store.get(preferenceKey)
            : value === null
              ? store.delete(preferenceKey)
              : store.put(value, preferenceKey);
        let result: StoredDestination | undefined;
        request.onsuccess = () => {
          if (value === undefined)
            result = request.result as StoredDestination | undefined;
        };
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          resolve(undefined);
        };
        tx.onabort = () => {
          db.close();
          resolve(undefined);
        };
      } catch {
        db.close();
        resolve(undefined);
      }
    };
  }).catch(() => undefined);
}
function changed() {
  if (typeof window !== "undefined")
    window.dispatchEvent?.(new Event("bookkeeper:pdf-folder"));
}
export function supportsPDFFolder() {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext !== false &&
    window.top === window.self &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === "function"
  );
}
export function hasPDFFolder() {
  return directory !== null;
}
export function usesBrowserPDFDownloads() {
  return browserDownloads;
}
export function restoreBookkeeperFolder(): Promise<void> {
  if (restored) return Promise.resolve();
  if (restoring) return restoring;
  const current = revision;
  restoring = preference()
    .then((value) => {
      if (current !== revision) return;
      if (value) {
        directory = value.directory;
        browserDownloads = value.browserDownloads;
      }
      restored = true;
      changed();
    })
    .finally(() => {
      restoring = null;
    });
  return restoring;
}
export async function clearBookkeeperFolder() {
  revision++;
  directory = null;
  browserDownloads = false;
  restored = true;
  await preference(null);
  changed();
}
export async function useBrowserPDFDownloads() {
  revision++;
  directory = null;
  browserDownloads = true;
  restored = true;
  await preference({ directory: null, browserDownloads: true });
  changed();
}
export async function chooseBookkeeperFolder() {
  const picker = (
    window as unknown as {
      showDirectoryPicker(options: {
        mode: string;
        startIn: string;
        id: string;
      }): Promise<PDFDirectory>;
    }
  ).showDirectoryPicker;
  if (!picker)
    throw new Error(
      "Folder creation is unavailable in this browser. Open Bookkeeper in a supported browser, or set your browser download location to Bookkeeper.",
    );
  // Called from the click handler, before fetching the PDF, to retain user activation.
  const parent = await picker.call(window, {
    mode: "readwrite",
    startIn: "downloads",
    id: "bookkeeper-pdfs",
  });
  const selected =
    parent.name?.toLowerCase() === "bookkeeper"
      ? parent
      : await parent.getDirectoryHandle("Bookkeeper", { create: true });
  revision++;
  directory = selected;
  browserDownloads = false;
  restored = true;
  await preference({ directory: selected, browserDownloads: false });
  changed();
}
export async function preparePDFDownload(): Promise<PDFDestination> {
  await restoreBookkeeperFolder();
  if (!supportsPDFFolder() || browserDownloads) return { directory: null };
  if (!directory) await chooseBookkeeperFolder();
  const target = directory;
  if (
    target?.queryPermission &&
    (await target.queryPermission({ mode: "readwrite" })) !== "granted"
  ) {
    if (
      !target.requestPermission ||
      (await target.requestPermission({ mode: "readwrite" })) !== "granted"
    )
      throw new Error(
        "Bookkeeper folder access was not granted. Choose the folder again or use browser downloads.",
      );
  }
  return { directory: target };
}
function filenamePart(value: string): string {
  return value
    .normalize("NFKC")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Windows filenames cannot contain ASCII control characters.
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[. _-]+|[. _-]+$/g, "")
    .slice(0, 64)
    .replace(/[. _-]+$/g, "");
}
export function pdfFilename(
  kind: string,
  reference: string,
  id: string,
  options: { date?: string; workspace?: string; book?: string } = {},
) {
  const books: Record<string, string> = {
    cash: "Cash-Voucher",
    petty_cash: "Petty-Cash-Voucher",
    bank: "Bank-Voucher",
    sales: "Sales-Voucher",
    journal: "Journal-Voucher",
  };
  const label =
    kind === "invoice" ? "Invoice" : (books[options.book ?? ""] ?? "Voucher");
  const ref =
    filenamePart(reference) || "Entry-" + filenamePart(id).slice(0, 8);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(options.date ?? "")
    ? options.date
    : "";
  return (
    [date, filenamePart(options.workspace ?? ""), label, ref]
      .filter(Boolean)
      .join("_") + ".pdf"
  );
}
export async function savePDF(
  blob: Blob,
  filename: string,
  destination?: PDFDestination,
): Promise<string> {
  const target = destination ? destination.directory : directory;
  if (target) {
    // Serialize local writes so rapid repeated downloads do not select the same name.
    return enqueueWrite(async () => {
      const extension = filename.match(/\.[a-z0-9]{1,5}$/i)?.[0] ?? ".pdf";
      const base = filename.slice(0, -extension.length);
      let available = "";
      for (let index = 1; index <= 10000; index++) {
        const candidate = base + (index === 1 ? "" : ` (${index})`) + extension;
        try {
          await target.getFileHandle(candidate, { create: false });
        } catch (error) {
          if (error instanceof DOMException && error.name === "NotFoundError") {
            available = candidate;
            break;
          }
          throw error;
        }
      }
      if (!available)
        throw new Error("Too many copies of this PDF. Choose another folder.");
      const file = await target.getFileHandle(available, { create: true });
      const writable = await file.createWritable();
      try {
        await writable.write(blob);
        await writable.close();
      } catch (error) {
        await writable.abort?.().catch(() => undefined);
        throw error;
      }
      return `Saved to Bookkeeper/${available}.`;
    });
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return "Browser download requested. No Bookkeeper folder was created; the destination is controlled by your browser settings.";
}
let writeQueue: Promise<unknown> = Promise.resolve();
function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
  const exclusive = async (): Promise<T> => {
    if (typeof navigator !== "undefined" && navigator.locks) {
      return await navigator.locks.request(
        "bookkeeper-pdf-folder-write",
        async () => await operation(),
      );
    }
    return await operation();
  };
  const pending = writeQueue.then(exclusive);
  writeQueue = pending.catch(() => undefined);
  return pending;
}
