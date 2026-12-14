<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { kbApi } from "../api";
import { KboardError } from "../api/client";
import type {
  DocCategory,
  Item,
  ProjectDocDetail,
  ProjectDocSummary,
  ProjectModule,
} from "../api/types";
import { useRealtime } from "../composables/useRealtime";
import { useSplitSize } from "../composables/useSplitSize";
import { buildModuleTreeOptions } from "../utils/moduleTree";
import EmptyState from "../components/EmptyState.vue";
import ItemDrawer from "../components/ItemDrawer.vue";
import MarkdownEditor from "../components/MarkdownEditor.vue";

const route = useRoute();
const router = useRouter();
const message = useMessage();

const pid = computed(() => String(route.params.pid));
const docsSplitSize = useSplitSize("kb.split.docs", 0.25, 0.16, 0.4);

const CATEGORY_OPTIONS: Array<{
  label: string;
  value: DocCategory;
  tagType: "info" | "warning" | "default" | "success";
}> = [
  { label: "功能规范", value: "spec", tagType: "info" },
  { label: "架构决策（ADR）", value: "adr", tagType: "warning" },
  { label: "开发笔记", value: "note", tagType: "default" },
  { label: "阶段复盘", value: "retro", tagType: "success" },
];

const CATEGORY_SHORT: Record<DocCategory, string> = {
  spec: "规范",
  adr: "ADR",
  note: "笔记",
  retro: "复盘",
};

const CATEGORY_TEMPLATES: Record<DocCategory, string> = {
  adr: [
    "## 背景与问题",
    "",
    "描述当前面临的架构或技术选型背景，可引用关联条目（如 #KEY）。",
    "",
    "## 备选方案对比",
    "",
    "| 方案 | 优点 | 缺点 |",
    "| --- | --- | --- |",
    "| 方案 A |  |  |",
    "| 方案 B |  |  |",
    "",
    "## 决策结论",
    "",
    "最终选定方案与核心理由。",
    "",
    "## 影响范围与后续跟进",
    "",
    "- [ ] 确认相关任务与回归范围",
  ].join("\n"),
  spec: [
    "## 目标与背景",
    "",
    "说明该功能需要解决的问题与边界。",
    "",
    "## 核心流程与契约",
    "",
    "- 输入与前置条件：",
    "- 输出与验收标准：",
    "",
    "## 关联任务",
    "",
    "使用 `#KEY` 引用对应需求或任务卡片。",
  ].join("\n"),
  retro: [
    "## 本阶段亮点",
    "",
    "- ",
    "",
    "## 问题与根因",
    "",
    "- ",
    "",
    "## 改进动作",
    "",
    "- [ ] ",
  ].join("\n"),
  note: "",
};

const docs = ref<ProjectDocSummary[]>([]);
const totalDocs = ref(0);
const loadingList = ref(false);
const listError = ref("");

const activeDoc = ref<ProjectDocDetail | null>(null);
const loadingDoc = ref(false);
const savingDoc = ref(false);

const editTitle = ref("");
const editCategory = ref<DocCategory>("note");
const editModuleId = ref<string | null>(null);
const editBody = ref("");

const filterQ = ref("");
const filterCategory = ref<DocCategory | "all">("all");
const filterModuleId = ref<string | null>(null);
const includeArchived = ref(false);

const projectModules = ref<ProjectModule[]>([]);
const candidateItems = ref<Array<{ key: string; title: string }>>([]);

const createModalOpen = ref(false);
const createTitle = ref("");
const createCategory = ref<DocCategory>("adr");
const createModuleId = ref<string | null>(null);
const createUseTemplate = ref(true);
const creating = ref(false);

const drawerOpen = ref(false);
const drawerItem = ref<Item | null>(null);
const isNarrowViewport = ref(typeof window !== "undefined" ? window.innerWidth < 960 : false);

function onWindowResize(): void {
  isNarrowViewport.value = window.innerWidth < 960;
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;

const moduleFilterOptions = computed(() => [
  { key: "__unassigned__", label: "未归类" },
  ...buildModuleTreeOptions(projectModules.value),
]);
const moduleAssignOptions = computed(() => buildModuleTreeOptions(projectModules.value));

const isDirty = computed(() => {
  const doc = activeDoc.value;
  if (!doc) return false;
  return (
    editTitle.value.trim() !== doc.title ||
    editCategory.value !== doc.category ||
    (editModuleId.value ?? null) !== (doc.moduleId ?? null) ||
    editBody.value !== doc.body
  );
});

function categoryTagType(category: DocCategory): "info" | "warning" | "default" | "success" {
  return CATEGORY_OPTIONS.find((opt) => opt.value === category)?.tagType ?? "default";
}

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(iso),
  );
}

