import { readonly, ref } from "vue";

export interface TopbarRealtimeState {
  active: boolean;
  connected: boolean;
}

const realtime = ref<TopbarRealtimeState>({ active: false, connected: false });

export function useTopbar() {
  function setRealtime(state: TopbarRealtimeState): void {
    realtime.value = state;
  }

  function clearRealtime(): void {
    realtime.value = { active: false, connected: false };
  }

  return {
    realtime: readonly(realtime),
    setRealtime,
    clearRealtime,
  };
}
