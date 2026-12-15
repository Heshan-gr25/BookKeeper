"use client";

import type { ReactNode } from "react";

export default function AdminTemplate({ children }: { children: ReactNode }) {
  return <div className="page-transition">{children}</div>;
}
