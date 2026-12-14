<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage, type TreeOption } from "naive-ui";
import { kbApi } from "../api";
import type { BoardColumn, Item, ItemKind, Priority, ProjectModule } from "../api/types";
import { buildModuleTreeOptions } from "../utils/moduleTree";

const props = defineProps<{
  show: boolean;
  projectId: string;
  roadmapId: string;
  existingKeys: string[];
  modules: ProjectModule[];
  columns: BoardColumn[];
}>();

const emit = defineEmits<{
  (e: "update:show", value: boolean): void;
  (e: "added"): void;
}>();

const message = useMessage();

const activeTab = ref<"pick" | "create">("pick");
const loading = ref(false);
const submitting = ref(false);
const poolItems = ref<Item[]>([]);
const selectedKeys = ref<string[]>([]);
const searchQuery = ref("");
const filterModuleId = ref<string | null>(null);
const filterStatusId = ref<string | null>(null);
const filterPriority = ref<Priority | null>(null);

// Quick create form state
const newTitle = ref("");
const newKind = ref<ItemKind>("feature");
const newPriority = ref<Priority>(2);
const newModuleId = ref<string | null>(null);
const newStartTs = ref<number | null>(null);
const newDueTs = ref<number | null>(null);
const newBody = ref("");

const existingSet = computed(() => new Set(props.existingKeys));

const moduleTreeSelectOptions = computed(() => buildModuleTreeOptions(props.modules));

const treeData = computed<TreeOption[]>(() => [
  {
    key: "__all__",
    label: `全部需求 (${poolItems.value.length})`,
    children: buildModuleTreeOptions(props.modules),
  },
]);

const statusOptions = computed(() =>
  props.columns.map((c) => ({ label: c.name, value: c.id })),
);
const statusNameById = computed(() => new Map(props.columns.map((c) => [c.id, c.name])));
const moduleNameById = computed(() => new Map(props.modules.map((m) => [m.id, m.name])));

const kindOptions: Array<{ label: string; value: ItemKind }> = [
  { label: "功能", value: "feature" },
  { label: "任务", value: "task" },
  { label: "用户故事", value: "story" },
  { label: "缺陷", value: "bug" },
  { label: "维护", value: "chore" },
  { label: "调研", value: "spike" },
  { label: "文档", value: "doc" },
];

const priorityOptions: Array<{ label: string; value: Priority }> = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];

function collectDescendantModuleIds(rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of props.modules) {
      if (mod.parentId && result.has(mod.parentId) && !result.has(mod.id)) {
        result.add(mod.id);
        changed = true;
      }
    }
  }
  return result;
}

