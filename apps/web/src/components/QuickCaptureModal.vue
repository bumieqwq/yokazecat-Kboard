<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { ItemKind, Priority, ProjectModule } from "../api/types";
import { useProjects } from "../composables/useProjects";
import { buildModuleTreeOptions } from "../utils/moduleTree";

const LAST_PROJECT_KEY = "kboard:quick-capture-project";

const props = defineProps<{ defaultProjectId?: string }>();
const router = useRouter();
const message = useMessage();
const projectsData = useProjects();

const show = ref(false);
const submitting = ref(false);
const projectId = ref<string | null>(null);
const title = ref("");
const kind = ref<ItemKind>("task");
const priority = ref<Priority>(3);
const moduleId = ref<string | null>(null);
const startDateTs = ref<number | null>(null);
const dueDateTs = ref<number | null>(null);
const body = ref("");
const projectModules = ref<ProjectModule[]>([]);

const activeProjects = computed(() =>
  projectsData.projects.value.filter((p) => p.state === "active"),
);
const projectOptions = computed(() =>
  activeProjects.value.map((p) => ({ label: p.name, value: p.id })),
);
const moduleTreeOptions = computed(() => buildModuleTreeOptions(projectModules.value));

const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "任务", value: "task" },
  { label: "缺陷", value: "bug" },
  { label: "功能", value: "feature" },
  { label: "用户故事", value: "story" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];
const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无优先级", value: 0 },
];

function resolveInitialProjectId(): string | null {
  if (props.defaultProjectId && activeProjects.value.some((p) => p.id === props.defaultProjectId)) {
    return props.defaultProjectId;
  }
  try {
    const saved = window.localStorage.getItem(LAST_PROJECT_KEY);
    if (saved && activeProjects.value.some((p) => p.id === saved)) return saved;
  } catch {
    /* ignore */
  }
  return activeProjects.value[0]?.id ?? null;
}

async function loadModulesForProject(pid: string | null): Promise<void> {
  moduleId.value = null;
  if (!pid) {
    projectModules.value = [];
    return;
  }
  try {
    const res = await kbApi.projectModules.list(pid);
    projectModules.value = res.modules;
  } catch {
    projectModules.value = [];
  }
}

watch(projectId, (pid) => {
  if (show.value) void loadModulesForProject(pid);
});

async function openCapture(): Promise<void> {
  if (!projectsData.projects.value.length) {
    await projectsData.load();
  }
  projectId.value = resolveInitialProjectId();
  title.value = "";
  kind.value = "task";
  priority.value = 3;
  startDateTs.value = null;
  dueDateTs.value = null;
  body.value = "";
  show.value = true;
  await loadModulesForProject(projectId.value);
}

function close(): void {
  if (submitting.value) return;
  show.value = false;
}

function dateOnly(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function submit(): Promise<void> {
  const pid = projectId.value;
  const trimmed = title.value.trim();
  if (!pid || !trimmed || submitting.value) return;
  submitting.value = true;
  try {
    const startDate = startDateTs.value ? dateOnly(startDateTs.value) : null;
    const dueDate = dueDateTs.value ? dateOnly(dueDateTs.value) : null;
    if (startDate && dueDate && startDate > dueDate) {
      message.warning("开始日期不能晚于截止日期");
      return;
    }
    const res = await kbApi.items.create(pid, {
      title: trimmed,
      kind: kind.value,
      priority: priority.value,
      ...(body.value.trim() ? { body: body.value.trim() } : {}),
      ...(moduleId.value ? { moduleId: moduleId.value } : {}),
      ...(startDate ? { startDate } : {}),
      ...(dueDate ? { dueDate } : {}),
    });
    try {
      window.localStorage.setItem(LAST_PROJECT_KEY, pid);
    } catch {
      /* ignore */
    }
    const projectName = activeProjects.value.find((p) => p.id === pid)?.name ?? "";
    show.value = false;
    message.success(`已捕获 ${res.item.key} 到「${projectName}」`, { duration: 4000 });
    window.dispatchEvent(new CustomEvent("kb:shortcut:refresh"));
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "快速捕获失败，请重试");
  } finally {
    submitting.value = false;
  }
}

function openProjectCreate(): void {
  show.value = false;
  void router.push("/");
}

