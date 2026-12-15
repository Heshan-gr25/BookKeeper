"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  fetchCurrentUser,
  loginWithPassword,
  logoutSession,
  refreshAuthTokens,
} from "@/lib/api/auth";
import { clearStoredTokens, getStoredTokens, saveStoredTokens } from "@/lib/api/tokens";
import type { AuthTenant, AuthUser } from "@/lib/api/types";
import { workspaceKeys } from "@/hooks/use-workspace-queries";

interface WorkspaceSessionContextValue {
  checking: boolean;
  accessToken: string | null;
  user: AuthUser | null;
  tenant: AuthTenant | null;
  signIn: (tenantDomain: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const WorkspaceSessionContext = createContext<WorkspaceSessionContextValue | null>(null);

export function WorkspaceSessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<AuthTenant | null>(null);

  useEffect(() => {
    let active = true;
    async function restore() {
      const { accessToken: storedAccess, refreshToken: storedRefresh } = getStoredTokens();
      if (!storedAccess && !storedRefresh) return;

      if (storedAccess) {
        try {
          const me = await fetchCurrentUser(storedAccess);
          if (active) {
            setAccessToken(storedAccess);
            setUser(me.user);
            setTenant(me.tenant);
          }
          return;
        } catch {
          // Fall through to refresh.
        }
      }

      if (storedRefresh) {
        try {
          const refreshed = await refreshAuthTokens(storedRefresh);
          saveStoredTokens(refreshed.access_token, refreshed.refresh_token);
          if (active) {
            setAccessToken(refreshed.access_token);
            setUser(refreshed.user);
            setTenant(refreshed.tenant);
          }
          return;
        } catch {
          clearStoredTokens();
        }
      }
      clearStoredTokens();
    }

    void restore().finally(() => {
      if (active) setChecking(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (tenantDomain: string, email: string, password: string) => {
    const resp = await loginWithPassword(tenantDomain, email, password);
    saveStoredTokens(resp.access_token, resp.refresh_token);
    setAccessToken(resp.access_token);
    setUser(resp.user);
    setTenant(resp.tenant);
  }, []);

  const signOut = useCallback(async () => {
    const { refreshToken } = getStoredTokens();
    clearStoredTokens();
    if (refreshToken) {
      try {
        await logoutSession(refreshToken);
      } catch {
        // Already cleared locally.
      }
    }
    setAccessToken(null);
    setUser(null);
    setTenant(null);
    queryClient.removeQueries({ queryKey: workspaceKeys.all });
  }, [queryClient]);

  return (
    <WorkspaceSessionContext.Provider
      value={{ checking, accessToken, user, tenant, signIn, signOut }}
    >
      {children}
    </WorkspaceSessionContext.Provider>
  );
}

export function useWorkspaceSession(): WorkspaceSessionContextValue {
  const ctx = useContext(WorkspaceSessionContext);
  if (!ctx) {
    throw new Error("useWorkspaceSession must be used inside WorkspaceSessionProvider");
  }
  return ctx;
}
