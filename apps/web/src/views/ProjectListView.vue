<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useMessage, type DropdownOption } from "naive-ui";
import { useRouter } from "vue-router";
import { kbApi } from "../api";
import type { Project } from "../api/types";
import { useProjects } from "../composables/useProjects";
import { contrastForeground } from "../composables/colorContrast";
import { webModules } from "../modules";
import { triggerUrlDownload } from "../utils/fileDownload";
import DeleteProjectModal from "../components/DeleteProjectModal.vue";
import EmptyState from "../components/EmptyState.vue";

const router = useRouter();
const message = useMessage();
const data = useProjects();
const backupsEnabled = computed(() => webModules.isEnabled("mod.backups"));

const showCreate = ref(false);
const deleteTarget = ref<Project | null>(null);
const showDelete = ref(false);
const fullBackupRunning = ref(false);
const name = ref("");
const slug = ref("");
const prefix = ref("");
const color = ref("#39C5BB");
const saving = ref(false);
const formError = ref("");
const projectColors = ref<Record<string, string>>(readProjectColors());
const templateProjectId = ref<string | null>(null);
const ready = computed(() => name.value.trim().length > 0 && slug.value.trim().length > 0 && prefix.value.trim().length > 0);

watch(showCreate, (open) => {
  if (!open) {
    name.value = "";
    slug.value = "";
    prefix.value = "";
    color.value = "#39C5BB";
    templateProjectId.value = null;
    formError.value = "";
  }
});

function setName(value: string): void {
  const prevAuto = slugify(name.value);
  name.value = value;
  const nextAuto = slugify(value);
  if (!slug.value || slug.value === prevAuto) {
    slug.value = nextAuto || (value.trim() ? `project-${Date.now().toString(36)}` : "");
  }
  if (!prefix.value && value.trim()) prefix.value = prefixFor(value);
}

async function create(): Promise<void> {
  if (!ready.value || saving.value) return;
  saving.value = true;
  formError.value = "";
  try {
    const project = await data.create({
      name: name.value.trim(),
      slug: slug.value.trim(),
      keyPrefix: prefix.value.trim(),
      color: color.value,
      ...(templateProjectId.value ? { templateProjectId: templateProjectId.value } : {}),
    });
    projectColors.value[project.id] = color.value;
    try { localStorage.setItem("kboard-project-colors", JSON.stringify(projectColors.value)); } catch { /* ignore */ }
    showCreate.value = false;
    message.success("项目已创建");
    await data.load();
    await router.push(`/projects/${project.id}/board`);
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "创建项目失败，请重试";
  } finally {
    saving.value = false;
  }
}

onMounted(() => void data.load());

function slugify(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
}
function prefixFor(value: string): string {
  const letters = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return letters.slice(0, 4) || "KB";
}
function readProjectColors(): Record<string, string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem("kboard-project-colors") ?? "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function projectIconStyle(project: Project): Record<string, string> {
  const bg = project.color ?? projectColors.value[project.id] ?? "#39C5BB";
  return { backgroundColor: bg, color: contrastForeground(bg) };
}
function openProject(project: Project): void {
  if (project.state === "missing") {
    message.warning("该项目目录缺失，请前往备份或重新扫描恢复");
    return;
  }
  void router.push(`/projects/${project.id}/board`);
}

function projectMenuOptions(project: Project): DropdownOption[] {
  const options: DropdownOption[] = [];
  if (project.state !== "missing") {
    options.push({
      label: "项目设置",
      key: "settings",
    });
    if (backupsEnabled.value) {
      options.push({
        label: "备份与恢复",
        key: "backups",
      });
    }
    options.push({ type: "divider", key: "divider-danger" });
  }
  options.push({
    label: "删除项目",
    key: "delete",
    props: {
      style: "color: var(--n-color-error, #d03050)",
      "data-testid": `project-menu-delete-${project.id}`,
    } as Record<string, unknown>,
  });
  return options;
}

function handleProjectAction(project: Project, key: string): void {
  if (key === "settings") {
    void router.push(`/projects/${project.id}/settings`);
    return;
  }
  if (key === "backups") {
    void router.push(`/projects/${project.id}/backups`);
    return;
  }
  if (key === "delete") {
    deleteTarget.value = project;
    showDelete.value = true;
  }
}

