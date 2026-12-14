import { onBeforeUnmount, ref, toValue, watch, type MaybeRefOrGetter } from "vue";
import { createRealtimeConnection, resolveWebSocketUrl } from "@kboard/api-client";
import { IS_DEMO_MODE, kbApi } from "../api";

export function useRealtime(projectId: MaybeRefOrGetter<string>, refresh: () => Promise<void>) {
  const connected = ref(IS_DEMO_MODE);
  const lastSeq = ref(0);
  if (IS_DEMO_MODE) {
    return { connected, lastSeq };
  }
  let activeConnection: ReturnType<typeof createRealtimeConnection> | null = null;

  function stopActive(): void {
    if (activeConnection) {
      activeConnection.stop();
      activeConnection = null;
    }
    connected.value = false;
  }

  function startFor(pid: string): void {
    stopActive();
    if (!pid || pid === "*") return;
    const wsUrl = resolveWebSocketUrl(kbApi.transport, pid, {
      protocol: window.location.protocol,
      host: window.location.host,
    });
    const connection = createRealtimeConnection({
      projectId: pid,
      wsUrl,
      createSocket: (url) => new WebSocket(url),
      requestTicket: () => kbApi.realtime.createTicket(pid),
      onConnectedChange: (value) => {
        connected.value = value;
      },
      onSeq: (seq) => {
        lastSeq.value = seq;
      },
      onItemEvent: () => {
        void refresh();
      },
    });
    activeConnection = connection;
    connection.start();
  }

  watch(
    () => toValue(projectId),
    (pid) => {
      startFor(pid);
    },
    { immediate: true },
  );

  onBeforeUnmount(() => {
    stopActive();
  });

  return { connected, lastSeq };
}
