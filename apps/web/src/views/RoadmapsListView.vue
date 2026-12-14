<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { NButton, NProgress, NSpace, NTag, useDialog, useMessage, type DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type {
  ItemKind,
  Priority,
  ProjectModule,
  Roadmap,
  RoadmapAutoRule,
  RoadmapCategoryCount,
  RoadmapType,
} from "../api/types";
import { buildModuleTreeOptions } from "../utils/moduleTree";
import { useRealtime } from "../composables/useRealtime";
import { useSplitSize } from "../composables/useSplitSize";
import { useTablePagination } from "../composables/useTablePagination";

const route = useRoute();
const router = useRouter();
const message = useMessage();
const dialog = useDialog();

const pid = computed(() => String(route.params.pid));
const roadmapsSplitSize = useSplitSize("kb.split.roadmaps", 0.2, 0.14, 0.34);
const tablePagination = useTablePagination(15);

const loading = ref(false);
const loadError = ref("");
const roadmaps = ref<Roadmap[]>([]);
const categories = ref<RoadmapCategoryCount[]>([]);
const totalCount = ref(0);

const selectedCategory = ref<string | null>(null);
const filterType = ref<RoadmapType | "all">("all");
const searchQuery = ref("");

// Metadata for auto-rule builder
const modules = ref<ProjectModule[]>([]);
const sprints = ref<Array<{ id: string; name: string }>>([]);
const releases = ref<Array<{ id: string; name: string }>>([]);

// Create / Edit modal state
const modalOpen = ref(false);
const editingId = ref<string | null>(null);
const submitting = ref(false);
const formName = ref("");
const formType = ref<RoadmapType>("board");
const formCategory = ref("默认");
const formDescription = ref("");
const formAutoEnabled = ref(false);
const formAutoModuleId = ref<string | null>(null);
const formAutoIncludeChild = ref(true);
const formAutoReleaseId = ref<string | null>(null);
const formAutoSprintId = ref<string | null>(null);
const formAutoPriorities = ref<Priority[]>([]);
const formAutoKinds = ref<ItemKind[]>([]);

// Quick category creation modal
const categoryModalOpen = ref(false);
const newCategoryName = ref("");
const extraCategories = ref<string[]>([]);

const moduleTreeOptions = computed(() => buildModuleTreeOptions(modules.value));
const sprintOptions = computed(() => sprints.value.map((s) => ({ label: s.name, value: s.id })));
const releaseOptions = computed(() => releases.value.map((r) => ({ label: r.name, value: r.id })));

const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];
const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "功能", value: "feature" },
  { label: "任务", value: "task" },
  { label: "用户故事", value: "story" },
  { label: "缺陷", value: "bug" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];

const mergedCategories = computed(() => {
  const map = new Map<string, number>();
  for (const cat of categories.value) {
    map.set(cat.name, cat.count);
  }
  for (const extra of extraCategories.value) {
    if (!map.has(extra)) map.set(extra, 0);
  }
  return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
});

const categorySelectOptions = computed(() => {
  const names = new Set<string>(["默认", ...mergedCategories.value.map((c) => c.name)]);
  return Array.from(names).map((name) => ({ label: name, value: name }));
});

const typeFilterOptions: Array<{ label: string; value: RoadmapType | "all" }> = [
  { label: "全部类型", value: "all" },
  { label: "看板型", value: "board" },
  { label: "时间线型", value: "timeline" },
];

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const res = await kbApi.roadmaps.list(pid.value, {
      ...(searchQuery.value.trim() ? { q: searchQuery.value.trim() } : {}),
      ...(filterType.value !== "all" ? { type: filterType.value } : {}),
      ...(selectedCategory.value ? { category: selectedCategory.value } : {}),
    });
    roadmaps.value = res.roadmaps;
    categories.value = res.categories;
    totalCount.value = res.total;
  } catch (cause: unknown) {
    loadError.value = cause instanceof Error ? cause.message : "加载路线图列表失败";
  } finally {
    loading.value = false;
  }
}

