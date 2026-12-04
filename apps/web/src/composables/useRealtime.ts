import { onBeforeUnmount, ref } from "vue";
import { createRealtimeConnection, resolveWebSocketUrl } from "@kboard/api-client";
import { kbApi } from "../api";

export function useRealtime(projectId: string, refresh: () => Promise<void>) {
  const connected = ref(false);
  const lastSeq = ref(0);

  const wsUrl = resolveWebSocketUrl(kbApi.transport, projectId, {
    protocol: window.location.protocol,
    host: window.location.host,
  });

  const connection = createRealtimeConnection({
    projectId,
    wsUrl,
    createSocket: (url) => new WebSocket(url),
    requestTicket: () => kbApi.realtime.createTicket(projectId),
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

  connection.start();
  onBeforeUnmount(() => {
    connection.stop();
  });

  return { connected, lastSeq };
}
