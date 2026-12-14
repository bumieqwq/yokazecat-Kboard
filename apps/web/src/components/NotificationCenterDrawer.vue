<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useMessage } from "naive-ui";
import type { NotificationCategory, NotificationItem } from "../api/types";
import { useNotifications } from "../composables/useNotifications";
import { useRealtime } from "../composables/useRealtime";
import EmptyState from "./EmptyState.vue";

type FilterTab = "all" | "unread" | "due" | "blocker" | "agent" | "automation";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const notif = useNotifications();
const activeFilter = ref<FilterTab>("all");

const CATEGORY_LABEL: Record<NotificationCategory, string> = {
  overdue: "已超期",
  due_soon: "即将到期",
  sla: "SLA 预警",
  blocker: "阻塞解除",
  agent: "Agent 协同",
  automation: "自动化",
};

const SEVERITY_TYPE: Record<NotificationItem["severity"], "info" | "warning" | "error" | "success"> = {
  info: "info",
  warning: "warning",
  error: "error",
  success: "success",
};

const filteredNotifications = computed(() => {
  const list = notif.notifications.value;
  if (activeFilter.value === "unread") return list.filter((n) => !n.readAt);
  if (activeFilter.value === "due") {
    return list.filter((n) => n.category === "overdue" || n.category === "due_soon" || n.category === "sla");
  }
  if (activeFilter.value === "blocker") return list.filter((n) => n.category === "blocker");
  if (activeFilter.value === "agent") return list.filter((n) => n.category === "agent");
  if (activeFilter.value === "automation") return list.filter((n) => n.category === "automation");
  return list;
});

const emptyCopy = computed(() => {
  if (activeFilter.value === "all") {
    return "暂无通知，可点击「立即检查到期」扫描活跃项目";
  }
  const labels: Record<Exclude<FilterTab, "all">, string> = {
    unread: "未读",
    due: "到期/SLA",
    blocker: "阻塞解除",
    agent: "Agent 协同",
    automation: "自动化",
  };
  return `暂无「${labels[activeFilter.value]}」类通知`;
});

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(iso),
  );
}

async function handleScan(): Promise<void> {
  try {
    const res = await notif.scan();
    message.success(
      res.created > 0
        ? `已扫描 ${res.scannedProjects} 个项目，新增 ${res.created} 条提醒`
        : `已扫描 ${res.scannedProjects} 个项目，暂无新增提醒`,
    );
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "扫描提醒失败");
  }
}

async function handleReadAll(): Promise<void> {
  try {
    const count = await notif.markAllRead();
    message.success(count > 0 ? `已将 ${count} 条通知标记为已读` : "当前没有未读通知");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "批量已读失败");
  }
}

async function handleClearRead(): Promise<void> {
  try {
    const count = await notif.clearRead();
    message.success(count > 0 ? `已清理 ${count} 条已读通知` : "没有可清理的已读通知");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "清理已读失败");
  }
}

async function openNotification(entry: NotificationItem): Promise<void> {
  if (!entry.readAt) {
    await notif.markRead(entry.id).catch(() => undefined);
  }
  notif.drawerOpen.value = false;
  if (entry.projectId && entry.itemKey) {
    await router.push({
      path: `/projects/${entry.projectId}/list`,
      query: { item: entry.itemKey },
    });
  } else if (entry.projectId) {
    await router.push(`/projects/${entry.projectId}/roadmaps`);
  }
}

async function toggleDesktop(next: boolean): Promise<void> {
  const actual = await notif.setDesktopEnabled(next);
  if (next && !actual) {
    message.warning("浏览器未授予桌面通知权限，已保持关闭");
  } else if (actual) {
    message.success("已开启浏览器桌面通知");
  }
}

const activeProjectId = computed(() =>
  typeof route.params.pid === "string" ? route.params.pid : "",
);

useRealtime(activeProjectId, async () => {
  await notif.load({}, { silent: true, notifyDesktop: true });
});

function onWindowFocus(): void {
  void notif.load({}, { silent: true, notifyDesktop: true });
}

watch(
  () => notif.drawerOpen.value,
  (open) => {
    if (open) void notif.load();
  },
);

onMounted(() => {
  window.addEventListener("focus", onWindowFocus);
  void notif.load({}, { silent: true });
});

onBeforeUnmount(() => {
  window.removeEventListener("focus", onWindowFocus);
});
</script>

