import { createHttpTransport, type HttpTransport, type KboardClientOptions } from "./http.js";
import { createResources, type KboardResources } from "./resources.js";

export {
  KboardError,
  mapProblem,
  createHttpTransport,
  type FetchLike,
  type HttpTransport,
  type KboardClientOptions,
} from "./http.js";
export {
  createRealtimeConnection,
  resolveWebSocketUrl,
  type RealtimeClientOptions,
  type RealtimeConnection,
  type RealtimeMessage,
  type WebSocketLike,
} from "./realtime.js";
export { createResources, type KboardResources } from "./resources.js";

export type KboardClient = KboardResources & {
  readonly transport: HttpTransport;
};

export function createKboardClient(options: KboardClientOptions = {}): KboardClient {
  const transport = createHttpTransport(options);
  return {
    transport,
    ...createResources(transport),
  };
}
