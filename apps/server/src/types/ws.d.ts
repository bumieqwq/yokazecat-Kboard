declare module "ws" {
  export interface RawData {
    toString(encoding?: string): string;
  }

  export interface WebSocket {
    readonly readyState: number;
    readonly bufferedAmount: number;
    readonly OPEN: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    on(event: "message", listener: (data: RawData) => void): this;
    on(event: "close", listener: (code: number, reason: RawData) => void): this;
    on(event: "error", listener: (error: Error) => void): this;
  }

  export class Client extends WebSocket {
    public constructor(
      address: string,
      options?: { headers?: Record<string, string> },
    );
    public terminate(): void;
    public on(event: "message", listener: (data: RawData) => void): this;
    public on(
      event: "close",
      listener: (code: number, reason: RawData) => void,
    ): this;
    public on(event: "error", listener: (error: Error) => void): this;
  }
  export { Client as default };
}
