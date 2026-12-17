"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, Info, AlertTriangle, X } from "lucide-react";

type Toast = { id: string; title: string; body?: string; tone?: string; action?: ReactNode; duration?: number };
const ToastContext = createContext<{ notify: (toast: Toast) => void; dismiss: (id: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = useCallback((id: string) => setItems((old) => old.filter((item) => item.id !== id)), []);
  const notify = useCallback((toast: Toast) => setItems((old) => old.some((item) => item.id === toast.id) ? old : [...old, toast]), []);
  return <ToastContext.Provider value={{ notify, dismiss }}>{children}<section aria-label="Notifications" className="pointer-events-none fixed bottom-5 right-4 z-[100] flex max-h-[85vh] w-[calc(100%-2rem)] flex-col gap-3 overflow-y-auto sm:right-6 sm:w-96">{items.slice(0, 3).map((item) => <ToastItem key={item.id} item={item} dismiss={dismiss} />)}</section></ToastContext.Provider>;
}

function ToastItem({ item, dismiss }: { item: Toast; dismiss: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (paused || expanded || item.duration === 0) return;
    const timer = window.setTimeout(() => dismiss(item.id), item.duration ?? 8000);
    return () => window.clearTimeout(timer);
  }, [item.id, item.duration, paused, expanded, dismiss]);
  const warning = item.tone === "warning" || item.tone === "critical";
  const Icon = warning ? AlertTriangle : item.tone === "success" ? CheckCircle2 : Info;
  return <div role={item.tone === "critical" ? "alert" : "status"} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }} className="pointer-events-auto rounded-xl border border-[#dce5e0] bg-white p-4 text-[#16261e] shadow-[0_8px_30px_rgba(22,38,30,0.14)]">
    <div className="flex items-start gap-3"><Icon size={19} className={`mt-0.5 shrink-0 ${warning ? "text-amber-700" : "text-[#07865e]"}`} /><div className="min-w-0 flex-1"><p className="text-sm font-semibold">{item.title}</p>{item.body && <p className={`mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-[#61756a] ${expanded ? "" : "line-clamp-2"}`}>{item.body}</p>}</div><button type="button" aria-label={`Dismiss ${item.title}`} onClick={() => dismiss(item.id)} className="shrink-0 rounded-md p-1 text-[#61756a] hover:bg-[#f0f5f2] focus-visible:outline-2 focus-visible:outline-emerald-600"><X size={16} /></button></div>
    {(item.body || item.action) && <div className="mt-3 flex flex-wrap items-center gap-3 pl-8 text-xs">{item.body && <button type="button" className="font-semibold text-[#056b4b] hover:underline" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? "Show less" : "Read message"}</button>}{item.action}</div>}
  </div>;
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast requires ToastProvider");
  return context;
}
