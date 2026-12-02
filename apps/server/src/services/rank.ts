const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = ALPHABET.length;

/** 返回 prev 与 next 之间的字典序 rank；空边界可用于列首与列尾。 */
export function rankBetween(prev: string | null, next: string | null): string {
  let prefix = "";
  let index = 0;
  while (index < 128) {
    const lower = prev !== null && index < prev.length ? digit(prev[index] ?? "0") : 0;
    const upper = next !== null && index < next.length ? digit(next[index] ?? "z") : BASE;
    if (upper - lower > 1) {
      const candidate = `${prefix}${ALPHABET[Math.floor((lower + upper) / 2)] ?? "V"}`;
      if ((prev === null || candidate > prev) && (next === null || candidate < next)) return candidate;
    }
    prefix += ALPHABET[lower] ?? "0";
    index += 1;
  }
  throw new DomainError("VALIDATION_FAILED", "无法为条目生成排序位置", { field: "rank" });
}

function digit(character: string): number {
  const value = ALPHABET.indexOf(character);
  return value < 0 ? 0 : value;
}
import { DomainError } from "@kboard/shared";
