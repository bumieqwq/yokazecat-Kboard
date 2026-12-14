import { onBeforeUnmount, ref } from "vue";
import { createRealtimeConnection, resolveWebSocketUrl } from "@kboard/api-client";
import { IS_DEMO_MODE, kbApi } from "../api";

function isGraphRelevantEvent(payload: unknown): boolean {
  if (typeof payload !== "object" || payload === null || !("kind" in payload)) return false;
  const kind = (payload as { kind?: unknown }).kind;
  if (typeof kind !== "string") return false;
  return (
    kind.startsWith("item.") ||
    kind.startsWith("project.") ||
    kind.startsWith("sprint.") ||
    kind.startsWith("release.") ||
    kind.startsWith("label.") ||
    kind === "board.updated"
  );
}

/** 订阅工作区通配频道 *，收到任意项目/任务变更后以 400ms 防抖静默刷新星图。 */
export function useGraphRealtime(onSilentRefresh: () => Promise<void>) {
  const connected = ref(IS_DEMO_MODE);
  const justSynced = ref(false);
  if (IS_DEMO_MODE) {
    return { connected, justSynced };
  }
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let badgeTimer: ReturnType<typeof setTimeout> | null = null;

  const wsUrl = resolveWebSocketUrl(kbApi.transport, "*", {
    protocol: window.location.protocol,
    host: window.location.host,
  });

  const connection = createRealtimeConnection({
    projectId: "*",
    wsUrl,
    createSocket: (url) => new WebSocket(url),
    requestTicket: () => kbApi.realtime.createWorkspaceTicket(),
    matchEvent: isGraphRelevantEvent,
    onConnectedChange: (value) => {
      connected.value = value;
    },
    onItemEvent: () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void onSilentRefresh().then(() => {
          justSynced.value = true;
          if (badgeTimer !== null) clearTimeout(badgeTimer);
          badgeTimer = setTimeout(() => {
            justSynced.value = false;
            badgeTimer = null;
          }, 2500);
        });
      }, 400);
    },
  });

  connection.start();

  onBeforeUnmount(() => {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    if (badgeTimer !== null) clearTimeout(badgeTimer);
    connection.stop();
  });

  return { connected, justSynced };
}
