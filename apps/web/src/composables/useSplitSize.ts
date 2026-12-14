import { ref, watch, type Ref } from "vue";

export function useSplitSize(
  storageKey: string,
  defaultSize: number,
  min = 0.14,
  max = 0.42,
): Ref<number> {
  let initial = defaultSize;
  try {
    const raw = Number(window.localStorage.getItem(storageKey));
    if (Number.isFinite(raw) && raw >= min && raw <= max) {
      initial = raw;
    }
  } catch {
    /* ignore storage errors */
  }
  const size = ref(initial);
  watch(size, (val) => {
    try {
      window.localStorage.setItem(storageKey, String(Number(val.toFixed(4))));
    } catch {
      /* ignore storage errors */
    }
  });
  return size;
}
