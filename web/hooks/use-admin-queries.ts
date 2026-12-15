"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adminCreateFirm,
  adminListFirms,
  adminListUsers,
  adminUpdateTenantStatus,
} from "@/lib/api/admin";
import type { OnboardFirmFormValues } from "@/lib/validation/schemas";

export const adminKeys = {
  all: ["admin"] as const,
  firms: () => [...adminKeys.all, "firms"] as const,
  users: () => [...adminKeys.all, "users"] as const,
};

export function useAdminFirms(accessToken: string) {
  return useQuery({
    queryKey: adminKeys.firms(),
    queryFn: () => adminListFirms(accessToken),
    enabled: Boolean(accessToken),
  });
}

export function useAdminUsers(accessToken: string) {
  return useQuery({
    queryKey: adminKeys.users(),
    queryFn: () => adminListUsers(accessToken),
    enabled: Boolean(accessToken),
  });
}

export function useCreateFirmMutation(accessToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: OnboardFirmFormValues) =>
      adminCreateFirm(
        accessToken,
        values.companyName,
        values.domain,
        values.email,
        values.password
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.firms() });
    },
  });
}

export function useUpdateTenantStatusMutation(accessToken: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      tenantId,
      status,
    }: {
      tenantId: string;
      status: "active" | "inactive" | "suspended";
    }) => adminUpdateTenantStatus(accessToken, tenantId, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKeys.firms() });
    },
  });
}
