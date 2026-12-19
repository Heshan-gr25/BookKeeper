"use client";
import { useEffect, useState } from "react";
import { Button, Card } from "@/components/ui/primitives";
import {
  chooseBookkeeperFolder,
  hasPDFFolder,
  supportsPDFFolder,
  restoreBookkeeperFolder,
  useBrowserPDFDownloads,
  usesBrowserPDFDownloads,
} from "@/lib/pdf-downloads";
export function PDFFolderSettings() {
  const [supported, setSupported] = useState(false),
    [selected, setSelected] = useState(false),
    [browserMode, setBrowserMode] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    function update() {
      if (active) {
        setSupported(supportsPDFFolder());
        setSelected(hasPDFFolder());
        setBrowserMode(usesBrowserPDFDownloads());
      }
    }
    update();
    void restoreBookkeeperFolder().then(update);
    window.addEventListener("bookkeeper:pdf-folder", update);
    return () => {
      active = false;
      window.removeEventListener("bookkeeper:pdf-folder", update);
    };
  }, []);
  async function choose() {
    try {
      await chooseBookkeeperFolder();
      setMessage(
        "Bookkeeper folder is ready. Its location is remembered when browser storage is available; your browser may ask for access again.",
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not create Bookkeeper folder.",
      );
    }
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">PDF download folder</h2>
      <p className="text-sm">
        {selected
          ? "PDFs save in your selected Bookkeeper folder."
          : browserMode
            ? "Using your browser's download location. No application folder will be created."
            : "On your first Download, choose Downloads or another parent folder. Bookkeeper is created inside it. You can also select an existing Bookkeeper folder."}
      </p>
      {supported ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void choose()}>
            {selected ? "Change folder" : "Create or select Bookkeeper folder"}
          </Button>
          {!browserMode && (
            <Button
              variant="secondary"
              onClick={() =>
                void useBrowserPDFDownloads().then(() =>
                  setMessage(
                    "Browser downloads selected. Set the location to Bookkeeper in browser settings if needed.",
                  ),
                )
              }
            >
              Use browser downloads instead
            </Button>
          )}
        </div>
      ) : (
        <p role="status" className="text-sm">
          Folder creation requires a full browser tab. Open Bookkeeper in Chrome
          or Edge; VS Code's embedded browser cannot use this folder workflow.
          Alternatively, set your browser download location to a Bookkeeper folder.
          A normal PDF download does not create a folder.
        </p>
      )}
      <p className="text-xs">
        Names: Date_Branch_Document_Reference.pdf. Repeated downloads use (2),
        (3), and so on.
      </p>
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </Card>
  );
}