function syncEditorFromActive(): void {
  const doc = activeDoc.value;
  editTitle.value = doc?.title ?? "";
  editCategory.value = doc?.category ?? "note";
  editModuleId.value = doc?.moduleId ?? null;
  editBody.value = doc?.body ?? "";
}

async function loadMeta(): Promise<void> {
  const [modResult, itemsResult] = await Promise.all([
    kbApi.projectModules
      .list(pid.value)
      .catch(() => ({ modules: [] as ProjectModule[], totalCount: 0, unassignedCount: 0 })),
    kbApi.items
      .search(pid.value, { limit: 100 })
      .catch(() => ({ items: [] as Item[], total: 0 })),
  ]);
  projectModules.value = modResult.modules;
  candidateItems.value = itemsResult.items.map((item) => ({ key: item.key, title: item.title }));
}

async function loadDocs(silent = false): Promise<void> {
  if (!silent) loadingList.value = true;
  listError.value = "";
  try {
    const res = await kbApi.docs.list(pid.value, {
      ...(filterQ.value.trim() ? { q: filterQ.value.trim() } : {}),
      ...(filterCategory.value !== "all" ? { category: filterCategory.value } : {}),
      ...(filterModuleId.value ? { moduleId: filterModuleId.value } : {}),
      ...(includeArchived.value ? { includeArchived: true } : {}),
      limit: 200,
    });
    docs.value = res.docs;
    totalDocs.value = res.total;

    const queryDocId = typeof route.query.doc === "string" ? route.query.doc : null;
    if (queryDocId && activeDoc.value?.id !== queryDocId) {
      await openDoc(queryDocId, false);
    } else if (!activeDoc.value && res.docs.length > 0) {
      await openDoc(res.docs[0]!.id, true);
    }
  } catch (cause: unknown) {
    listError.value = cause instanceof Error ? cause.message : "读取文档列表失败";
  } finally {
    if (!silent) loadingList.value = false;
  }
}

async function openDoc(docId: string, syncQuery = true): Promise<void> {
  loadingDoc.value = true;
  try {
    const res = await kbApi.docs.get(pid.value, docId);
    activeDoc.value = res.doc;
    syncEditorFromActive();
    if (syncQuery && route.query.doc !== docId) {
      void router.replace({ query: { ...route.query, doc: docId } });
    }
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "读取文档详情失败");
  } finally {
    loadingDoc.value = false;
  }
}

function openCreateModal(defaultCategory: DocCategory = "adr"): void {
  createTitle.value = "";
  createCategory.value = defaultCategory;
  createModuleId.value =
    filterModuleId.value && filterModuleId.value !== "__unassigned__" ? filterModuleId.value : null;
  createUseTemplate.value = defaultCategory !== "note";
  createModalOpen.value = true;
}

