import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import {
  Zip,
  ZipPassThrough,
  Unzip,
  UnzipInflate,
  UnzipPassThrough,
} from "fflate";
import { DomainError } from "@kboard/shared";

const DEFAULT_MAX_ENTRIES = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const DEFAULT_MAX_FILE_BYTES = 512 * 1024 * 1024;
const DEFAULT_MAX_RATIO = 100;
const ALLOWED_ROOTS = new Set([
  "manifest.json",
  "project.json",
  "project.db",
  "README.md",
]);
const WORKSPACE_ALLOWED_ROOTS = new Set([
  "manifest.json",
  "workspace.json",
  "registry.db",
  "README.md",
]);
const WORKSPACE_PROJECT_ENTRY_PATTERN =
  /^projects\/[a-z0-9-]{1,64}\/(?:project\.json|project\.db|attachments\/.+)$/;

export interface ZipPolicy {
  allowEntry(name: string): boolean;
  requiredEntries: readonly string[];
}

export const PROJECT_ZIP_POLICY: ZipPolicy = {
  allowEntry: (name) => ALLOWED_ROOTS.has(name) || name.startsWith("attachments/"),
  requiredEntries: ["manifest.json", "project.json", "project.db", "README.md"],
};

export const WORKSPACE_ZIP_POLICY: ZipPolicy = {
  allowEntry: (name) =>
    WORKSPACE_ALLOWED_ROOTS.has(name) || WORKSPACE_PROJECT_ENTRY_PATTERN.test(name),
  requiredEntries: ["manifest.json", "workspace.json", "registry.db", "README.md"],
};

export interface ZipEntrySource {
  name: string;
  filename: string;
}

/** 将多个文件以 fflate 流式写入 ZIP。 */
export async function writeZip(
  filename: string,
  entries: ZipEntrySource[],
  policy: ZipPolicy = PROJECT_ZIP_POLICY,
): Promise<void> {
  const limits = getLimits();
  if (entries.length > limits.entries) throw invalid("备份条目过多");
  const output = createWriteStream(filename, { flags: "wx" });
  let failure: Error | undefined;
  let drain: Promise<unknown> | undefined;
  let reportOutputFailure: (error: Error) => void = () => undefined;
  const outputFailure = new Promise<Error>((resolve) => {
    reportOutputFailure = resolve;
  });
  const closed = new Promise<void>((resolve) => {
    output.once("close", resolve);
  });
  output.on("error", (error: Error) => {
    failure = error;
    reportOutputFailure(error);
  });
  let total = 0;
  const zip = new Zip((error, data, final) => {
    if (error) failure = error;
    else if (data && !output.write(data) && !drain) {
      drain = new Promise<void>((resolve) => {
        const onDrain = (): void => {
          resolve();
        };
        output.once("drain", onDrain);
      });
    }
    if (final) output.end();
  });
  try {
    for (const entry of entries) {
      validateEntryName(entry.name, policy);
      const size = (await stat(entry.filename)).size;
      total += size;
      if (size > limits.fileBytes || total > limits.bytes)
        throw invalid("备份文件大小超限");
      const file = new ZipPassThrough(entry.name);
      zip.add(file);
      for await (const chunk of createReadStream(entry.filename)) {
        if (failure) throw failure;
        file.push(chunk as Uint8Array, false);
        if (drain)
          await Promise.race([
            drain,
            outputFailure.then((error) => {
              throw error;
            }),
          ]);
        drain = undefined;
      }
      file.push(new Uint8Array(), true);
    }
    zip.end();
    await Promise.race([
      closed,
      outputFailure.then((error) => {
        throw error;
      }),
    ]);
    if (failure) throw failure;
  } catch (error: unknown) {
    output.destroy();
    await rm(filename, { force: true });
    throw backupInvalid(error);
  }
}