function onShortcutQuickCapture(): void {
  if (show.value) close();
  else void openCapture();
}

function onShortcutEscape(): void {
  if (show.value) close();
}

onMounted(() => {
  window.addEventListener("kb:shortcut:quick-capture", onShortcutQuickCapture);
  window.addEventListener("kb:shortcut:escape", onShortcutEscape);
});
onBeforeUnmount(() => {
  window.removeEventListener("kb:shortcut:quick-capture", onShortcutQuickCapture);
  window.removeEventListener("kb:shortcut:escape", onShortcutEscape);
});
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="全局快速捕获（Alt+N）"
    class="create-dialog"
    content-scrollable
    style="max-height: 86vh"
    :segmented="{ footer: 'soft' }"
    data-testid="quick-capture-modal"
    :mask-closable="!submitting"
    @update:show="$event ? (show = true) : close()"
  >
    <n-empty v-if="activeProjects.length === 0" description="还没有活跃项目，请先创建一个项目" style="padding: 16px 0">
      <template #extra>
        <n-button type="primary" size="small" @click="openProjectCreate">前往项目列表</n-button>
      </template>
    </n-empty>

    <n-form v-else label-placement="top" @submit.prevent="submit">
      <n-form-item label="目标项目" required>
        <n-select
          v-model:value="projectId"
          :consistent-menu-width="false"
          filterable
          placeholder="选择项目"
          :options="projectOptions"
          data-testid="qc-project-select"
        />
      </n-form-item>

      <n-form-item label="条目标题" required>
        <n-input
          v-model:value="title"
          autofocus
          maxlength="200"
          placeholder="随手记录想法、待办或缺陷（Ctrl+Enter 立即创建）"
          data-testid="qc-title-input"
          @keydown.ctrl.enter.prevent="submit"
          @keydown.meta.enter.prevent="submit"
        />
      </n-form-item>

      <n-grid :cols="2" :x-gap="10">
        <n-grid-item>
          <n-form-item label="类型">
            <n-select
              v-model:value="kind"
              :consistent-menu-width="false"
              :options="kindOptions"
              data-testid="qc-kind-select"
            />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="优先级">
            <n-select
              v-model:value="priority"
              :consistent-menu-width="false"
              :options="priorityOptions"
              data-testid="qc-priority-select"
            />
          </n-form-item>
        </n-grid-item>
      </n-grid>

      <n-form-item label="所属模块（可选）">
        <n-tree-select
          v-model:value="moduleId"
          clearable
          :consistent-menu-width="false"
          placeholder="未归类"
          :options="moduleTreeOptions"
          :disabled="moduleTreeOptions.length === 0"
          data-testid="qc-module-select"
        />
      </n-form-item>

      <n-grid :cols="2" :x-gap="10">
        <n-grid-item>
          <n-form-item label="开始日期（可选）">
            <n-date-picker
              v-model:value="startDateTs"
              type="date"
              clearable
              placeholder="选择开始日期"
              style="width: 100%"
              data-testid="qc-start-date"
            />
          </n-form-item>
        </n-grid-item>
        <n-grid-item>
          <n-form-item label="截止日期（可选）">
            <n-date-picker
              v-model:value="dueDateTs"
              type="date"
              clearable
              placeholder="选择截止日期"
              style="width: 100%"
              data-testid="qc-due-date"
            />
          </n-form-item>
        </n-grid-item>
      </n-grid>

      <n-form-item label="补充说明（可选）">
        <n-input
          v-model:value="body"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 4 }"
          placeholder="可留空，稍后在项目详情中完善"
          data-testid="qc-body-input"
          @keydown.ctrl.enter.prevent="submit"
          @keydown.meta.enter.prevent="submit"
        />
      </n-form-item>
    </n-form>

    <template v-if="activeProjects.length > 0" #footer>
      <n-space justify="end" :size="10">
        <n-button :disabled="submitting" @click="close">取消</n-button>
        <n-button
          type="primary"
          :loading="submitting"
          :disabled="!projectId || !title.trim()"
          data-testid="qc-submit-button"
          @click="submit"
        >
          创建条目
        </n-button>
      </n-space>
    </template>
  </n-modal>
</template>
