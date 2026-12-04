import { onBeforeUnmount, ref } from "vue";

export interface UndoEntry {
  label: string;
  undo: () => Promise<void>;
}

/** 看板操作 8 秒悬浮撤销条状态管理。 */
export function useUndoBar(durationMs = 8000) {
  const entry = ref<UndoEntry | null>(null);
  const undoing = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function dismiss(): void {
    clearTimer();
    entry.value = null;
  }

  function show(next: UndoEntry): void {
    clearTimer();
    entry.value = next;
    timer = setTimeout(() => {
      if (!undoing.value) entry.value = null;
      timer = null;
    }, durationMs);
  }

  async function trigger(): Promise<boolean> {
    if (!entry.value || undoing.value) return false;
    const action = entry.value;
    clearTimer();
    undoing.value = true;
    try {
      await action.undo();
      entry.value = null;
      return true;
    } finally {
      undoing.value = false;
    }
  }

  onBeforeUnmount(() => {
    clearTimer();
  });

  return { entry, undoing, show, dismiss, trigger };
}