async function submitCreateDoc(): Promise<void> {
  const title = createTitle.value.trim();
  if (!title || creating.value) return;
  creating.value = true;
  try {
    const body = createUseTemplate.value ? CATEGORY_TEMPLATES[createCategory.value] : "";
    const res = await kbApi.docs.create(pid.value, {
      title,
      category: createCategory.value,
      moduleId: createModuleId.value,
      body,
    });
    createModalOpen.value = false;
    activeDoc.value = res.doc;
    syncEditorFromActive();
    void router.replace({ query: { ...route.query, doc: res.doc.id } });
    await loadDocs(true);
    message.success(`已创建文档“${res.doc.title}”`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建文档失败");
  } finally {
    creating.value = false;
  }
}

async function saveDoc(): Promise<void> {
  const doc = activeDoc.value;
  if (!doc || savingDoc.value) return;
  const trimmedTitle = editTitle.value.trim();
  if (!trimmedTitle) {
    message.warning("文档标题不能为空");
    editTitle.value = doc.title;
    return;
  }
  if (!isDirty.value) return;
  savingDoc.value = true;
  try {
    const res = await kbApi.docs.patch(pid.value, doc.id, {
      version: doc.version,
      title: trimmedTitle,
      category: editCategory.value,
      moduleId: editModuleId.value,
      body: editBody.value,
    });
    activeDoc.value = res.doc;
    syncEditorFromActive();
    await loadDocs(true);
    message.success("文档已保存");
  } catch (cause: unknown) {
    if (cause instanceof KboardError && cause.code === "DOC_VERSION_CONFLICT") {
      message.warning("文档已被其他会话修改，已为你刷新最新版本");
      await openDoc(doc.id, false);
    } else {
      message.error(cause instanceof Error ? cause.message : "保存文档失败");
    }
  } finally {
    savingDoc.value = false;
  }
}

async function togglePin(): Promise<void> {
  const doc = activeDoc.value;
  if (!doc || savingDoc.value) return;
  savingDoc.value = true;
  try {
    const res = await kbApi.docs.patch(pid.value, doc.id, {
      version: doc.version,
      pinned: !doc.pinned,
    });
    activeDoc.value = res.doc;
    await loadDocs(true);
    message.success(res.doc.pinned ? "已置顶文档" : "已取消置顶");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新置顶状态失败");
  } finally {
    savingDoc.value = false;
  }
}

async function toggleArchive(): Promise<void> {
  const doc = activeDoc.value;
  if (!doc || savingDoc.value) return;
  savingDoc.value = true;
  try {
    const res = doc.archivedAt
      ? await kbApi.docs.restore(pid.value, doc.id)
      : await kbApi.docs.archive(pid.value, doc.id);
    activeDoc.value = res.doc;
    await loadDocs(true);
    message.success(res.doc.archivedAt ? "文档已归档" : "文档已恢复");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "操作失败");
  } finally {
    savingDoc.value = false;
  }
}

async function deleteActiveDoc(): Promise<void> {
  const doc = activeDoc.value;
  if (!doc || savingDoc.value) return;
  savingDoc.value = true;
  try {
    await kbApi.docs.delete(pid.value, doc.id);
    activeDoc.value = null;
    syncEditorFromActive();
    const { doc: _removed, ...rest } = route.query;
    void router.replace({ query: rest });
    await loadDocs(true);
    message.success("文档已永久删除");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "删除文档失败");
  } finally {
    savingDoc.value = false;
  }
}

async function uploadDocImage(file: File): Promise<{ name: string; url: string }> {
  const doc = activeDoc.value;
  if (!doc) throw new Error("请先选择或创建文档");
  const ext = file.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
  const filename = file.name && file.name !== "image.png" ? file.name : `doc-${Date.now()}.${ext}`;
  const form = new FormData();
  form.append("file", file, filename);
  const uploaded = await kbApi.docs.uploadAttachment(pid.value, doc.id, form);
  return {
    name: uploaded.attachment.name,
    url: kbApi.docs.attachmentContentUrl(pid.value, uploaded.attachment.id),
  };
}

async function openLinkedItem(key: string): Promise<void> {
  try {
    const res = await kbApi.items.get(pid.value, key);
    drawerItem.value = res.item;
    drawerOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : `无法打开条目 ${key}`);
  }
}

function clearFilters(): void {
  filterQ.value = "";
  filterCategory.value = "all";
  filterModuleId.value = null;
  includeArchived.value = false;
}

function handleKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    if (activeDoc.value && isDirty.value) {
      event.preventDefault();
      void saveDoc();
    }
  }
}

useRealtime(pid.value, async () => {
  await loadDocs(true);
  if (activeDoc.value && !isDirty.value) {
    await openDoc(activeDoc.value.id, false);
  }
});

watch([filterCategory, filterModuleId, includeArchived], () => {
  void loadDocs();
});

watch(filterQ, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void loadDocs();
  }, 220);
});

watch(
  () => route.query.doc,
  (docId) => {
    if (typeof docId === "string" && docId && docId !== activeDoc.value?.id) {
      void openDoc(docId, false);
    }
  },
);

watch(pid, async () => {
  activeDoc.value = null;
  syncEditorFromActive();
  await Promise.all([loadMeta(), loadDocs()]);
});

onMounted(async () => {
  window.addEventListener("keydown", handleKeydown);
  window.addEventListener("resize", onWindowResize);
  onWindowResize();
  await Promise.all([loadMeta(), loadDocs()]);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", handleKeydown);
  window.removeEventListener("resize", onWindowResize);
  if (searchTimer) clearTimeout(searchTimer);
});
</script>

