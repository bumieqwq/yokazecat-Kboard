import { DomainError } from "@kboard/shared";

const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = ALPHABET.length;

/**
 * 返回严格位于 prev 与 next 之间的字典序 rank。
 * prev/next 为 null 表示列首/列尾。
 *
 * 纯函数，无 I/O；调用方须在写事务内使用，保证与插入的原子性。
 */
export function rankBetween(
  prev: string | null,
  next: string | null,
): string {
  let prefix = "";
  let index = 0;

  while (index < 128) {
    const lower =
      prev !== null && index < prev.length ? digit(prev[index] ?? "0") : 0;
    const upper =
      next !== null && index < next.length ? digit(next[index] ?? "z") : BASE;

    if (upper - lower > 1) {
      const middle = Math.floor((lower + upper) / 2);
      const candidate = `${prefix}${ALPHABET[middle] ?? "V"}`;
      if (
        (prev === null || candidate > prev) &&
        (next === null || candidate < next)
      ) {
        return candidate;
      }
    }

    prefix += ALPHABET[lower] ?? "0";
    index += 1;
  }

  throw new DomainError("VALIDATION_FAILED", "无法为条目生成排序位置", {
    field: "rank",
  });
}

function digit(character: string): number {
  const value = ALPHABET.indexOf(character);
  return value < 0 ? 0 : value;
}
