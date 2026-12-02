import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export async function writeFileAtomic(filename: string, contents: string): Promise<void> {
  await mkdir(dirname(filename), { recursive: true });
  const temporary = join(dirname(filename), `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, contents, { encoding: "utf8", flag: "wx" });
    await rename(temporary, filename);
  } catch (error: unknown) {
    await rm(temporary, { force: true });
    throw error;
  }
}
