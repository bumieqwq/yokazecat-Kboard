<script setup lang="ts">
import { computed, h, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { NBadge, NIcon, NTag, type MenuNodeProps, type MenuOption } from "naive-ui";
import KbIcon from "./KbIcon.vue";
import { api } from "../api";
import { useProjects } from "../composables/useProjects";
import { useTheme } from "../composables/useTheme";

const props = defineProps<{ collapsed: boolean }>();

interface InboxSummary {
  count: number | null;
  overdue: number;
  fetchedAt: number;
}
interface InboxResponse {
  items: Array<{ state: string | null }>;
}
const INBOX_CACHE_MS = 60_000;
let inboxCache: InboxSummary | null = null;
let inboxRequest: Promise<InboxSummary> | null = null;

const route = useRoute();
const router = useRouter();
const projectsData = useProjects();
const { mode, cycle } = useTheme();
const inboxSummary = ref<InboxSummary | null>(inboxCache);
const inboxCount = computed(() => inboxSummary.value?.count ?? 0);
const inboxOverdue = computed(() => inboxSummary.value?.overdue ?? 0);
const inboxBadgeType = computed(() => inboxOverdue.value > 0 ? "error" : "default");
const projects = computed(() => projectsData.active.value);
const projectId = computed(() => typeof route.params.pid === "string" ? route.params.pid : "");
const selectedProject = computed(() => projects.value.find((project) => project.id === projectId.value));
const selectedProjectInitial = computed(() => Array.from(selectedProject.value?.name ?? "?")[0] ?? "?");
const projectKeys = ref<Record<string, string>>({});
const themeName = computed(() => mode.value === "system" ? "跟随系统" : mode.value === "dark" ? "深色" : "浅色");
type IconName = `${string}:${string}`;
const suffixes = new Set(["board", "list", "sprints", "releases", "reports", "settings", "backups"]);
const currentSuffix = computed(() => {
  if (!route.path.startsWith("/projects/")) return "board";
  const suffix = route.path.split("/").at(-1) ?? "board";
  return suffixes.has(suffix) ? suffix : "board";
});
const workspaceItems: Array<{ label: string; key: string; icon: IconName; testid: string }> = [
  { label: "主页", key: "workspace-home", icon: "iconoven:home", testid: "nav-home" },
  { label: "收件箱", key: "workspace-inbox", icon: "iconoven:inbox", testid: "nav-inbox" },
  { label: "SLA 报表", key: "workspace-reports", icon: "iconoven:chart-bar", testid: "nav-reports" },
  { label: "设置", key: "workspace-settings", icon: "iconoven:settings", testid: "nav-settings" },
];
const projectItems: Array<{ label: string; suffix: string; icon: IconName; testid: string }> = [
  { label: "看板", suffix: "board", icon: "iconoven:kanban-board", testid: "nav-board" },
  { label: "列表", suffix: "list", icon: "iconoven:list", testid: "nav-list" },
  { label: "迭代", suffix: "sprints", icon: "iconoven:repeat", testid: "nav-sprints" },
  { label: "版本", suffix: "releases", icon: "iconoven:flag", testid: "nav-releases" },
  { label: "项目报表", suffix: "reports", icon: "iconoven:chart-bar", testid: "nav-project-reports" },
  { label: "项目设置", suffix: "settings", icon: "iconoven:fine-tune", testid: "nav-project-settings" },
  { label: "备份", suffix: "backups", icon: "iconoven:database-backup", testid: "project-backups-link" },
];
const projectOptions = computed(() => projects.value.map((project) => ({
  label: `${project.name} · ${projectKeys.value[project.id] ?? "KEY"}`,
  value: project.id,
})));
const menuOptions = computed<MenuOption[]>(() => {
  const options: MenuOption[] = [
    {
      type: "group",
      label: "工作区",
      key: "workspace-group",
      children: workspaceItems.map((item) => ({
        label: item.key === "workspace-inbox" && !props.collapsed && inboxCount.value > 0
          ? () => h("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%" }, [
            h("span", item.label),
            h(NTag, {
              size: "small",
              round: true,
              type: inboxBadgeType.value === "error" ? "error" : "default",
              "data-testid": "inbox-badge",
            }, { default: () => String(inboxCount.value) }),
          ])
          : item.label,
        key: item.key,
        props: { "data-testid": item.testid, "aria-label": item.label },
        icon: () => {
          const icon = h(NIcon, null, { default: () => h(KbIcon, { name: item.icon }) });
          if (item.key !== "workspace-inbox" || !props.collapsed || inboxCount.value === 0) return icon;
          return h(NBadge, {
            dot: true,
            show: true,
            type: inboxBadgeType.value,
            offset: [2, -2],
            "data-testid": "inbox-badge-dot",
          }, { default: () => icon });
        },
      })),
    },
  ];
  if (selectedProject.value) options.push({
    type: "group",
    label: "当前项目",
    key: "project-group",
    children: projectItems.map((item) => ({
      label: item.label,
      key: `project-${item.suffix}`,
      props: { "data-testid": item.testid, "aria-label": item.label },
      icon: () => h(NIcon, null, { default: () => h(KbIcon, { name: item.icon }) }),
    })),
  });
  return options;
});

