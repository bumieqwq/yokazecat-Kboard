<script setup lang="ts">
import { computed, h, nextTick, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { NBadge, NIcon, NTag, type MenuNodeProps, type MenuOption } from "naive-ui";
import { APP_VERSION } from "@kboard/shared";
import KbIcon from "./KbIcon.vue";
import { useProjects } from "../composables/useProjects";
import { useInboxSummary } from "../composables/useInboxSummary";
import { contrastForeground } from "../composables/colorContrast";
import { renderOptionWithTooltip } from "../utils/selectHelpers";
import { webModules } from "../modules";

const props = defineProps<{ collapsed: boolean }>();

const route = useRoute();
const router = useRouter();
const projectsData = useProjects();
const inbox = useInboxSummary();

const GROUP_STORAGE_KEY = "kb.sidebar.groups";
function readGroupState(): { workspace: boolean; project: boolean } {
  try {
    const raw = JSON.parse(window.localStorage.getItem(GROUP_STORAGE_KEY) ?? "{}") as {
      workspace?: unknown;
      project?: unknown;
    };
    return {
      workspace: typeof raw.workspace === "boolean" ? raw.workspace : true,
      project: typeof raw.project === "boolean" ? raw.project : true,
    };
  } catch {
    return { workspace: true, project: true };
  }
}

const groupOpen = ref(readGroupState());
const sidebarRootRef = ref<HTMLElement | null>(null);

function scrollActiveMenuIntoView(): void {
  void nextTick(() => {
    const active = sidebarRootRef.value?.querySelector<HTMLElement>(".n-menu-item-content--selected");
    active?.scrollIntoView({ block: "nearest" });
  });
}

onMounted(() => scrollActiveMenuIntoView());
watch(() => route.fullPath, () => scrollActiveMenuIntoView());
function toggleGroup(group: "workspace" | "project"): void {
  groupOpen.value = { ...groupOpen.value, [group]: !groupOpen.value[group] };
  try {
    window.localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(groupOpen.value));
  } catch {
    /* Storage may be unavailable in private contexts. */
  }
}

const activeProjects = computed(() => projectsData.active.value);
const allProjects = computed(() => projectsData.projects.value);
const routeProjectId = computed(() => (typeof route.params.pid === "string" ? route.params.pid : ""));
const projectId = computed(() => routeProjectId.value || projectsData.selectedProjectId.value);
const selectedProject = computed(() =>
  allProjects.value.find((project) => project.id === projectId.value && project.state !== "missing"),
);
const selectedProjectInitial = computed(() => Array.from(selectedProject.value?.name ?? "?")[0] ?? "?");
const selectedAvatarStyle = computed(() => {
  const bg = selectedProject.value?.color ?? "#39C5BB";
  return { backgroundColor: bg, color: contrastForeground(bg), cursor: "pointer" };
});

const shortVersion = `v${APP_VERSION.split(".").slice(0, 2).join(".")}`;
const currentSuffix = computed(() => {
  if (!route.path.startsWith("/projects/")) return "roadmaps";
  const suffix = route.path.split("/")[3] ?? "roadmaps";
  return webModules.projectSuffixes.value.has(suffix) ? suffix : "roadmaps";
});

const workspaceItems = webModules.workspaceNavItems;
const projectItems = webModules.projectNavItems;

const projectOptions = computed(() => {
  const list = [...activeProjects.value];
  if (selectedProject.value && !list.some((project) => project.id === selectedProject.value?.id)) {
    list.unshift(selectedProject.value);
  }
  return list.map((project) => ({
    label: `${project.name} · ${project.keyPrefix ?? "KEY"}`,
    value: project.id,
  }));
});