async function loadMeta(): Promise<void> {
  try {
    const [mods, sp, rel] = await Promise.all([
      kbApi.projectModules.list(pid.value).catch(() => ({ modules: [] })),
      kbApi.sprints.list(pid.value).catch(() => ({ sprints: [] })),
      kbApi.releases.list(pid.value).catch(() => ({ releases: [] })),
    ]);
    modules.value = mods.modules;
    sprints.value = sp.sprints.map((s) => ({ id: s.id, name: s.name }));
    releases.value = rel.releases.map((r) => ({ id: r.id, name: r.name }));
  } catch {
    /* ignore */
  }
}

useRealtime(pid.value, load);

function openCreateModal(presetType: RoadmapType = "board"): void {
  editingId.value = null;
  formName.value = "";
  formType.value = presetType;
  formCategory.value = selectedCategory.value ?? "默认";
  formDescription.value = "";
  formAutoEnabled.value = false;
  formAutoModuleId.value = null;
  formAutoIncludeChild.value = true;
  formAutoReleaseId.value = null;
  formAutoSprintId.value = null;
  formAutoPriorities.value = [];
  formAutoKinds.value = [];
  modalOpen.value = true;
}

function openEditModal(rm: Roadmap): void {
  editingId.value = rm.id;
  formName.value = rm.name;
  formType.value = rm.type;
  formCategory.value = rm.category;
  formDescription.value = rm.description;
  const rule = rm.autoRule;
  formAutoEnabled.value = Boolean(rule && rule.enabled !== false);
  formAutoModuleId.value = rule?.moduleId ?? null;
  formAutoIncludeChild.value = rule?.includeChildModules !== false;
  formAutoReleaseId.value = rule?.releaseId ?? null;
  formAutoSprintId.value = rule?.sprintId ?? null;
  formAutoPriorities.value = [...(rule?.priorities ?? [])];
  formAutoKinds.value = [...(rule?.kinds ?? [])];
  modalOpen.value = true;
}

function buildAutoRulePayload(): RoadmapAutoRule | null {
  if (!formAutoEnabled.value) return null;
  const hasAny =
    Boolean(formAutoModuleId.value) ||
    Boolean(formAutoReleaseId.value) ||
    Boolean(formAutoSprintId.value) ||
    formAutoPriorities.value.length > 0 ||
    formAutoKinds.value.length > 0;
  if (!hasAny) return null;
  return {
    enabled: true,
    moduleId: formAutoModuleId.value,
    includeChildModules: formAutoIncludeChild.value,
    releaseId: formAutoReleaseId.value,
    sprintId: formAutoSprintId.value,
    ...(formAutoPriorities.value.length ? { priorities: formAutoPriorities.value } : {}),
    ...(formAutoKinds.value.length ? { kinds: formAutoKinds.value } : {}),
  };
}

async function submitForm(): Promise<void> {
  const name = formName.value.trim();
  if (!name || submitting.value) return;
  submitting.value = true;
  try {
    const autoRule = buildAutoRulePayload();
    if (editingId.value) {
      await kbApi.roadmaps.patch(pid.value, editingId.value, {
        name,
        type: formType.value,
        category: formCategory.value.trim() || "默认",
        description: formDescription.value.trim(),
        autoRule,
      });
      message.success("路线图已更新");
      modalOpen.value = false;
      await load();
    } else {
      const res = await kbApi.roadmaps.create(pid.value, {
        name,
        type: formType.value,
        category: formCategory.value.trim() || "默认",
        description: formDescription.value.trim(),
        autoRule,
      });
      message.success(`已创建路线图「${res.roadmap.name}」`);
      modalOpen.value = false;
      await router.push(`/projects/${pid.value}/roadmaps/${res.roadmap.id}`);
    }
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存路线图失败");
  } finally {
    submitting.value = false;
  }
}