async function loadInboxSummary(): Promise<void> {
  if (inboxCache && Date.now() - inboxCache.fetchedAt < INBOX_CACHE_MS) {
    inboxSummary.value = inboxCache;
    return;
  }
  if (!inboxRequest) {
    inboxRequest = api.get<InboxResponse>("/api/v1/inbox/bugs?state=open&limit=500")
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
      .finally(() => { inboxRequest = null; });
  }
  inboxSummary.value = await inboxRequest;
}

const menuNodeProps: MenuNodeProps = (option) => ({ ...option.props }) as ReturnType<MenuNodeProps>;
const activeMenuKey = computed(() => {
  if (route.path === "/") return "workspace-home";
  if (route.path === "/inbox") return "workspace-inbox";
  if (route.path === "/reports/sla") return "workspace-reports";
  if (route.path === "/settings/mcp") return "workspace-settings";
  return `project-${currentSuffix.value}`;
});

function navigateToProject(id: string | null): void {
  if (id) void router.push(`/projects/${id}/${currentSuffix.value}`);
}
function navigateToMenu(key: string): void {
  const workspace = workspaceItems.find((item) => item.key === key);
  if (workspace) {
    const paths: Record<string, string> = {
      "workspace-home": "/",
      "workspace-inbox": "/inbox",
      "workspace-reports": "/reports/sla",
      "workspace-settings": "/settings/mcp",
    };
    const path = paths[key];
    if (path) void router.push(path);
    return;
  }
  const project = projectItems.find((item) => `project-${item.suffix}` === key);
  if (project && projectId.value) void router.push(`/projects/${projectId.value}/${project.suffix}`);
}
watch(() => route.params.pid, () => { void projectsData.load(); }, { immediate: true });
watch(() => route.fullPath, () => { void loadInboxSummary(); }, { immediate: true });
watch(projects, async (values) => {
  for (const project of values) {
    if (projectKeys.value[project.id]) continue;
    try {
      const response = await fetch(`/api/v1/projects/${project.id}`);
      if (response.ok) {
        const result = await response.json() as { manifest?: { keyPrefix?: string } };
        if (result.manifest?.keyPrefix) projectKeys.value[project.id] = result.manifest.keyPrefix;
      }
    } catch { /* A failed key lookup leaves a readable generic key label. */ }
  }
}, { immediate: true });
</script>

<template>
  <n-flex vertical style="height: 100vh; padding: 12px 0">
    <n-flex vertical style="padding: 12px">
        <n-popselect
          v-if="collapsed"
          :value="projectId || null"
          :options="projectOptions"
          trigger="click"
          @update:value="navigateToProject"
        >
          <n-tooltip placement="right">
            <template #trigger>
              <n-avatar
                round
                :size="36"
                id="project-switcher"
                data-testid="project-switcher"
                :aria-label="selectedProject ? `当前项目：${selectedProject.name}` : '选择项目'"
              >{{ selectedProjectInitial }}</n-avatar>
            </template>
            {{ selectedProject ? `${selectedProject.name} · ${projectKeys[selectedProject.id] ?? "KEY"}` : "选择项目" }}
          </n-tooltip>
        </n-popselect>
        <n-select
          v-else
          id="project-switcher"
          data-testid="project-switcher"
          :value="projectId || null"
          :options="projectOptions"
          filterable
          placeholder="选择项目"
          aria-label="项目切换器"
          @update:value="navigateToProject"
        />
    </n-flex>
    <n-button v-if="!projects.length && !projectsData.loading.value" data-testid="sidebar-create-project" quaternary block @click="router.push('/')">新建项目</n-button>
    <n-menu
      :options="menuOptions"
      :node-props="menuNodeProps"
      :value="activeMenuKey"
      :collapsed="collapsed"
      :collapsed-width="64"
      :collapsed-icon-size="22"
      :indent="16"
      style="flex: 1; min-height: 0; overflow-y: auto"
      aria-label="应用导航"
      @update:value="navigateToMenu"
    />
    <n-flex justify="space-between" align="center" style="margin-top: auto; padding: 12px 12px 44px">
      <n-tooltip placement="right">
        <template #trigger>
          <n-button quaternary :circle="collapsed" :block="!collapsed" data-testid="theme-toggle" aria-label="切换主题" @click="cycle">
            <template #icon><n-icon><KbIcon :name="mode === 'dark' ? 'iconoven:moon' : mode === 'light' ? 'iconoven:sun' : 'iconoven:contrast'" /></n-icon></template>
            <span v-if="!collapsed">主题：{{ themeName }}</span>
          </n-button>
        </template>
        当前主题：{{ themeName }}（点击切换）
      </n-tooltip>
      <n-text v-if="!collapsed" depth="3" title="版本 1.4.0">v1.4.0</n-text>
    </n-flex>
  </n-flex>
</template>
