import { computed, ref } from "vue";
import { kbApi } from "../api";
import type { NotificationCategory, NotificationItem } from "../api/types";
import { webModules } from "../modules";

const DESKTOP_NOTIFY_KEY = "kboard:desktop-notifications";

const notifications = ref<NotificationItem[]>([]);
const unreadCount = ref(0);
const total = ref(0);
const loading = ref(false);
const loadError = ref("");
const scanning = ref(false);
const drawerOpen = ref(false);
const desktopEnabled = ref(loadDesktopPreference());
let lastKnownTopId: string | null = null;

function loadDesktopPreference(): boolean {
  try {
    return window.localStorage.getItem(DESKTOP_NOTIFY_KEY) === "1";
  } catch {
    return false;
  }
}

function maybeFireDesktopNotification(item: NotificationItem): void {
  if (!desktopEnabled.value) return;
  if (typeof window === "undefined" || typeof window.Notification === "undefined") return;
  if (window.Notification.permission !== "granted") return;
  try {
    new window.Notification(item.title, {
      body: item.body || item.projectName,
      tag: item.id,
    });
  } catch {
    /* ignore browser notification errors */
  }
}

export function useNotifications() {
  const enabled = computed(() => webModules.isEnabled("mod.notifications"));

  async function load(
    query: { unreadOnly?: boolean; category?: NotificationCategory } = {},
    options: { silent?: boolean; notifyDesktop?: boolean } = {},
  ): Promise<void> {
    if (!enabled.value) return;
    if (!options.silent) {
      loading.value = true;
      loadError.value = "";
    }
    try {
      const res = await kbApi.notifications.list({
        ...(query.unreadOnly ? { unreadOnly: true } : {}),
        ...(query.category ? { category: query.category } : {}),
        limit: 80,
      });
      loadError.value = "";
      const prevTopId = lastKnownTopId;
      notifications.value = res.notifications;
      unreadCount.value = res.unreadCount;
      total.value = res.total;
      const latestUnread = res.notifications.find((entry) => !entry.readAt);
      if (latestUnread) {
        lastKnownTopId = latestUnread.id;
        if (options.notifyDesktop && prevTopId && prevTopId !== latestUnread.id) {
          maybeFireDesktopNotification(latestUnread);
        }
      }
    } catch (cause: unknown) {
      if (!options.silent) {
        loadError.value = cause instanceof Error ? cause.message : "加载通知失败，请重试";
      }
    } finally {
      if (!options.silent) loading.value = false;
    }
  }

  async function scan(): Promise<{ created: number; scannedProjects: number }> {
    if (!enabled.value) return { created: 0, scannedProjects: 0 };
    scanning.value = true;
    try {
      const result = await kbApi.notifications.scan();
      await load({}, { silent: true });
      return result;
    } finally {
      scanning.value = false;
    }
  }

  async function markRead(id: string): Promise<void> {
    await kbApi.notifications.markRead(id);
    const target = notifications.value.find((entry) => entry.id === id);
    if (target && !target.readAt) {
      target.readAt = new Date().toISOString();
      unreadCount.value = Math.max(0, unreadCount.value - 1);
    }
  }

  async function markAllRead(category?: NotificationCategory): Promise<number> {
    const res = await kbApi.notifications.markAllRead(category ? { category } : {});
    await load({}, { silent: true });
    return res.updated;
  }

  async function remove(id: string): Promise<void> {
    await kbApi.notifications.delete(id);
    const removed = notifications.value.find((entry) => entry.id === id);
    notifications.value = notifications.value.filter((entry) => entry.id !== id);
    total.value = Math.max(0, total.value - 1);
    if (removed && !removed.readAt) {
      unreadCount.value = Math.max(0, unreadCount.value - 1);
    }
  }

  async function clearRead(): Promise<number> {
    const res = await kbApi.notifications.clearRead();
    await load({}, { silent: true });
    return res.deleted;
  }

  async function setDesktopEnabled(next: boolean): Promise<boolean> {
    if (!next) {
      desktopEnabled.value = false;
      try {
        window.localStorage.setItem(DESKTOP_NOTIFY_KEY, "0");
      } catch {
        /* ignore */
      }
      return false;
    }
    if (typeof window === "undefined" || typeof window.Notification === "undefined") {
      desktopEnabled.value = false;
      return false;
    }
    let permission = window.Notification.permission;
    if (permission === "default") {
      permission = await window.Notification.requestPermission();
    }
    const granted = permission === "granted";
    desktopEnabled.value = granted;
    try {
      window.localStorage.setItem(DESKTOP_NOTIFY_KEY, granted ? "1" : "0");
    } catch {
      /* ignore */
    }
    return granted;
  }

  return {
    enabled,
    notifications,
    unreadCount,
    total,
    loading,
    loadError,
    scanning,
    drawerOpen,
    desktopEnabled,
    load,
    scan,
    markRead,
    markAllRead,
    remove,
    clearRead,
    setDesktopEnabled,
  };
}
