import type { WebSocket } from "ws";
import type { DomainEvent, EventBus } from "../infra/event-bus.js";

export interface RealtimeEnvelope {
  v: 1;
  type: "event";
  seq: number;
  ts: string;
  projectId: string;
  payload: DomainEvent;
}

interface Connection {
  projectId: string;
  socket: WebSocket;
}

const DEFAULT_BUFFER_SIZE = 500;
const MAX_BUFFERED_BYTES = 1_048_576;

export class RealtimeHub {
  private readonly sequences = new Map<string, number>();
  private readonly buffers = new Map<string, RealtimeEnvelope[]>();
  private readonly connections = new Set<Connection>();
  private readonly unsubscribe: () => void;
  private readonly bufferSize = Math.max(
    1,
    Number(process.env.REALTIME_BUFFER_SIZE ?? DEFAULT_BUFFER_SIZE),
  );

  public constructor(
    bus: EventBus,
    private readonly warn: (projectId: string) => void = () => undefined,
  ) {
    this.unsubscribe = bus.subscribe((event) => this.publish(event));
  }

  public currentSeq(projectId: string): number {
    return this.sequences.get(projectId) ?? 0;
  }

  public register(projectId: string, socket: WebSocket): () => void {
    const connection = { projectId, socket };
    this.connections.add(connection);
    return () => this.connections.delete(connection);
  }

  public replay(
    projectId: string,
    lastSeq: number,
    send: (message: object) => void,
  ): void {
    const buffer = this.buffers.get(projectId) ?? [];
    const latest = this.currentSeq(projectId);
    const first = buffer[0]?.seq ?? latest + 1;
    if (lastSeq < first - 1 || (buffer.length === 0 && lastSeq > latest)) {
      send({ v: 1, type: "resync", payload: { reason: "buffer-overflow" } });
      return;
    }
    const missed = buffer.filter((event) => event.seq > lastSeq);
    if (missed.length === 0) return;
    send({
      v: 1,
      type: "replay",
      payload: { from: missed[0]?.seq, to: missed.at(-1)?.seq },
    });
    for (const event of missed) send(event);
  }

  public close(): void {
    this.unsubscribe();
    for (const connection of this.connections) {
      if (connection.socket.readyState === connection.socket.OPEN) {
        connection.socket.send(
          JSON.stringify({
            v: 1,
            type: "bye",
            payload: { reason: "shutdown" },
          }),
        );
        connection.socket.close(1001, "shutdown");
      }
    }
    this.connections.clear();
  }

  private publish(payload: DomainEvent): void {
    const seq = this.currentSeq(payload.projectId) + 1;
    this.sequences.set(payload.projectId, seq);
    const envelope: RealtimeEnvelope = {
      v: 1,
      type: "event",
      seq,
      ts: new Date().toISOString(),
      projectId: payload.projectId,
      payload,
    };
    const buffer = this.buffers.get(payload.projectId) ?? [];
    buffer.push(envelope);
    if (buffer.length > this.bufferSize) buffer.shift();
    this.buffers.set(payload.projectId, buffer);
    for (const connection of this.connections) {
      if (
        connection.projectId !== payload.projectId ||
        connection.socket.readyState !== connection.socket.OPEN
      )
        continue;
      if (connection.socket.bufferedAmount > MAX_BUFFERED_BYTES)
        this.warn(payload.projectId);
      try {
        connection.socket.send(JSON.stringify(envelope));
      } catch {
        this.warn(payload.projectId);
        this.connections.delete(connection);
      }
    }
  }
}