/** 将 ZIP 流式展开到临时目录，并在写入前验证条目和资源上限。 */
export async function extractZip(
  filename: string,
  destination: string,
  policy: ZipPolicy = PROJECT_ZIP_POLICY,
): Promise<string[]> {
  const limits = getLimits();
  const names: string[] = [];
  const pending: Promise<void>[] = [];
  let total = 0;
  let failure: Error | undefined;
  await mkdir(destination, { recursive: false });
  const unzip = new Unzip((file) => {
    try {
      validateEntryName(file.name, policy);
      names.push(file.name);
      if (names.length > limits.entries) throw invalid("备份条目过多");
      unzip.register(file.compression === 0 ? UnzipPassThrough : UnzipInflate);
      const target = resolve(destination, ...file.name.split("/"));
      if (!target.startsWith(`${resolve(destination)}${sep}`))
        throw invalid("备份条目路径越界");
      pending.push(
        mkdir(dirname(target), { recursive: true }).then(async () => {
          const writer = createWriteStream(target, { flags: "wx" });
          let size = 0;
          let writes = Promise.resolve();
          let writerFailure: Error | undefined;
          let reportWriterFailure: (error: Error) => void = () => undefined;
          const writerFailurePromise = new Promise<Error>((resolve) => {
            reportWriterFailure = resolve;
          });
          writer.on("error", (error: Error) => {
            writerFailure = error;
            reportWriterFailure(error);
          });
          const closed = new Promise<void>((resolve) => {
            writer.once("close", resolve);
          });
          file.ondata = (error, chunk, final) => {
            if (error) {
              failure = error;
              writer.destroy(error);
              return;
            }
            size += chunk.length;
            total += chunk.length;
            if (size > limits.fileBytes || total > limits.bytes) {
              failure = invalid("备份解压大小超限");
              writer.destroy(failure);
              return;
            }
            writes = writes.then(async () => {
              if (writerFailure) throw writerFailure;
              if (!writer.write(chunk))
                await Promise.race([
                  new Promise<void>((resolve) => writer.once("drain", resolve)),
                  writerFailurePromise.then((writerError) => {
                    throw writerError;
                  }),
                ]);
              if (final) writer.end();
            });
          };
          file.start();
          await writes;
          await Promise.race([
            closed,
            writerFailurePromise.then((writerError) => {
              throw writerError;
            }),
          ]);
          if (writerFailure) throw writerFailure;
          {
            const compressed = file.size;
            if (
              compressed !== undefined &&
              compressed > 0 &&
              size / compressed > limits.ratio
            )
              throw invalid("备份压缩比超限");
          }
        }),
      );
    } catch (error: unknown) {
      failure = backupInvalid(error);
    }
  });
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  try {
    for await (const chunk of createReadStream(filename)) {
      if (failure) throw failure;
      unzip.push(chunk as Uint8Array);
    }
    unzip.push(new Uint8Array(), true);
    await Promise.all(pending);
    if (failure) throw failure;
    validateRequiredEntries(names, policy);
    return names;
  } catch (error: unknown) {
    await rm(destination, { recursive: true, force: true });
    throw backupInvalid(error);
  }
}

export function validateEntryName(
  name: string,
  policy: ZipPolicy = PROJECT_ZIP_POLICY,
): void {
  if (
    !name ||
    /[\u0000-\u001f\u007f]/.test(name) ||
    name.startsWith("/") ||
    name.includes("\\") ||
    /^[a-zA-Z]:/.test(name) ||
    name.split("/").some((part) => part === ".." || part === "." || part === "")
  ) {
    throw invalid("备份包含不安全的条目路径");
  }
  if (!policy.allowEntry(name))
    throw invalid("备份包含不允许的条目");
}

function validateRequiredEntries(names: string[], policy: ZipPolicy): void {
  for (const required of policy.requiredEntries) {
    if (!names.includes(required)) throw invalid(`备份缺少 ${required}`);
  }
  if (new Set(names).size !== names.length) throw invalid("备份包含重复条目");
}

function getLimits(): {
  entries: number;
  bytes: number;
  fileBytes: number;
  ratio: number;
} {
  return {
    entries: envLimit("BACKUP_MAX_ENTRIES", DEFAULT_MAX_ENTRIES),
    bytes: envLimit("BACKUP_MAX_BYTES", DEFAULT_MAX_BYTES),
    fileBytes: envLimit("BACKUP_MAX_FILE_BYTES", DEFAULT_MAX_FILE_BYTES),
    ratio: envLimit("BACKUP_MAX_RATIO", DEFAULT_MAX_RATIO),
  };
}

function envLimit(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function invalid(message: string): DomainError {
  return new DomainError("BACKUP_INVALID", message, { field: "backup" });
}

function backupInvalid(error: unknown): DomainError {
  return error instanceof DomainError
    ? error
    : invalid("备份 ZIP 无法读取或写入");
}
