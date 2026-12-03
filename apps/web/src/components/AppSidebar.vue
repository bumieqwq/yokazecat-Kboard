<script setup lang="ts">
import { computed, h, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { MenuNodeProps, MenuOption } from "naive-ui";
import KbIcon from "./KbIcon.vue";
import { useProjects } from "../composables/useProjects";
import { useTheme } from "../composables/useTheme";

defineProps<{ collapsed: boolean }>();

const route = useRoute();
const router = useRouter();
const projectsData = useProjects();
const { mode, cycle } = useTheme();
const projects = computed(() => projectsData.active.value);
const projectId = computed(() => typeof route.params.pid === "string" ? route.params.pid : "");
const selectedProject = computed(() => projects.value.find((project) => project.id === projectId.value));
const selectedProjectInitial = computed(() => Array.from(selectedProject.value?.name ?? "?")[0] ?? "?");
const projectKeys = ref<Record<string, string>>({});
const themeName = computed(() => mode.value === "system" ? "跟随系统" : mode.value === "dark" ? "深色" : "浅色");
type IconName = `ic:${string}`;
const suffixes = new Set(["board", "list", "sprints", "releases", "reports", "settings", "backups"]);
const currentSuffix = computed(() => {
  if (!route.path.startsWith("/projects/")) return "board";
  const suffix = route.path.split("/").at(-1) ?? "board";
  return suffixes.has(suffix) ? suffix : "board";
});
const workspaceItems: Array<{ label: string; key: string; icon: IconName; testid: string }> = [
  { label: "主页", key: "workspace-home", icon: "ic:round-home", testid: "nav-home" },
  { label: "收件箱", key: "workspace-inbox", icon: "ic:round-inbox", testid: "nav-inbox" },
  { label: "SLA 报表", key: "workspace-reports", icon: "ic:round-assessment", testid: "nav-reports" },
  { label: "设置", key: "workspace-settings", icon: "ic:round-settings", testid: "nav-settings" },
];
const projectItems: Array<{ label: string; suffix: string; icon: IconName; testid: string }> = [
  { label: "看板", suffix: "board", icon: "ic:round-view-kanban", testid: "nav-board" },
  { label: "列表", suffix: "list", icon: "ic:round-view-list", testid: "nav-list" },
  { label: "迭代", suffix: "sprints", icon: "ic:round-repeat", testid: "nav-sprints" },
  { label: "版本", suffix: "releases", icon: "ic:round-flag", testid: "nav-releases" },
  { label: "项目报表", suffix: "reports", icon: "ic:round-bar-chart", testid: "nav-project-reports" },
  { label: "项目设置", suffix: "settings", icon: "ic:round-tune", testid: "nav-project-settings" },
  { label: "备份", suffix: "backups", icon: "ic:round-backup", testid: "project-backups-link" },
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
        label: item.label,
        key: item.key,
        props: { "data-testid": item.testid, "aria-label": item.label },
        icon: () => h(KbIcon, { name: item.icon }),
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
      icon: () => h(KbIcon, { name: item.icon }),
    })),
  });
  return options;
});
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
  <div class="sidebar-panel" :class="{ 'sidebar-panel-collapsed': collapsed }">
    <div class="sidebar-scroll">
      <div class="sidebar-project">
        <span v-if="!collapsed" class="sidebar-section-label">项目</span>
        <n-tooltip v-if="collapsed" placement="right">
          <template #trigger>
            <n-button
              class="sidebar-project-avatar"
              id="project-switcher"
              data-testid="project-switcher"
              quaternary
              circle
              :aria-label="selectedProject ? `当前项目：${selectedProject.name}` : '选择项目'"
              :disabled="!selectedProject"
            >{{ selectedProjectInitial }}</n-button>
          </template>
          {{ selectedProject ? `${selectedProject.name} · ${projectKeys[selectedProject.id] ?? "KEY"}` : "选择项目" }}
        </n-tooltip>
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
      </div>
      <n-button v-if="!projects.length && !projectsData.loading.value" data-testid="sidebar-create-project" quaternary block @click="router.push('/')">新建项目</n-button>
      <n-menu
        :options="menuOptions"
        :node-props="menuNodeProps"
        :value="activeMenuKey"
        :collapsed="collapsed"
        :collapsed-width="64"
        :indent="16"
        aria-label="应用导航"
        @update:value="navigateToMenu"
      />
    </div>
    <footer class="sidebar-footer">
      <n-tooltip placement="right">
        <template #trigger>
          <n-button quaternary :circle="collapsed" :block="!collapsed" data-testid="theme-toggle" aria-label="切换主题" :title="`当前：${themeName}（点击切换）`" @click="cycle">
            <template #icon><KbIcon :name="mode === 'dark' ? 'ic:round-dark-mode' : mode === 'light' ? 'ic:round-light-mode' : 'ic:round-brightness-auto'" /></template>
            <span v-if="!collapsed">主题：{{ themeName }}</span>
          </n-button>
        </template>
        当前主题：{{ themeName }}（点击切换）
      </n-tooltip>
      <span v-if="!collapsed" class="sidebar-version" title="版本 1.2.0">v1.2.0</span>
    </footer>
  </div>
</template>
