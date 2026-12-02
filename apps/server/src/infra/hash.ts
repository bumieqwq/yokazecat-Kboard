import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import type { Readable } from "node:stream";

/** 以固定大小的数据块计算文件 SHA-256。 */
export async function sha256File(filename: string): Promise<string> {
  return sha256Stream(createReadStream(filename));
}

/** 对可读流执行流式 SHA-256。 */
export async function sha256Stream(stream: Readable): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest("hex");
}
