import { onBeforeUnmount, onMounted, type ComputedRef } from "vue";

interface ShortcutOptions {
  onCreate?: () => void;
  onQuickCapture?: () => void;
  onCommand?: () => void;
  onSearch?: () => void;
  onEscape?: () => void;
  canCreate?: boolean | ComputedRef<boolean>;
  canSearch?: boolean | ComputedRef<boolean>;
}

export function useShortcuts(options: ShortcutOptions = {}): void {
  const enabled = (value: boolean | ComputedRef<boolean> | undefined): boolean =>
    value === undefined || (typeof value === "boolean" ? value : value.value);
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") { options.onEscape?.(); return; }
    if (isEditable(event.target) || hasOpenDialog()) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault(); options.onCommand?.(); return;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "n") {
      event.preventDefault(); options.onQuickCapture?.(); return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "n" && enabled(options.canCreate)) {
      event.preventDefault(); options.onCreate?.(); return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key === "/" && enabled(options.canSearch)) {
      event.preventDefault(); options.onSearch?.();
    }
  };
  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || !!target.closest("input, textarea, select, [contenteditable='true']"));
}

function hasOpenDialog(): boolean {
  return [...document.querySelectorAll<HTMLElement>("[role='dialog'], .n-modal")].some((element) => {
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getBoundingClientRect().width > 0;
  });
}
