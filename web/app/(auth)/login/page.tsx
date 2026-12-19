"use client";

import { useRouter } from "next/navigation";
import { LoginScreen } from "@/features/auth/login-screen";

export default function WorkspaceLoginPage() {
  const router = useRouter();

  return <LoginScreen onAuthenticated={() => router.push("/")} />;
}
