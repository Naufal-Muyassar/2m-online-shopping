import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  assistantAskResponseSchema,
  assistantHistoryResponseSchema,
  type AssistantAskRequest,
} from "@2m/shared";
import { api, errorMessage } from "../../lib/api";
import { useOpenChat } from "../../lib/queries";
import { useToast } from "../../lib/toast";

const LAST_BRANCH_KEY = "2m.last_branch";
const HISTORY_PAGE = 20;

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

/** Opens the chat with the admin of the last visited branch, or the chat list when no branch is known yet. */
export function useAdminChat() {
  const navigate = useNavigate();
  const toast = useToast();
  const open = useOpenChat();

  function start() {
    const branchId = localStorage.getItem(LAST_BRANCH_KEY);
    if (!branchId) {
      navigate("/chat");
      return;
    }
    open.mutate(
      { channel: "customer_admin", branch_id: branchId },
      { onSuccess: (t) => navigate(`/chat/${t.id}`), onError: (e) => toast("error", errorMessage(e)) },
    );
  }

  return { start, pending: open.isPending };
}