const filteredPool = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  const allowedModules = filterModuleId.value
    ? collectDescendantModuleIds(filterModuleId.value)
    : null;

  return poolItems.value.filter((item) => {
    if (allowedModules && (!item.moduleId || !allowedModules.has(item.moduleId))) {
      return false;
    }
    if (filterStatusId.value && item.statusId !== filterStatusId.value) return false;
    if (filterPriority.value !== null && item.priority !== filterPriority.value) return false;
    if (q) {
      const hay = `${item.key} ${item.title}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
});

async function loadPool(): Promise<void> {
  loading.value = true;
  try {
    const res = await kbApi.items.search(props.projectId, { limit: 200 });
    poolItems.value = res.items;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "加载需求池失败");
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.show,
  (visible) => {
    if (visible) {
      activeTab.value = "pick";
      selectedKeys.value = [];
      searchQuery.value = "";
      filterModuleId.value = null;
      filterStatusId.value = null;
      filterPriority.value = null;
      newTitle.value = "";
      newKind.value = "feature";
      newPriority.value = 2;
      newModuleId.value = null;
      newStartTs.value = null;
      newDueTs.value = null;
      newBody.value = "";
      void loadPool();
    }
  },
);

function onTreeSelect(keys: Array<string | number>): void {
  const picked = keys[0];
  if (!picked || picked === "__all__") {
    filterModuleId.value = null;
  } else {
    filterModuleId.value = String(picked);
  }
}

function toggleKey(key: string): void {
  if (existingSet.value.has(key)) return;
  const idx = selectedKeys.value.indexOf(key);
  if (idx >= 0) {
    selectedKeys.value.splice(idx, 1);
  } else {
    selectedKeys.value.push(key);
  }
}

function selectAllVisible(): void {
  const available = filteredPool.value
    .map((item) => item.key)
    .filter((key) => !existingSet.value.has(key));
  selectedKeys.value = Array.from(new Set([...selectedKeys.value, ...available]));
}

async function submitPicked(): Promise<void> {
  if (selectedKeys.value.length === 0 || submitting.value) return;
  submitting.value = true;
  try {
    const res = await kbApi.roadmaps.addItems(
      props.projectId,
      props.roadmapId,
      selectedKeys.value,
    );
    message.success(`已纳入 ${res.added} 条需求到路线图`);
    emit("update:show", false);
    emit("added");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "添加需求失败");
  } finally {
    submitting.value = false;
  }
}

function dateOnly(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function submitCreateAndAdd(): Promise<void> {
  const trimmed = newTitle.value.trim();
  if (!trimmed || submitting.value) return;
  const startDate = newStartTs.value ? dateOnly(newStartTs.value) : null;
  const dueDate = newDueTs.value ? dateOnly(newDueTs.value) : null;
  if (startDate && dueDate && startDate > dueDate) {
    message.warning("开始日期不能晚于截止日期");
    return;
  }
  submitting.value = true;
  try {
    const created = await kbApi.items.create(props.projectId, {
      title: trimmed,
      kind: newKind.value,
      priority: newPriority.value,
      ...(newModuleId.value ? { moduleId: newModuleId.value } : {}),
      ...(startDate ? { startDate } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(newBody.value.trim() ? { body: newBody.value.trim() } : {}),
    });
    await kbApi.roadmaps.addItems(props.projectId, props.roadmapId, [created.item.key]);
    message.success(`已新建 ${created.item.key} 并纳入当前路线图`);
    emit("update:show", false);
    emit("added");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "新建并纳入失败");
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="添加需求到路线图"
    class="kb-roadmap-picker-modal"
    data-testid="roadmap-item-picker-modal"
    @update:show="emit('update:show', $event)"
  >
    <n-tabs v-model:value="activeTab" type="line" size="small">
      <n-tab-pane name="pick" tab="从需求池挑选">
        <div class="kb-picker-layout">
          <n-card
            size="small"
            title="按功能模块筛选"
            class="kb-picker-tree-card"
            content-style="padding: 8px; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column;"
          >
            <n-scrollbar class="kb-picker-scroll">
              <n-tree
                block-line
                selectable
                default-expand-all
                :data="treeData"
                :selected-keys="[filterModuleId ?? '__all__']"
                @update:selected-keys="onTreeSelect"
              />
            </n-scrollbar>
          </n-card>

          <div class="kb-picker-main">
            <n-flex align="center" :size="8" wrap>
              <n-input
                v-model:value="searchQuery"
                size="small"
                clearable
                placeholder="搜索 KEY 或标题..."
                data-testid="picker-search-input"
                style="flex: 1; min-width: 160px"
              />
              <n-select
                v-model:value="filterStatusId"
                size="small"
                clearable
                placeholder="状态"
                :consistent-menu-width="false"
                :options="statusOptions"
                style="width: 112px"
              />
              <n-select
                v-model:value="filterPriority"
                size="small"
                clearable
                placeholder="优先级"
                :consistent-menu-width="false"
                :options="priorityOptions"
                style="width: 100px"
              />
              <n-button size="small" quaternary @click="selectAllVisible">全选当前</n-button>
            </n-flex>

            <n-card
              size="small"
              class="kb-picker-list-card"
              content-style="padding: 4px; flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column;"
              data-testid="picker-items-list"
            >
              <n-scrollbar class="kb-picker-scroll">
                <n-skeleton v-if="loading" text :repeat="5" style="padding: 8px" />
                <n-empty v-else-if="filteredPool.length === 0" description="当前筛选条件下无可选需求" style="padding: 36px 0" />
                <n-list v-else hoverable clickable :show-divider="true" size="small">
                  <n-list-item
                    v-for="item in filteredPool"
                    :key="item.id"
                    :class="{
                      'kb-picker-row-selected': selectedKeys.includes(item.key),
                      'kb-picker-row-existing': existingSet.has(item.key),
                    }"
                    :data-testid="`picker-item-${item.key}`"
                    @click="toggleKey(item.key)"
                  >
                    <n-flex align="center" :size="8" :wrap="false" style="width: 100%">
                      <n-checkbox
                        :checked="existingSet.has(item.key) || selectedKeys.includes(item.key)"
                        :disabled="existingSet.has(item.key)"
                        @click.stop
                        @update:checked="toggleKey(item.key)"
                      />
                      <span class="item-key">{{ item.key }}</span>
                      <n-ellipsis :line-clamp="1" tooltip style="flex: 1; min-width: 0; font-size: 13px">
                        {{ item.title }}
                      </n-ellipsis>
                      <n-tag v-if="item.moduleId && moduleNameById.get(item.moduleId)" size="tiny" :bordered="false">
                        {{ moduleNameById.get(item.moduleId) }}
                      </n-tag>
                      <n-tag size="tiny" :bordered="false">
                        {{ statusNameById.get(item.statusId) ?? item.statusId }}
                      </n-tag>
                      <n-tag v-if="existingSet.has(item.key)" size="tiny" type="success" :bordered="false">
                        已收录
                      </n-tag>
                    </n-flex>
                  </n-list-item>
                </n-list>
              </n-scrollbar>
            </n-card>

            <n-flex align="center" justify="space-between" style="padding-top: 6px">
              <n-text depth="3">已选 {{ selectedKeys.length }} 项</n-text>
              <n-space :size="8">
                <n-button size="small" @click="emit('update:show', false)">取消</n-button>
                <n-button
                  size="small"
                  type="primary"
                  data-testid="picker-confirm-btn"
                  :loading="submitting"
                  :disabled="selectedKeys.length === 0"
                  @click="submitPicked"
                >
                  确认纳入（{{ selectedKeys.length }}）
                </n-button>
              </n-space>
            </n-flex>
          </div>
        </div>
      </n-tab-pane>

      <n-tab-pane name="create" tab="新建需求并纳入">
        <n-form label-placement="top" @submit.prevent="submitCreateAndAdd">
          <n-form-item label="需求标题" required>
            <n-input
              v-model:value="newTitle"
              placeholder="输入新需求标题，创建后将自动挂入本路线图"
              data-testid="picker-create-title"
            />
          </n-form-item>
          <n-grid :cols="3" :x-gap="10">
            <n-grid-item>
              <n-form-item label="类型">
                <n-select
                  v-model:value="newKind"
                  :consistent-menu-width="false"
                  :options="kindOptions"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="优先级">
                <n-select
                  v-model:value="newPriority"
                  :consistent-menu-width="false"
                  :options="priorityOptions"
                />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="所属模块">
                <n-tree-select
                  v-model:value="newModuleId"
                  clearable
                  :consistent-menu-width="false"
                  placeholder="未归类"
                  :options="moduleTreeSelectOptions"
                />
              </n-form-item>
            </n-grid-item>
          </n-grid>
          <n-grid :cols="2" :x-gap="10">
            <n-grid-item>
              <n-form-item label="开始日期">
                <n-date-picker v-model:value="newStartTs" type="date" clearable style="width: 100%" />
              </n-form-item>
            </n-grid-item>
            <n-grid-item>
              <n-form-item label="截止日期">
                <n-date-picker v-model:value="newDueTs" type="date" clearable style="width: 100%" />
              </n-form-item>
            </n-grid-item>
          </n-grid>
          <n-form-item label="说明（可选）">
            <n-input
              v-model:value="newBody"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 4 }"
              placeholder="可留空"
            />
          </n-form-item>
          <n-space justify="end" :size="8">
            <n-button size="small" @click="emit('update:show', false)">取消</n-button>
            <n-button
              size="small"
              type="primary"
              data-testid="picker-create-submit"
              :loading="submitting"
              :disabled="!newTitle.trim()"
              @click="submitCreateAndAdd"
            >
              创建并纳入路线图
            </n-button>
          </n-space>
        </n-form>
      </n-tab-pane>
    </n-tabs>
  </n-modal>
</template>
