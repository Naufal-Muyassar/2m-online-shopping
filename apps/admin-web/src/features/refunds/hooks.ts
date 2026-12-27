import { useQuery } from "@tanstack/react-query";
import type { AdminRefundsResponse } from "@2m/shared";
import { api } from "../../lib/api";
import { useBranch } from "../branch-config/BranchProvider";

export type RefundsState = "open" | "completed";
export const REFUNDS_KEY = "admin-refunds";

export function useRefunds(state: RefundsState, pollMs = 15_000) {
  const { branchId } = useBranch();
  return useQuery({
    queryKey: [REFUNDS_KEY, branchId, state],
    enabled: !!branchId,
    refetchInterval: pollMs,
    queryFn: async () =>
      (await api.get<AdminRefundsResponse>("/admin/refunds", { params: { branch_id: branchId, state } })).data.refunds,
  });
}