function buildWorkspaceOptions(forCollapsed: boolean): MenuOption[] {
  return workspaceItems.value.map((item) => ({
    label:
      item.badge === "inbox" && !forCollapsed && inbox.count.value > 0
        ? () =>
            h(
              "div",
              { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%" },
              [
                h("span", item.label),
                h(
                  NTag,
                  {
                    size: "small",
                    round: true,
                    type: inbox.badgeType.value === "error" ? "error" : "default",
                    "data-testid": "inbox-badge",
                  },
                  { default: () => inbox.badgeText.value },
                ),
              ],
            )
        : item.label,
    key: item.key,
    props: { "data-testid": item.testid, "aria-label": item.label },
    icon: () => {
      const icon = h(NIcon, null, { default: () => h(KbIcon, { name: item.icon }) });
      if (item.badge !== "inbox" || !forCollapsed || inbox.count.value === 0) return icon;
      return h(
        NBadge,
        {
          dot: true,
          show: true,
          type: inbox.badgeType.value,
          offset: [2, -2],
          "data-testid": "inbox-badge-dot",
        },
        { default: () => icon },
      );
    },
  }));
}

function buildProjectOptions(): MenuOption[] {
  return projectItems.value.map((item) => ({
    label: item.label,
    key: item.key,
    props: { "data-testid": item.testid, "aria-label": item.label },
    icon: () => h(NIcon, null, { default: () => h(KbIcon, { name: item.icon }) }),
  }));
}

const expandedWorkspaceOptions = computed<MenuOption[]>(() => buildWorkspaceOptions(false));
const expandedProjectOptions = computed<MenuOption[]>(() => (selectedProject.value ? buildProjectOptions() : []));
const collapsedMenuOptions = computed<MenuOption[]>(() => {
  const options: MenuOption[] = [...buildWorkspaceOptions(true)];
  if (selectedProject.value) {
    options.push({ type: "divider", key: "sidebar-divider" }, ...buildProjectOptions());
  }
  return options;
});

const menuNodeProps: MenuNodeProps = (option) => ({ ...option.props }) as ReturnType<MenuNodeProps>;
const activeMenuKey = computed<string | null>(() => {
  const matchedWorkspace = workspaceItems.value.find((item) => item.path === route.path);
  if (matchedWorkspace) return matchedWorkspace.key;
  if (route.path.startsWith("/projects/")) return `project-${currentSuffix.value}`;
  return null;
});

function navigateToProject(id: string | null): void {
  if (!id) return;
  projectsData.setSelectedProjectId(id);
  void router.push(`/projects/${id}/${currentSuffix.value}`);
}
function navigateToMenu(key: string): void {
  const workspace = workspaceItems.value.find((item) => item.key === key);
  if (workspace?.path) {
    void router.push(workspace.path);
    return;
  }
  const project = projectItems.value.find((item) => item.key === key);
  if (project?.suffix && selectedProject.value) {
    void router.push(`/projects/${selectedProject.value.id}/${project.suffix}`);
  }
}

watch(() => route.params.pid, () => { void projectsData.load(); }, { immediate: true });
watch(() => route.fullPath, () => {
  if (webModules.isEnabled("mod.inbox")) void inbox.load();
}, { immediate: true });
</script>

<template>
  <n-flex vertical class="sidebar-shell" :size="0">
    <n-flex vertical align="center" class="sidebar-switcher" :size="8">
      <n-popselect
        v-if="collapsed"
        :value="selectedProject ? selectedProject.id : null"
        :options="projectOptions"
        scrollable
        trigger="click"
        @update:value="navigateToProject"
      >
        <n-tooltip placement="right">
          <template #trigger>
            <n-avatar
              round
              :size="36"
              tabindex="0"
              role="button"
              id="project-switcher"
              data-testid="project-switcher"
              :style="selectedAvatarStyle"
              :aria-label="selectedProject ? `当前项目：${selectedProject.name}` : '选择项目'"
            >
              {{ selectedProjectInitial }}
            </n-avatar>
          </template>
          {{ selectedProject ? `${selectedProject.name} · ${selectedProject.keyPrefix ?? "KEY"}` : "选择项目" }}
        </n-tooltip>
      </n-popselect>

      <n-select
        v-else
        id="project-switcher"
        data-testid="project-switcher"
        aria-label="切换项目"
        :consistent-menu-width="false"
        :render-option="renderOptionWithTooltip"
        :title="selectedProject?.name ?? ''"
        :value="selectedProject ? selectedProject.id : null"
        :options="projectOptions"
        placeholder="选择项目"
        @update:value="navigateToProject"
      />

      <n-button
        v-if="!collapsed && !projectsData.loading.value && !projectsData.error.value && activeProjects.length === 0"
        secondary
        size="small"
        block
        @click="router.push('/')"
      >
        <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
        新建项目
      </n-button>
      <n-button
        v-else-if="!collapsed && projectsData.error.value && activeProjects.length === 0"
        quaternary
        size="tiny"
        type="error"
        block
        @click="projectsData.load()"
      >
        加载失败，点击重试
      </n-button>
    </n-flex>

    <div ref="sidebarRootRef" class="sidebar-scroll-host">
      <n-scrollbar class="sidebar-scroll">
      <n-menu
        v-if="collapsed"
        :collapsed="true"
        :collapsed-width="64"
        :collapsed-icon-size="20"
        :value="activeMenuKey"
        :options="collapsedMenuOptions"
        :node-props="menuNodeProps"
        @update:value="navigateToMenu"
      />

      <div v-else class="sidebar-groups">
        <div class="sidebar-group">
          <n-button
            quaternary
            size="small"
            class="sidebar-group-header"
            data-testid="sidebar-group-workspace"
            :aria-expanded="groupOpen.workspace"
            @click="toggleGroup('workspace')"
          >
            <n-flex align="center" justify="space-between" :wrap="false" class="sidebar-group-title-row">
              <n-text depth="3" class="sidebar-group-label">工作区</n-text>
              <KbIcon
                name="iconoven:chevron-down"
                :size="16"
                class="sidebar-chevron"
                :class="{ 'is-collapsed': !groupOpen.workspace }"
              />
            </n-flex>
          </n-button>
          <n-menu
            v-show="groupOpen.workspace"
            :collapsed="false"
            :value="activeMenuKey"
            :options="expandedWorkspaceOptions"
            :node-props="menuNodeProps"
            @update:value="navigateToMenu"
          />
        </div>

        <div v-if="selectedProject" class="sidebar-group">
          <n-divider class="sidebar-group-divider" />
          <n-button
            quaternary
            size="small"
            class="sidebar-group-header"
            data-testid="sidebar-group-project"
            :aria-expanded="groupOpen.project"
            @click="toggleGroup('project')"
          >
            <n-flex align="center" justify="space-between" :wrap="false" class="sidebar-group-title-row">
              <n-text depth="3" class="sidebar-group-label">当前项目</n-text>
              <KbIcon
                name="iconoven:chevron-down"
                :size="16"
                class="sidebar-chevron"
                :class="{ 'is-collapsed': !groupOpen.project }"
              />
            </n-flex>
          </n-button>
          <n-menu
            v-show="groupOpen.project"
            :collapsed="false"
            :value="activeMenuKey"
            :options="expandedProjectOptions"
            :node-props="menuNodeProps"
            @update:value="navigateToMenu"
          />
        </div>
      </div>
      </n-scrollbar>
    </div>

    <n-flex justify="center" align="center" class="sidebar-footer">
      <n-text depth="3" class="sidebar-version">{{ collapsed ? shortVersion : `Kboard v${APP_VERSION}` }}</n-text>
    </n-flex>
  </n-flex>
</template>
