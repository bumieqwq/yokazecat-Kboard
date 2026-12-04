import { computed, ref } from "vue";
import { kbApi } from "../api";

interface InboxSummary {
  count: number | null;
  overdue: number;
  fetchedAt: number;
}

const INBOX_CACHE_MS = 60_000;
let inboxCache: InboxSummary | null = null;
let inboxRequest: Promise<InboxSummary> | null = null;
const inboxSummary = ref<InboxSummary | null>(inboxCache);

async function loadInboxSummary(force = false): Promise<void> {
  if (!force && inboxCache && Date.now() - inboxCache.fetchedAt < INBOX_CACHE_MS) {
    inboxSummary.value = inboxCache;
    return;
  }
  if (!inboxRequest) {
    inboxRequest = kbApi.inbox
      .listBugs({ state: "open", limit: 500, refresh: force })
      .then((result) => {
        inboxCache = {
          count: result.items.length,
          overdue: result.items.filter((item) => item.state === "breached").length,
          fetchedAt: Date.now(),
        };
        return inboxCache;
      })
      .catch(() => {
        inboxCache = { count: null, overdue: 0, fetchedAt: Date.now() };
        return inboxCache;
      })
      .finally(() => {
        inboxRequest = null;
      });
  }
  inboxSummary.value = await inboxRequest;
}

export function invalidateInboxSummary(): void {
  inboxCache = null;
  void loadInboxSummary(true);
}

export function useInboxSummary() {
  const count = computed(() => inboxSummary.value?.count ?? 0);
  const overdue = computed(() => inboxSummary.value?.overdue ?? 0);
  const badgeType = computed<"error" | "default">(() => (overdue.value > 0 ? "error" : "default"));
  const badgeText = computed(() => (count.value > 99 ? "99+" : String(count.value)));
  return { count, overdue, badgeType, badgeText, load: loadInboxSummary, invalidate: invalidateInboxSummary };
}
