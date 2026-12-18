"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AuditParams,
  adminCreateFirm,
  adminListAuditLogs,
  adminListExpiringSubscriptions,
  adminListSubscriptions,
  adminAssignmentTenants,
  adminListFirms,
  adminListUsers,
  adminUpdateTenantStatus,
  adminUpdateUserStatus,
} from "@/lib/api/admin";
import { fetchHealth } from "@/lib/api/auth";

export const adminKeys = {
  all: ["admin"] as const,
  firms: () => [...adminKeys.all, "firms"] as const,
  users: () => [...adminKeys.all, "users"] as const,
  subscriptions: () => [...adminKeys.all, "subscriptions"] as const,
  auditLogs: (filters?: AuditParams) =>
    [...adminKeys.all, "auditLogs", filters ?? {}] as const,
  expiringSubscriptions: (days: number) => [...adminKeys.all, "expiringSubscriptions", days] as const,
  health: () => [...adminKeys.all, "health"] as const,
};

export function useAdminFirms(accessToken: string | null) {
  return useQuery({
    queryKey: adminKeys.firms(),
    queryFn: () => adminListFirms(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useAdminUsers(accessToken: string | null) {
  return useQuery({
    queryKey: adminKeys.users(),
    queryFn: () => adminListUsers(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useAdminAuditLogs(
  accessToken: string | null,
  params?: AuditParams
) {
  return useQuery({
    queryKey: adminKeys.auditLogs(params),
    queryFn: () => adminListAuditLogs(accessToken!, params),
    enabled: Boolean(accessToken),
  });
}

export function useAdminExpiringSubscriptions(accessToken: string | null, days = 30) {
  return useQuery({
    queryKey: adminKeys.expiringSubscriptions(days),
    queryFn: () => adminListExpiringSubscriptions(accessToken!, days),
    enabled: Boolean(accessToken),
  });
}

export function useAdminSubscriptions(accessToken: string | null) {
  return useQuery({
    queryKey: adminKeys.subscriptions(),
    queryFn: () => adminListSubscriptions(accessToken!),
    enabled: Boolean(accessToken),
  });
}

export function useApiHealth(enabled = true) {
  return useQuery({
    queryKey: adminKeys.health(),
    queryFn: fetchHealth,
    enabled,
    staleTime: 30_000,
  });
}

export function useCreateFirmMutation(accessToken: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      companyName: string;
      domain: string;
      email: string;
      password: string;
      businesses?: { name: string; branches: string[] }[];
      maxBusinesses?: number;
      maxBranches?: number;
      maxUsers?: number;
    }) =>
      adminCreateFirm(
        accessToken!,
        payload.companyName,
        payload.domain,
        payload.email,
        payload.password,
        payload.businesses,
        {
          maxBusinesses: payload.maxBusinesses,
          maxBranches: payload.maxBranches,
          maxUsers: payload.maxUsers,
        }
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.firms() });
      void queryClient.invalidateQueries({ queryKey: adminKeys.users() });
    },
  });
}

export function useUpdateTenantStatusMutation(accessToken: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { tenantId: string; status: "active" | "inactive" | "suspended" }) =>
      adminUpdateTenantStatus(accessToken!, payload.tenantId, payload.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.firms() });
    },
  });
}

export function useUpdateUserStatusMutation(accessToken: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { userId: string; status: "active" | "inactive" }) =>
      adminUpdateUserStatus(accessToken!, payload.userId, payload.status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.users() });
    },
  });
}

export function useAssignmentTenants(accessToken: string) {
  return useQuery({
    queryKey: [...adminKeys.all, "assignment-tenants"],
    queryFn: () => adminAssignmentTenants(accessToken),
    enabled: Boolean(accessToken),
  });
}