function confirmDelete(rm: Roadmap): void {
  dialog.warning({
    title: "删除路线图",
    content: `确定要删除路线图「${rm.name}」吗？仅删除该规划视图，不会删除任何工作项。`,
    positiveText: "确认删除",
    negativeText: "取消",
    onPositiveClick: async () => {
      try {
        await kbApi.roadmaps.delete(pid.value, rm.id);
        message.success(`已删除路线图「${rm.name}」`);
        await load();
      } catch (cause: unknown) {
        message.error(cause instanceof Error ? cause.message : "删除失败");
      }
    },
  });
}

function addCategory(): void {
  const trimmed = newCategoryName.value.trim();
  if (!trimmed) return;
  if (!extraCategories.value.includes(trimmed)) {
    extraCategories.value.push(trimmed);
  }
  selectedCategory.value = trimmed;
  newCategoryName.value = "";
  categoryModalOpen.value = false;
  openCreateModal("board");
  message.info(`类别「${trimmed}」将在创建首条路线图后持久保存`);
}

function openDetail(rm: Roadmap): void {
  void router.push(`/projects/${pid.value}/roadmaps/${rm.id}`);
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const columns = computed<DataTableColumns<Roadmap>>(() => [
  {
    title: "名称",
    key: "name",
    width: 220,
    fixed: "left",
    ellipsis: { tooltip: true },
    render: (row: Roadmap) =>
      h("div", { class: "kb-rm-name-cell" }, [
        h(
          NButton,
          {
            text: true,
            type: "primary",
            class: "kb-rm-name-link",
            "data-testid": `roadmap-open-${row.id}`,
            onClick: () => openDetail(row),
          },
          { default: () => row.name },
        ),
        row.description
          ? h("div", { class: "kb-rm-desc", title: row.description }, row.description)
          : null,
      ]),
  },
  {
    title: "类型",
    key: "type",
    width: 82,
    render: (row: Roadmap) =>
      h(
        NTag,
        {
          size: "small",
          bordered: false,
          type: row.type === "timeline" ? "info" : "success",
        },
        { default: () => (row.type === "timeline" ? "时间线" : "看板") },
      ),
  },
  {
    title: "类别",
    key: "category",
    width: 92,
    render: (row: Roadmap) =>
      h(NTag, { size: "small", bordered: false }, { default: () => row.category }),
  },
  {
    title: "已收录需求",
    key: "itemCount",
    width: 96,
    align: "right",
    render: (row: Roadmap) => h("span", { class: "num-cell" }, `${row.itemCount} 项`),
  },
  {
    title: "完成进度",
    key: "progress",
    width: 136,
    render: (row: Roadmap) => {
      const pct = row.itemCount > 0 ? Math.round((row.completedCount / row.itemCount) * 100) : 0;
      return h("div", { style: "display:flex;align-items:center;gap:8px" }, [
        h(NProgress, {
          type: "line",
          percentage: pct,
          showIndicator: false,
          height: 6,
          style: "flex:1;min-width:72px",
        }),
        h("span", { class: "num-cell", style: "font-size:12px;width:36px;text-align:right" }, `${pct}%`),
      ]);
    },
  },
  {
    title: "收录方式",
    key: "autoRuleActive",
    width: 104,
    render: (row: Roadmap) =>
      h(
        NTag,
        {
          size: "small",
          bordered: false,
          type: row.autoRuleActive ? "warning" : "default",
        },
        { default: () => (row.autoRuleActive ? "手动 + 自动" : "手动挑选") },
      ),
  },
  {
    title: "更新时间",
    key: "updatedAt",
    width: 132,
    render: (row: Roadmap) => h("span", { class: "num-cell" }, formatTime(row.updatedAt)),
  },
  {
    title: "操作",
    key: "actions",
    width: 108,
    fixed: "right",
    render: (row: Roadmap) =>
      h(NSpace, { size: 4 }, {
        default: () => [
          h(
            NButton,
            {
              size: "tiny",
              quaternary: true,
              onClick: (e: MouseEvent) => {
                e.stopPropagation();
                openEditModal(row);
              },
            },
            { default: () => "设置" },
          ),
          h(
            NButton,
            {
              size: "tiny",
              quaternary: true,
              type: "error",
              onClick: (e: MouseEvent) => {
                e.stopPropagation();
                confirmDelete(row);
              },
            },
            { default: () => "删除" },
          ),
        ],
      }),
  },
]);

watch([pid, selectedCategory, filterType], () => {
  void load();
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(searchQuery, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void load(), 220);
});

onMounted(() => {
  void Promise.all([load(), loadMeta()]);
});
</script>

<template>
  <div class="kb-page-fluid is-wide is-fill kb-roadmaps-shell" data-testid="roadmaps-list-view">
    <n-page-header
      title="项目路线图"
      :subtitle="`共 ${totalCount} 张路线图 · 支持看板与甘特时间线双模式规划追踪`"
    >
      <template #extra>
        <n-space :size="8">
          <n-button
            size="small"
            secondary
            data-testid="roadmaps-goto-workspace"
            @click="router.push('/roadmaps')"
          >
            <template #icon><KbIcon name="iconoven:roadmap" :size="14" /></template>
            跨项目总路线图
          </n-button>
          <n-button
            size="small"
            type="primary"
            data-testid="roadmaps-create-btn"
            @click="openCreateModal('board')"
          >
            <template #icon><KbIcon name="iconoven:plus" :size="14" /></template>
            新建路线图
          </n-button>
        </n-space>
      </template>
    </n-page-header>

    <n-split
      direction="horizontal"
      v-model:size="roadmapsSplitSize"
      :min="0.14"
      :max="0.34"
      class="kb-workbench-split"
    >
      <template #1>
        <div class="kb-split-pane kb-split-pane-left">
          <!-- Left category sidebar -->
          <n-card
            size="small"
            title="路线图分类"
            class="kb-rm-cat-sidebar"
            :content-style="{ padding: '6px', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }"
            data-testid="roadmaps-category-sidebar"
          >
        <template #header-extra>
          <n-tooltip>
            <template #trigger>
              <n-button
                size="tiny"
                quaternary
                circle
                aria-label="新建路线图类别"
                data-testid="roadmap-add-category-btn"
                @click="categoryModalOpen = true"
              >
                <template #icon><KbIcon name="iconoven:plus" :size="16" /></template>
              </n-button>
            </template>
            新建路线图类别
          </n-tooltip>
        </template>

        <n-scrollbar class="kb-workbench-pane-scroll">
          <n-list hoverable clickable :show-divider="false" size="small">
          <n-list-item
            :class="{ 'kb-rm-cat-item-active': selectedCategory === null }"
            data-testid="roadmap-cat-all"
            @click="selectedCategory = null"
          >
            <n-flex align="center" justify="space-between" :size="8" :wrap="false">
              <n-ellipsis :line-clamp="1">全部路线图</n-ellipsis>
              <n-tag size="tiny" round :bordered="false">{{ totalCount }}</n-tag>
            </n-flex>
          </n-list-item>

          <n-list-item
            v-for="cat in mergedCategories"
            :key="cat.name"
            :class="{ 'kb-rm-cat-item-active': selectedCategory === cat.name }"
            :data-testid="`roadmap-cat-${cat.name}`"
            @click="selectedCategory = cat.name"
          >
            <n-flex align="center" justify="space-between" :size="8" :wrap="false">
              <n-ellipsis :line-clamp="1">{{ cat.name }}</n-ellipsis>
              <n-tag size="tiny" round :bordered="false">{{ cat.count }}</n-tag>
            </n-flex>
          </n-list-item>
          </n-list>
        </n-scrollbar>
      </n-card>
        </div>
      </template>

      <template #2>
        <!-- Right management table -->
        <section class="kb-split-pane kb-split-pane-right kb-rm-main">
        <n-card size="small">
          <n-flex align="center" :size="8" wrap>
            <n-text strong style="font-size: 14px; margin-right: 4px">
              {{ selectedCategory ? `类别：${selectedCategory}` : "全部路线图" }}
            </n-text>
            <n-input
              v-model:value="searchQuery"
              size="small"
              clearable
              placeholder="搜索路线图名称或描述..."
              data-testid="roadmaps-search-input"
              style="width: 248px"
            >
              <template #prefix><KbIcon name="iconoven:search" :size="16" /></template>
            </n-input>
            <n-select
              v-model:value="filterType"
              size="small"
              :consistent-menu-width="false"
              :options="typeFilterOptions"
              data-testid="roadmaps-type-filter"
              style="width: 124px"
            />
          </n-flex>
        </n-card>

      <n-alert
        v-if="loadError"
        type="error"
        :title="loadError"
        data-testid="roadmaps-load-error"
      >
        <n-button size="tiny" secondary style="margin-top: 6px" @click="load">重试</n-button>
      </n-alert>

      <n-card :bordered="true" size="small" class="kb-rm-table-card kb-flex-table-card">
        <n-data-table
          :columns="columns"
          :data="roadmaps"
          :loading="loading"
          :row-key="(row: Roadmap) => row.id"
          :bordered="false"
          :scroll-x="880"
          flex-height
          style="flex: 1 1 auto; min-height: 0"
          :scrollbar-props="{ trigger: 'none' }"
          :pagination="tablePagination"
          size="small"
          data-testid="roadmaps-data-table"
        >
          <template #empty>
            <n-empty
              v-if="searchQuery.trim() || filterType !== 'all' || selectedCategory !== null"
              description="没有符合条件的路线图"
            >
              <template #extra>
                <n-button
                  size="small"
                  secondary
                  @click="searchQuery = ''; filterType = 'all'; selectedCategory = null"
                >
                  清除筛选
                </n-button>
              </template>
            </n-empty>
            <n-empty v-else description="当前项目尚未创建路线图">
              <template #extra>
                <n-space :size="10" justify="center">
                  <n-button size="small" type="primary" @click="openCreateModal('board')">
                    新建看板型路线图
                  </n-button>
                  <n-button size="small" secondary @click="openCreateModal('timeline')">
                    新建时间线型路线图
                  </n-button>
                </n-space>
              </template>
            </n-empty>
          </template>
        </n-data-table>
      </n-card>
    </section>
      </template>
    </n-split>

    <!-- Create / Edit Roadmap Modal -->
    <n-modal
      :show="modalOpen"
      preset="card"
      :title="editingId ? '路线图设置' : '新建路线图'"
      class="create-dialog"
      data-testid="roadmap-form-modal"
      @update:show="modalOpen = $event"
    >
      <n-form label-placement="top" @submit.prevent="submitForm">
        <n-form-item label="路线图名称" required>
          <n-input
            v-model:value="formName"
            maxlength="80"
            placeholder="例如：2026 Q4 核心架构演进、V3.0 发版看板"
            data-testid="roadmap-name-input"
          />
        </n-form-item>

        <n-grid :cols="2" :x-gap="12">
          <n-grid-item>
            <n-form-item label="模式类型">
              <n-select
                v-model:value="formType"
                :consistent-menu-width="false"
                data-testid="roadmap-type-select"
                :options="[
                  { label: '看板型（分列推进）', value: 'board' },
                  { label: '时间线型（甘特排期）', value: 'timeline' },
                ]"
              />
            </n-form-item>
          </n-grid-item>
          <n-grid-item>
            <n-form-item label="归属类别">
              <n-select
                v-model:value="formCategory"
                :consistent-menu-width="false"
                filterable
                tag
                :options="categorySelectOptions"
                data-testid="roadmap-category-select"
              />
            </n-form-item>
          </n-grid-item>
        </n-grid>

        <n-form-item label="说明（可选）">
          <n-input
            v-model:value="formDescription"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 3 }"
            placeholder="简要说明该路线图覆盖的业务目标"
          />
        </n-form-item>

        <n-card size="small" embedded>
          <template #header>
            <n-flex vertical :size="2">
              <n-text strong style="font-size: 13px">智能自动收录规则（可选）</n-text>
              <n-text depth="3" style="font-size: 12px; font-weight: 400">
                命中条件的新增或既有工作项将自动汇入此路线图，并可与手动挑选并存
              </n-text>
            </n-flex>
          </template>
          <template #header-extra>
            <n-switch v-model:value="formAutoEnabled" data-testid="roadmap-auto-switch" />
          </template>

          <n-collapse-transition :show="formAutoEnabled">
            <div>
              <n-grid :cols="2" :x-gap="10">
                <n-grid-item>
                  <n-form-item label="所属功能模块（含子模块）">
                    <n-tree-select
                      v-model:value="formAutoModuleId"
                      clearable
                      :consistent-menu-width="false"
                      placeholder="不限模块"
                      :options="moduleTreeOptions"
                    />
                  </n-form-item>
                </n-grid-item>
              <n-grid-item>
                <n-form-item label="所属版本">
                  <n-select
                    v-model:value="formAutoReleaseId"
                    clearable
                    placeholder="不限版本"
                    :consistent-menu-width="false"
                    :options="releaseOptions"
                  />
                </n-form-item>
              </n-grid-item>
            </n-grid>
            <n-grid :cols="2" :x-gap="10">
              <n-grid-item>
                <n-form-item label="所属迭代">
                  <n-select
                    v-model:value="formAutoSprintId"
                    clearable
                    placeholder="不限迭代"
                    :consistent-menu-width="false"
                    :options="sprintOptions"
                  />
                </n-form-item>
              </n-grid-item>
              <n-grid-item>
                <n-form-item label="优先级筛选">
                  <n-select
                    v-model:value="formAutoPriorities"
                    multiple
                    clearable
                    placeholder="不限优先级"
                    :consistent-menu-width="false"
                    :options="priorityOptions"
                  />
                </n-form-item>
              </n-grid-item>
            </n-grid>
            <n-form-item label="条目类型">
              <n-select
                v-model:value="formAutoKinds"
                multiple
                clearable
                placeholder="不限类型"
                :consistent-menu-width="false"
                :options="kindOptions"
              />
            </n-form-item>
            </div>
          </n-collapse-transition>
        </n-card>

        <n-space justify="end" :size="8" style="margin-top: 14px">
          <n-button size="small" @click="modalOpen = false">取消</n-button>
          <n-button
            size="small"
            type="primary"
            data-testid="roadmap-form-submit"
            :loading="submitting"
            :disabled="!formName.trim()"
            @click="submitForm"
          >
            {{ editingId ? "保存设置" : "创建并进入" }}
          </n-button>
        </n-space>
      </n-form>
    </n-modal>

    <!-- Add Category Modal -->
    <n-modal
      :show="categoryModalOpen"
      preset="card"
      title="新建路线图类别"
      style="width: 380px"
      @update:show="categoryModalOpen = $event"
    >
      <n-form label-placement="top" @submit.prevent="addCategory">
        <n-form-item label="类别名称" required>
          <n-input
            v-model:value="newCategoryName"
            maxlength="40"
            placeholder="例如：季度规划、版本交付、技术演进"
          />
        </n-form-item>
        <n-space justify="end" :size="8">
          <n-button size="small" @click="categoryModalOpen = false">取消</n-button>
          <n-button size="small" type="primary" :disabled="!newCategoryName.trim()" @click="addCategory">
            确定
          </n-button>
        </n-space>
      </n-form>
    </n-modal>
  </div>
</template>
