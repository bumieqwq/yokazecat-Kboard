import { randomUUID } from "node:crypto";

interface TicketRecord {
  projectId: string;
  expiresAt: number;
}

const TICKET_TTL_MS = 60_000;

export class TicketStore {
  private readonly tickets = new Map<string, TicketRecord>();

  public issue(
    projectId: string,
    now = Date.now(),
  ): {
    ticket: string;
    expiresAt: string;
  } {
    for (const [ticket, record] of this.tickets) {
      if (record.expiresAt <= now) this.tickets.delete(ticket);
    }
    const ticket = randomUUID();
    const expiresAt = now + TICKET_TTL_MS;
    this.tickets.set(ticket, { projectId, expiresAt });
    return { ticket, expiresAt: new Date(expiresAt).toISOString() };
  }

  public pendingCount(): number {
    return this.tickets.size;
  }

  public consume(ticket: string, projectId: string, now = Date.now()): boolean {
    const record = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    return Boolean(
      record && record.expiresAt > now && record.projectId === projectId,
    );
  }
}
