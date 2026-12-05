import type { WsTicketDto } from "@kboard/shared";
import type { HttpTransport } from "./http.js";

export interface RealtimeMessage {
  type?: string;
  seq?: number;
  payload?: unknown;
}

export interface WebSocketLike {
  addEventListener(type: "open", listener: () => void): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close", listener: () => void): void;
  addEventListener(type: "error", listener: () => void): void;
  send(data: string): void;
  close(): void;
}

export interface RealtimeClientOptions {
  projectId: string;
  wsUrl: string;
  createSocket: (url: string) => WebSocketLike;
  requestTicket: () => Promise<WsTicketDto>;
  onConnectedChange: (connected: boolean) => void;
  onSeq?: (seq: number) => void;
  onItemEvent: () => void;
  matchEvent?: (payload: unknown) => boolean;
}

export interface RealtimeConnection {
  start(): void;
  stop(): void;
}

export function resolveWebSocketUrl(
  transport: HttpTransport,
  projectId: string,
  fallbackOrigin?: { protocol: string; host: string },
): string {
  const path = `/ws?projectId=${encodeURIComponent(projectId)}`;
  if (transport.baseUrl && /^https?:\/\//i.test(transport.baseUrl)) {
    const parsed = new URL(transport.baseUrl);
    const scheme = parsed.protocol === "https:" ? "wss:" : "ws:";
    return `${scheme}//${parsed.host}${path}`;
  }
  const protocol = fallbackOrigin?.protocol ?? "http:";
  const host = fallbackOrigin?.host ?? "127.0.0.1:3100";
  const scheme = protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${host}${path}`;
}

export function createRealtimeConnection(options: RealtimeClientOptions): RealtimeConnection {
  let socket: WebSocketLike | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let lastSeq = 0;

  async function connect(): Promise<void> {
    if (stopped) return;
    try {
      await options.requestTicket();
      if (stopped) return;
      socket = options.createSocket(options.wsUrl);
      socket.addEventListener("open", () => {
        options.onConnectedChange(true);
        socket?.send(JSON.stringify({ v: 1, type: "resume", payload: { lastSeq } }));
      });
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return;
        let message: RealtimeMessage;
        try {
          message = JSON.parse(event.data) as RealtimeMessage;
        } catch {
          return;
        }
        if (typeof message.seq === "number") {
          lastSeq = Math.max(lastSeq, message.seq);
          options.onSeq?.(lastSeq);
        }
        const matchesEvent = options.matchEvent ?? isItemEvent;
        if (
          message.type === "resync" ||
          (message.type === "event" && matchesEvent(message.payload))
        ) {
          if (refreshTimer !== null) clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => {
            options.onItemEvent();
          }, 80);
        }
      });
      socket.addEventListener("close", () => {
        options.onConnectedChange(false);
        if (!stopped) {
          retryTimer = setTimeout(() => {
            void connect();
          }, 1200);
        }
      });
      socket.addEventListener("error", () => {
        socket?.close();
      });
    } catch {
      options.onConnectedChange(false);
      if (!stopped) {
        retryTimer = setTimeout(() => {
          void connect();
        }, 1600);
      }
    }
  }

  return {
    start() {
      stopped = false;
      void connect();
    },
    stop() {
      stopped = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      socket?.close();
      socket = null;
    },
  };
}

function isItemEvent(payload: unknown): boolean {
  if (typeof payload !== "object" || payload === null || !("kind" in payload)) return false;
  const kind = (payload as { kind?: unknown }).kind;
  return typeof kind === "string" && (kind.startsWith("item.") || kind === "board.updated");
}