async function runOneClickFullBackup(): Promise<void> {
  if (fullBackupRunning.value) return;
  fullBackupRunning.value = true;
  try {
    const created = await kbApi.workspaceBackups.export(true);
    triggerUrlDownload(kbApi.workspaceBackups.downloadUrl(created.name), created.name);
    message.success(
      `全量备份已完成（涵盖 ${created.summary.projectCount} 个项目、${created.summary.totalItems} 个条目），已开始下载`,
    );
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "全量备份失败，请稍后重试");
  } finally {
    fullBackupRunning.value = false;
  }
}

async function handleProjectDeleted(): Promise<void> {
  deleteTarget.value = null;
  await data.load();
}
</script>

<template>
  <n-layout-content content-style="padding: 20px 24px 24px; max-width: 1360px; margin: 0 auto">
    <n-space vertical :size="16">
      <n-page-header title="项目" subtitle="管理和查看本地项目">
        <template #extra>
          <n-flex align="center" :size="10" wrap>
            <n-tooltip v-if="backupsEnabled">
              <template #trigger>
                <n-button
                  data-testid="quick-workspace-backup-button"
                  secondary
                  aria-label="一键全量备份"
                  :loading="fullBackupRunning"
                  @click="runOneClickFullBackup"
                >
                  <template #icon><KbIcon name="iconoven:database-backup" :size="16" /></template>一键全量备份
                </n-button>
              </template>
              打包全部项目与工作区数据并下载完整 ZIP 备份
            </n-tooltip>
            <n-tooltip>
              <template #trigger>
                <n-button secondary aria-label="刷新项目列表" :loading="data.loading.value" @click="data.load()">
                  <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
                </n-button>
              </template>
              重新加载项目列表
            </n-tooltip>
            <n-button data-testid="project-create-button" aria-label="新建项目" type="primary" @click="showCreate = true">
              <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>新建项目
            </n-button>
          </n-flex>
        </template>
      </n-page-header>

      <n-alert v-if="data.error.value" type="error" :title="data.error.value" closable>
        <n-button size="small" @click="data.load()">重试</n-button>
      </n-alert>

      <n-space vertical :size="12">
        <n-flex align="center" :size="8">
          <n-text strong style="font-size: 15px">进行中的项目</n-text>
          <n-tag size="small" round :bordered="false">{{ data.active.value.length }}</n-tag>
        </n-flex>
        <n-grid v-if="data.loading.value && !data.projects.value.length" cols="1 s:2 l:3" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item v-for="n in 3" :key="n"><n-card><n-skeleton text :repeat="3" /></n-card></n-grid-item>
        </n-grid>
        <EmptyState
          v-else-if="!data.active.value.length && !data.error.value"
          description="创建一个项目，开始整理工作"
          action-label="新建项目"
          action-type="primary"
          @action="showCreate = true"
        />
        <n-grid v-else-if="data.active.value.length" cols="1 s:2 l:3" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item v-for="project in data.active.value" :key="project.id">
            <n-card
              hoverable
              class="project-card"
              tabindex="0"
              @click="openProject(project)"
              @keydown.enter="openProject(project)"
            >
              <n-flex align="center" :size="12" :wrap="false">
                <n-avatar
                  :size="36"
                  :style="projectIconStyle(project)"
                  :data-testid="`project-icon-${project.id}`"
                >
                  <KbIcon name="iconoven:folder-open" :size="20" />
                </n-avatar>
                <n-flex vertical :size="2" style="flex: 1; min-width: 0">
                  <n-ellipsis :line-clamp="1" tooltip>
                    <n-text strong style="font-size: 15px">{{ project.name }}</n-text>
                  </n-ellipsis>
                  <n-text v-if="project.keyPrefix" depth="3" class="item-key">{{ project.keyPrefix }}</n-text>
                </n-flex>
                <div @click.stop @keydown.stop>
                  <n-dropdown
                    trigger="click"
                    :options="projectMenuOptions(project)"
                    @select="(key: string) => handleProjectAction(project, key)"
                  >
                    <n-button
                      quaternary
                      circle
                      size="small"
                      :data-testid="`project-card-menu-${project.id}`"
                      :aria-label="`项目 ${project.name} 更多操作`"
                    >
                      <template #icon><KbIcon name="iconoven:more-horizontal" :size="16" /></template>
                    </n-button>
                  </n-dropdown>
                </div>
              </n-flex>
              <n-flex class="project-card-meta" align="center" justify="space-between" :size="8">
                <n-flex align="center" :size="6">
                  <n-tag size="small" :bordered="false" :type="project.state === 'missing' ? 'warning' : 'success'">
                    {{ project.state === "missing" ? "目录缺失" : "进行中" }}
                  </n-tag>
                  <n-tag
                    v-if="project.id === data.selectedProjectId.value"
                    size="small"
                    type="primary"
                    :bordered="false"
                    data-testid="project-current-tag"
                  >
                    当前
                  </n-tag>
                </n-flex>
                <n-text depth="3" style="font-size: 12px">
                  {{ project.lastOpenedAt ? new Date(project.lastOpenedAt).toLocaleDateString("zh-CN") : "尚未打开" }}
                </n-text>
              </n-flex>
            </n-card>
          </n-grid-item>
        </n-grid>
      </n-space>

      <n-space v-if="data.archived.value.length" vertical :size="12">
        <n-flex align="center" :size="8">
          <n-text strong style="font-size: 15px">已归档</n-text>
          <n-tag size="small" round :bordered="false">{{ data.archived.value.length }}</n-tag>
        </n-flex>
        <n-grid cols="1 s:2 l:3" responsive="screen" :x-gap="16" :y-gap="16">
          <n-grid-item v-for="project in data.archived.value" :key="project.id">
            <n-card
              hoverable
              class="project-card archived"
              tabindex="0"
              @click="openProject(project)"
              @keydown.enter="openProject(project)"
            >
              <n-flex align="center" :size="12" :wrap="false">
                <n-avatar :size="36" :style="projectIconStyle(project)">
                  <KbIcon name="iconoven:folder-open" :size="20" />
                </n-avatar>
                <n-ellipsis :line-clamp="1" tooltip style="flex: 1; min-width: 0">
                  <n-text strong style="font-size: 15px">{{ project.name }}</n-text>
                </n-ellipsis>
                <div @click.stop @keydown.stop>
                  <n-dropdown
                    trigger="click"
                    :options="projectMenuOptions(project)"
                    @select="(key: string) => handleProjectAction(project, key)"
                  >
                    <n-button
                      quaternary
                      circle
                      size="small"
                      :data-testid="`project-card-menu-${project.id}`"
                      :aria-label="`项目 ${project.name} 更多操作`"
                    >
                      <template #icon><KbIcon name="iconoven:more-horizontal" :size="16" /></template>
                    </n-button>
                  </n-dropdown>
                </div>
              </n-flex>
              <n-flex class="project-card-meta" align="center" :size="8">
                <n-tag size="small" :bordered="false">已归档</n-tag>
                <n-tag
                  v-if="project.id === data.selectedProjectId.value"
                  size="small"
                  type="primary"
                  :bordered="false"
                  data-testid="project-current-tag"
                >
                  当前
                </n-tag>
              </n-flex>
            </n-card>
          </n-grid-item>
        </n-grid>
      </n-space>

      <n-modal :show="showCreate" preset="card" title="新建项目" class="create-dialog" :mask-closable="!saving" @update:show="showCreate = $event">
        <n-form @submit.prevent="create">
          <n-form-item label="项目名称" required>
            <n-input data-testid="project-name-input" :value="name" maxlength="100" placeholder="例如：产品研发" @update:value="setName" />
          </n-form-item>
          <n-form-item label="项目标识" required>
            <n-input v-model:value="slug" maxlength="64" placeholder="product-development" />
          </n-form-item>
          <n-form-item label="KEY 前缀" required>
            <n-input v-model:value="prefix" maxlength="6" placeholder="例如：PD" />
          </n-form-item>
          <n-form-item label="项目颜色">
            <n-color-picker data-testid="project-color-picker" v-model:value="color" :modes="['hex']" :show-alpha="false" />
          </n-form-item>
          <n-form-item label="从项目模板复制">
            <n-select
              data-testid="project-template-select"
              :consistent-menu-width="false"
              v-model:value="templateProjectId"
              clearable
              placeholder="不复制，创建空项目"
              :options="data.projects.value.filter((project) => project.state === 'active').map((project) => ({ label: project.name, value: project.id }))"
            />
          </n-form-item>
          <n-alert v-if="formError" type="error" :title="formError" />
          <n-space justify="end" :size="12" style="margin-top: 16px">
            <n-button :disabled="saving" @click="showCreate = false">取消</n-button>
            <n-button data-testid="project-submit-button" type="primary" :disabled="!ready" :loading="saving" @click="create">创建项目</n-button>
          </n-space>
        </n-form>
      </n-modal>

      <DeleteProjectModal
        v-model:show="showDelete"
        :project="deleteTarget"
        @deleted="handleProjectDeleted"
      />
    </n-space>
  </n-layout-content>
</template>