<template>
  <n-drawer
    v-if="notif.enabled.value"
    v-model:show="notif.drawerOpen.value"
    placement="right"
    width="min(440px, 95vw)"
    data-testid="notifications-drawer"
  >
    <n-drawer-content closable :native-scrollbar="false">
      <template #header>
        <n-flex align="center" :size="8">
          <span>通知中心</span>
          <n-tag v-if="notif.unreadCount.value > 0" size="small" round type="error" :bordered="false">
            {{ notif.unreadCount.value }} 条未读
          </n-tag>
        </n-flex>
      </template>

      <n-space vertical :size="12">
        <n-flex align="center" justify="space-between" :size="8" wrap>
          <n-flex :size="4" wrap>
            <n-button
              size="tiny"
              :type="activeFilter === 'all' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'all'"
              data-testid="notif-filter-all"
              @click="activeFilter = 'all'"
            >
              全部
            </n-button>
            <n-button
              size="tiny"
              :type="activeFilter === 'unread' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'unread'"
              data-testid="notif-filter-unread"
              @click="activeFilter = 'unread'"
            >
              仅未读
            </n-button>
            <n-button
              size="tiny"
              :type="activeFilter === 'due' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'due'"
              data-testid="notif-filter-due"
              @click="activeFilter = 'due'"
            >
              到期/SLA
            </n-button>
            <n-button
              size="tiny"
              :type="activeFilter === 'blocker' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'blocker'"
              data-testid="notif-filter-blocker"
              @click="activeFilter = 'blocker'"
            >
              阻塞解除
            </n-button>
            <n-button
              size="tiny"
              :type="activeFilter === 'agent' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'agent'"
              data-testid="notif-filter-agent"
              @click="activeFilter = 'agent'"
            >
              Agent
            </n-button>
            <n-button
              size="tiny"
              :type="activeFilter === 'automation' ? 'primary' : 'default'"
              :secondary="activeFilter !== 'automation'"
              data-testid="notif-filter-automation"
              @click="activeFilter = 'automation'"
            >
              自动化
            </n-button>
          </n-flex>
        </n-flex>

        <n-flex align="center" justify="space-between" :size="6" wrap>
          <n-button
            size="tiny"
            secondary
            :loading="notif.scanning.value"
            data-testid="notif-scan-button"
            @click="handleScan"
          >
            <template #icon><KbIcon name="iconoven:refresh" :size="13" /></template>
            立即检查到期
          </n-button>
          <n-flex :size="6">
            <n-button
              size="tiny"
              quaternary
              :disabled="notif.unreadCount.value === 0"
              data-testid="notif-read-all-button"
              @click="handleReadAll"
            >
              全部已读
            </n-button>
            <n-button
              size="tiny"
              quaternary
              data-testid="notif-clear-read-button"
              @click="handleClearRead"
            >
              清空已读
            </n-button>
          </n-flex>
        </n-flex>

        <n-alert v-if="notif.loadError.value" type="error" :title="notif.loadError.value">
          <n-button size="tiny" secondary style="margin-top: 6px" @click="notif.load()">重试加载</n-button>
        </n-alert>

        <n-skeleton v-if="notif.loading.value && !notif.notifications.value.length" text :repeat="4" />

        <n-list
          v-else-if="filteredNotifications.length > 0"
          hoverable
          clickable
          bordered
          size="small"
          data-testid="notif-list"
        >
          <n-list-item
            v-for="entry in filteredNotifications"
            :key="entry.id"
            class="kb-notif-item"
            :class="{ 'is-unread': !entry.readAt }"
            :data-testid="`notif-item-${entry.id}`"
            @click="openNotification(entry)"
          >
            <n-thing content-style="margin-top: 4px">
              <template #header>
                <n-flex align="center" :size="6" wrap>
                  <n-badge v-if="!entry.readAt" dot type="error" />
                  <n-tag size="tiny" :type="SEVERITY_TYPE[entry.severity]" :bordered="false">
                    {{ CATEGORY_LABEL[entry.category] }}
                  </n-tag>
                  <n-tag v-if="entry.projectName" size="tiny" :bordered="false">
                    {{ entry.projectName }}
                  </n-tag>
                </n-flex>
              </template>
              <template #header-extra>
                <n-tooltip>
                  <template #trigger>
                    <n-button
                      size="tiny"
                      quaternary
                      circle
                      aria-label="删除通知"
                      @click.stop="notif.remove(entry.id)"
                    >
                      <template #icon><KbIcon name="iconoven:trash" :size="16" /></template>
                    </n-button>
                  </template>
                  删除通知
                </n-tooltip>
              </template>
              <n-text strong style="font-size: 13px; display: block">{{ entry.title }}</n-text>
              <n-text v-if="entry.body" depth="3" style="font-size: 12px; display: block; margin-top: 2px">
                {{ entry.body }}
              </n-text>
              <template #footer>
                <n-text depth="3" style="font-size: 11px">{{ formatTime(entry.createdAt) }}</n-text>
              </template>
            </n-thing>
          </n-list-item>
        </n-list>

        <EmptyState
          v-else-if="!notif.loadError.value"
          :description="emptyCopy"
          size="small"
        />
      </n-space>

      <template #footer>
        <n-flex align="center" justify="space-between" style="width: 100%">
          <div>
            <n-text style="font-size: 13px; display: block">浏览器桌面通知</n-text>
            <n-text depth="3" style="font-size: 11px">默认关闭；开启后新提醒将同步系统弹窗</n-text>
          </div>
          <n-switch
            :value="notif.desktopEnabled.value"
            size="small"
            data-testid="notif-desktop-switch"
            @update:value="toggleDesktop"
          />
        </n-flex>
      </template>
    </n-drawer-content>
  </n-drawer>
</template>
