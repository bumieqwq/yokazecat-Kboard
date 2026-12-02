export type ItemKind = "bug" | "task" | "feature" | "story" | "chore" | "spike" | "doc";
export type Priority = 0 | 1 | 2 | 3 | 4;
export type StatusCategory = "backlog" | "unstarted" | "started" | "completed" | "canceled";

export interface Project {
  id: string;
  path: string;
  name: string;
  state: "active" | "missing" | "archived";
  createdAt: string;
  lastOpenedAt: string | null;
}

export interface Item {
  id: string; seq: number; key: string; kind: ItemKind; title: string; body: string;
  statusId: string; priority: Priority; dueDate: string | null; rank: string;
  version: number; createdAt: string; updatedAt: string; closedAt: string | null;
  severity: number | null; slaResponseDue: string | null; slaResolveDue: string | null;
  firstResponseAt: string | null; sprintId: string | null; releaseId: string | null;
  labels?: Label[]; commentCount?: number;
}

export interface Label { id: string; name: string; color: string; }
export interface BoardColumn {
  id: string; name: string; category: StatusCategory; color: string; position: number;
  wipLimit: number | null; isDefault: boolean; count: number; items: Item[];
}
export interface ItemDetail extends Item {
  labels: Label[]; checklistProgress: { total: number; done: number }; commentCount: number;
  sprint: { id: string; name: string } | null; release: { id: string; name: string } | null;
  sla: { severity: number | null; responseDue: string | null; resolveDue: string | null;
    firstResponseAt: string | null; responseState: string | null; resolveState: string | null; state: string | null };
  fields?: ItemFieldValue[];
}
export type FieldType = "text" | "number" | "select" | "date";
export interface CustomField { id: string; key: string; name: string; type: FieldType; options: string[]; required: boolean; position: number; }
export interface ItemFieldValue { id: string; key: string; name: string; type: FieldType; value: string | null; }
export interface ItemTemplate { id: string; name: string; kind: ItemKind; titlePattern: string; body: string; fieldValues: Record<string, unknown>; labelNames: string[]; }
export interface Comment { id: string; body: string; createdAt: string; updatedAt?: string; }
export interface ChecklistEntry { id: string; content: string; done: boolean; position: number; }
export interface Activity { id: string; verb: string; data: Record<string, unknown>; createdAt: string; }
export interface Commit { sha: string; title: string; author: string; committedAt: string; }
