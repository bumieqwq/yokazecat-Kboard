export interface Actor {
  type: "user" | "agent";
  id?: string;
  tokenId?: string;
}
export function activityActor(actor: Actor = { type: "user" }): { actorType: "user" | "agent"; actorId: string } {
  return { actorType: actor.type, actorId: actor.type === "agent" ? `mcp:${actor.id ?? actor.tokenId ?? "unknown"}` : actor.id ?? "local" };
}