<template>
  <div
    class="list-page kb-page-fluid is-wide is-fill"
    data-testid="docs-page"
  >
    <div class="list-stack kb-docs-stack">
      <n-page-header title="项目文档" :subtitle="`共 ${totalDocs} 篇知识文档与架构决策（ADR）`">
        <template #extra>
          <n-flex align="center" :size="8" wrap>
            <n-button secondary size="small" :loading="loadingList" @click="loadDocs()">
              <template #icon><KbIcon name="iconoven:refresh" :size="15" /></template>
              刷新
            </n-button>
            <n-button
              type="primary"
              size="small"
              data-testid="doc-new-button"
              @click="openCreateModal('adr')"
            >
              <template #icon><KbIcon name="iconoven:plus" :size="15" /></template>
              新建文档
            </n-button>
          </n-flex>
        </template>
      </n-page-header>

      <n-alert v-if="listError" type="error" :title="listError">
        <n-button size="small" @click="loadDocs()">重试</n-button>
      </n-alert>

      <n-split
        direction="horizontal"
        v-model:size="docsSplitSize"
        :min="0.16"
        :max="0.4"
        class="kb-workbench-split"
        data-testid="docs-workspace"
      >
        <template #1>
          <aside class="kb-split-pane kb-split-pane-left kb-docs-sidebar">
            <n-card
              size="small"
              class="kb-docs-sidebar-card"
              :content-style="{ padding: '12px', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }"
            >
            <n-space vertical :size="10">
              <n-input
                v-model:value="filterQ"
                size="small"
                clearable
                placeholder="全文检索文档标题与正文"
                data-testid="docs-search-input"
              >
                <template #prefix><KbIcon name="iconoven:search" :size="14" /></template>
              </n-input>

              <n-flex :size="4" wrap>
                <n-button
                  size="tiny"
                  :type="filterCategory === 'all' ? 'primary' : 'default'"
                  :secondary="filterCategory !== 'all'"
                  data-testid="docs-cat-all"
                  @click="filterCategory = 'all'"
                >
                  全部
                </n-button>
                <n-button
                  v-for="opt in CATEGORY_OPTIONS"
                  :key="opt.value"
                  size="tiny"
                  :type="filterCategory === opt.value ? 'primary' : 'default'"
                  :secondary="filterCategory !== opt.value"
                  :data-testid="`docs-cat-${opt.value}`"
                  @click="filterCategory = opt.value"
                >
                  {{ CATEGORY_SHORT[opt.value] }}
                </n-button>
              </n-flex>

              <n-tree-select
                v-if="projectModules.length > 0"
                v-model:value="filterModuleId"
                size="small"
                clearable
                :consistent-menu-width="false"
                placeholder="按所属模块筛选"
                :options="moduleFilterOptions"
                data-testid="docs-module-filter"
              />

              <n-flex align="center" justify="space-between">
                <n-checkbox v-model:checked="includeArchived" size="small" data-testid="docs-archived-toggle">
                  包含已归档
                </n-checkbox>
                <n-button
                  v-if="filterQ || filterCategory !== 'all' || filterModuleId || includeArchived"
                  size="tiny"
                  quaternary
                  @click="clearFilters"
                >
                  重置
                </n-button>
              </n-flex>
            </n-space>

            <n-skeleton v-if="loadingList && !docs.length" text :repeat="4" style="margin-top: 12px" />

            <n-scrollbar v-else-if="docs.length > 0" class="kb-docs-list" data-testid="docs-list">
              <n-list hoverable clickable bordered size="small">
                <n-list-item
                  v-for="entry in docs"
                  :key="entry.id"
                  class="kb-docs-list-item"
                  :class="{
                    'is-active': activeDoc?.id === entry.id,
                    'is-archived': Boolean(entry.archivedAt),
                  }"
                  :data-testid="`doc-list-item-${entry.id}`"
                  @click="openDoc(entry.id)"
                >
                  <n-thing content-style="margin-top: 4px">
                    <template #header>
                      <n-ellipsis :line-clamp="1">{{ entry.title }}</n-ellipsis>
                    </template>
                    <template #header-extra>
                      <n-tag v-if="entry.pinned" size="tiny" type="primary" :bordered="false">置顶</n-tag>
                    </template>
                    <template v-if="entry.excerpt" #description>
                      <n-ellipsis :line-clamp="2" :tooltip="false">
                        <n-text depth="3" style="font-size: 12px">{{ entry.excerpt }}</n-text>
                      </n-ellipsis>
                    </template>
                    <template #footer>
                      <n-flex align="center" justify="space-between" :size="6" wrap>
                        <n-flex align="center" :size="4" wrap>
                          <n-tag size="tiny" :type="categoryTagType(entry.category)" :bordered="false">
                            {{ CATEGORY_SHORT[entry.category] }}
                          </n-tag>
                          <n-tag v-if="entry.moduleName" size="tiny" :bordered="false">
                            {{ entry.moduleName }}
                          </n-tag>
                          <n-tag v-if="entry.archivedAt" size="tiny" type="error" :bordered="false">已归档</n-tag>
                        </n-flex>
                        <n-text depth="3" style="font-size: 11px">
                          <template v-if="entry.linkedItemCount > 0">关联 {{ entry.linkedItemCount }} · </template>
                          {{ formatTime(entry.updatedAt) }}
                        </n-text>
                      </n-flex>
                    </template>
                  </n-thing>
                </n-list-item>
              </n-list>
            </n-scrollbar>

            <div v-else style="padding: 18px 0">
              <EmptyState
                description="暂无匹配的文档"
                action-label="新建 ADR 文档"
                size="small"
                @action="openCreateModal('adr')"
              />
            </div>
          </n-card>
          </aside>
        </template>

        <template #2>
          <section class="kb-split-pane kb-split-pane-right kb-docs-editor-shell">
            <n-card v-if="loadingDoc && !activeDoc" size="small" class="kb-docs-detail-card">
              <n-skeleton text :repeat="8" />
            </n-card>

            <n-card
              v-else-if="activeDoc"
              size="small"
              class="kb-docs-detail-card"
              :content-style="{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }"
              data-testid="doc-detail-card"
            >
              <n-flex align="center" :size="8" :wrap="false" style="flex: 0 0 auto">
                <n-input
                  v-model:value="editTitle"
                  size="large"
                  placeholder="输入文档标题"
                  data-testid="doc-title-input"
                  style="flex: 1; min-width: 0; font-weight: 600"
                />
                <n-button
                  v-if="isDirty"
                  type="primary"
                  size="small"
                  :loading="savingDoc"
                  data-testid="doc-save-button"
                  @click="saveDoc"
                >
                  保存更改
                </n-button>
                <n-tag
                  v-else
                  size="small"
                  type="success"
                  :bordered="false"
                  data-testid="doc-saved-badge"
                  style="flex-shrink: 0"
                >
                  已保存
                </n-tag>
              </n-flex>

              <div class="kb-docs-meta-row">
                <n-flex align="center" :size="8" wrap>
                  <n-select
                    v-model:value="editCategory"
                    size="small"
                    :consistent-menu-width="false"
                    :options="CATEGORY_OPTIONS.map((o) => ({ label: o.label, value: o.value }))"
                    style="width: 172px"
                    data-testid="doc-category-select"
                  />
                  <n-tree-select
                    v-model:value="editModuleId"
                    size="small"
                    clearable
                    :consistent-menu-width="false"
                    placeholder="归属功能模块"
                    :options="moduleAssignOptions"
                    style="width: 176px"
                    data-testid="doc-module-select"
                  />
                  <n-tag size="small" :bordered="false">v{{ activeDoc.version }}</n-tag>
                  <n-tag v-if="activeDoc.archivedAt" size="small" type="error" :bordered="false">已归档</n-tag>
                </n-flex>

                <n-flex align="center" :size="6" wrap>
                  <n-button
                    size="tiny"
                    :type="activeDoc.pinned ? 'primary' : 'default'"
                    :secondary="!activeDoc.pinned"
                    data-testid="doc-pin-button"
                    @click="togglePin"
                  >
                    {{ activeDoc.pinned ? "取消置顶" : "置顶" }}
                  </n-button>
                  <n-button
                    size="tiny"
                    secondary
                    data-testid="doc-archive-button"
                    @click="toggleArchive"
                  >
                    {{ activeDoc.archivedAt ? "恢复文档" : "归档" }}
                  </n-button>
                  <n-popconfirm
                    positive-text="永久删除"
                    negative-text="取消"
                    @positive-click="deleteActiveDoc"
                  >
                    <template #trigger>
                      <n-button size="tiny" quaternary type="error" data-testid="doc-delete-button">
                        删除
                      </n-button>
                    </template>
                    确定永久删除文档“{{ activeDoc.title }}”及其内嵌图片吗？此操作不可撤销。
                  </n-popconfirm>
                </n-flex>
              </div>

              <MarkdownEditor
                v-model="editBody"
                :project-id="pid"
                :upload-image="uploadDocImage"
                :candidate-items="candidateItems"
                :min-rows="14"
                :default-mode="isNarrowViewport ? 'edit' : 'split'"
                fill-height
                test-id="doc-body-editor"
                placeholder="使用 Markdown 编写架构决策（ADR）、规范或复盘笔记；输入 #KEY 关联任务，Ctrl+V 自动上传粘贴图片，Ctrl+S 保存"
                @submit="saveDoc"
                @navigate="openLinkedItem"
              />

              <n-card
                v-if="activeDoc.linkedItems.length > 0"
                size="small"
                class="kb-docs-linked-card"
                data-testid="doc-linked-items"
              >
                <template #header>
                  <n-flex align="center" :size="6">
                    <KbIcon name="iconoven:link" :size="15" />
                    <span>本文档关联的工作项（{{ activeDoc.linkedItems.length }}）</span>
                  </n-flex>
                </template>
                <n-flex :size="6" wrap style="min-width: 0">
                  <n-button
                    v-for="itemRef in activeDoc.linkedItems"
                    :key="itemRef.id"
                    size="tiny"
                    secondary
                    style="max-width: 100%"
                    :data-testid="`doc-linked-item-${itemRef.key}`"
                    @click="openLinkedItem(itemRef.key)"
                  >
                    <n-ellipsis :line-clamp="1" tooltip style="max-width: min(360px, 60vw)">
                      #{{ itemRef.key }} · {{ itemRef.title }}（{{ itemRef.statusName }}）
                    </n-ellipsis>
                  </n-button>
                </n-flex>
              </n-card>
            </n-card>

            <n-card v-else size="small" class="kb-docs-detail-card">
              <EmptyState
                description="选择左侧一篇文档开始阅读，或新建架构决策（ADR）与项目笔记"
                action-label="新建 ADR 架构决策"
                @action="openCreateModal('adr')"
              />
            </n-card>
          </section>
        </template>
      </n-split>
    </div>

    <n-modal
      :show="createModalOpen"
      preset="card"
      title="新建项目文档"
      class="create-dialog"
      data-testid="doc-create-modal"
      :mask-closable="!creating"
      @update:show="createModalOpen = $event"
    >
      <n-form label-placement="top" @submit.prevent="submitCreateDoc">
        <n-form-item label="文档标题" required>
          <n-input
            v-model:value="createTitle"
            placeholder="例如：ADR-001 采用本地 SQLite 分库方案"
            data-testid="doc-create-title"
            maxlength="200"
          />
        </n-form-item>
        <n-form-item label="文档分类">
          <n-select
            v-model:value="createCategory"
            :consistent-menu-width="false"
            :options="CATEGORY_OPTIONS.map((o) => ({ label: o.label, value: o.value }))"
            data-testid="doc-create-category"
          />
        </n-form-item>
        <n-form-item v-if="projectModules.length > 0" label="所属功能模块（可选）">
          <n-tree-select
            v-model:value="createModuleId"
            clearable
            :consistent-menu-width="false"
            placeholder="不归属具体模块"
            :options="moduleAssignOptions"
            data-testid="doc-create-module"
          />
        </n-form-item>
        <n-form-item v-if="createCategory !== 'note'">
          <n-checkbox v-model:checked="createUseTemplate">
            套用「{{ CATEGORY_SHORT[createCategory] }}」结构化 Markdown 骨架模板
          </n-checkbox>
        </n-form-item>
        <n-space justify="end" :size="10">
          <n-button :disabled="creating" @click="createModalOpen = false">取消</n-button>
          <n-button
            type="primary"
            :loading="creating"
            :disabled="!createTitle.trim()"
            data-testid="doc-create-submit"
            @click="submitCreateDoc"
          >
            创建文档
          </n-button>
        </n-space>
      </n-form>
    </n-modal>

    <ItemDrawer
      :show="drawerOpen"
      :project-id="pid"
      :item="drawerItem"
      @update:show="drawerOpen = $event"
      @changed="loadDocs(true)"
      @navigate="openLinkedItem"
    />
  </div>
</template>
