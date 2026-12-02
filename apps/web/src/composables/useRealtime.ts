import { onBeforeUnmount, ref } from "vue";
import { api } from "../api";

interface Ticket { ticket: string; expiresAt: string; }
interface RealtimeMessage { type?: string; seq?: number; payload?: unknown; }

export function useRealtime(projectId: string, refresh: () => Promise<void>) {
  const connected = ref(false);
  const lastSeq = ref(0);
  let socket: WebSocket | null = null; let retryTimer = 0; let stopped = false;
  async function connect(): Promise<void> {
    if (stopped) return;
    try {
      await api.post<Ticket>(`/api/v1/projects/${projectId}/ws-ticket`);
      const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${scheme}//${window.location.host}/ws?projectId=${encodeURIComponent(projectId)}`);
      socket.onopen = () => { connected.value = true; socket?.send(JSON.stringify({ v: 1, type: "resume", payload: { lastSeq: lastSeq.value } })); };
      socket.onmessage = (event: MessageEvent<string>) => {
        let message: RealtimeMessage;
        try { message = JSON.parse(event.data) as RealtimeMessage; } catch { return; }
        if (typeof message.seq === "number") lastSeq.value = Math.max(lastSeq.value, message.seq);
        if (message.type === "resync" || message.type === "event" && isItemEvent(message.payload)) window.setTimeout(() => { void refresh(); }, 80);
      };
      socket.onclose = () => { connected.value = false; if (!stopped) retryTimer = window.setTimeout(() => void connect(), 1200); };
      socket.onerror = () => socket?.close();
    } catch { connected.value = false; retryTimer = window.setTimeout(() => void connect(), 1600); }
  }
  void connect();
  onBeforeUnmount(() => { stopped = true; window.clearTimeout(retryTimer); socket?.close(); });
  return { connected, lastSeq };
}

function isItemEvent(payload: unknown): boolean {
  return typeof payload === "object" && payload !== null && "kind" in payload && typeof payload.kind === "string" && payload.kind.startsWith("item.");
}
