import { computed, ref, watch } from "vue";

export type ThemeMode = "system" | "light" | "dark";
const mode = ref<ThemeMode>(readMode());
const systemDark = ref(typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true);
export const activeTheme = computed(() => mode.value === "system" ? (systemDark.value ? "dark" : "light") : mode.value);
export const isDarkTheme = computed(() => activeTheme.value === "dark");

if (typeof window !== "undefined") {
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  media?.addEventListener("change", (event) => { systemDark.value = event.matches; });
  watch([mode, activeTheme], ([selected, active]) => {
    document.documentElement.dataset.theme = active;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = active === "dark" ? "#0F1115" : "#F5F7F9";
    try { window.localStorage.setItem("kb.theme", selected); } catch { /* Storage may be unavailable in private contexts. */ }
  }, { immediate: true });
}

export function useTheme(): { mode: typeof mode; activeTheme: typeof activeTheme; isDark: typeof isDarkTheme; cycle: () => void } {
  function cycle(): void {
    mode.value = mode.value === "system" ? "light" : mode.value === "light" ? "dark" : "system";
  }
  return { mode, activeTheme, isDark: isDarkTheme, cycle };
}

function readMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const value = window.localStorage.getItem("kb.theme");
    return value === "light" || value === "dark" || value === "system" ? value : "system";
  } catch { return "system"; }
}
