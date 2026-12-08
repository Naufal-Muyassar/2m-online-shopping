import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  assistantAskRequestSchema,
  assistantAskResponseSchema,
  assistantHistoryResponseSchema,
  type AssistantAskRequest,
} from "@2m/shared";
import { api, errorMessage } from "../../lib/api";
import { useOpenChat } from "../../lib/queries";
import { useToast } from "../../lib/toast";

const LAST_BRANCH_KEY = "2m.last_branch";
const HISTORY_PAGE = 20;

/** The branch the customer last shopped at; stock and shipping answers are about that one. */
export function lastBranchId(): string | undefined {
  const parsed = assistantAskRequestSchema.shape.branch_id.safeParse(localStorage.getItem(LAST_BRANCH_KEY) ?? undefined);
  return parsed.success ? parsed.data : undefined;
}

// Newest first, as the API returns it. The page reverses it to read top to bottom.
export const useAssistantHistory = () =>
  useInfiniteQuery({
    queryKey: ["assistant", "history"],
    queryFn: async ({ pageParam }) =>
      assistantHistoryResponseSchema.parse(
        (await api.get("/assistant/history", { params: { limit: HISTORY_PAGE, cursor: pageParam } })).data,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    // Questions asked on the page are shown from local state; a refetch mid-visit would show them twice.
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });

export const useAssistantAsk = () =>
  useMutation({
    mutationFn: async (input: AssistantAskRequest) =>
      assistantAskResponseSchema.parse((await api.post("/assistant/ask", input)).data),
  });

export type AdminChatTarget = { branchId?: string | null; orderId?: string | null };

/** Opens the chat with the admin of the given or last visited branch, or the chat list when no branch is known yet. */
export function useAdminChat(target: AdminChatTarget = {}) {
  const navigate = useNavigate();
  const toast = useToast();
  const open = useOpenChat();

  function start() {
    const branchId = target.branchId ?? lastBranchId();
    if (!branchId) {
      navigate("/chat");
      return;
    }
    open.mutate(
      { channel: "customer_admin", branch_id: branchId, order_id: target.orderId ?? undefined },
      { onSuccess: (t) => navigate(`/chat/${t.id}`), onError: (e) => toast("error", errorMessage(e)) },
    );
  }

  return { start, pending: open.isPending };
}
