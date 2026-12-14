<script setup lang="ts">
import { computed, h, ref } from "vue";
import { NButton, NDropdown, NText, NTooltip, useDialog, useMessage, type DropdownOption, type TreeOption } from "naive-ui";
import { kbApi } from "../api";
import type { ProjectModule } from "../api/types";
import { buildModuleTreeOptions, type ModuleTreeNode } from "../utils/moduleTree";
import KbIcon from "./KbIcon.vue";

const props = defineProps<{
  projectId: string;
  modules: readonly ProjectModule[];
  totalCount: number;
  unassignedCount: number;
  selectedModuleId: string | null;
  collapsed?: boolean;
}>();

const emit = defineEmits<{
  (event: "select", moduleId: string | null): void;
  (event: "changed"): void;
  (event: "update:collapsed", value: boolean): void;
}>();

const message = useMessage();
const dialog = useDialog();

const modalOpen = ref(false);
const editingModule = ref<ProjectModule | null>(null);
const formName = ref("");
const formParentId = ref<string | null>(null);
const formDesc = ref("");
const saving = ref(false);

const treeData = computed<TreeOption[]>(() => buildModuleTreeOptions(props.modules));

const parentTreeOptions = computed(() =>
  buildModuleTreeOptions(props.modules, editingModule.value?.id ?? null),
);

const selectedKeys = computed<string[]>(() =>
  props.selectedModuleId && props.selectedModuleId !== "__unassigned__"
    ? [props.selectedModuleId]
    : [],
);

function openCreate(parentId: string | null = null): void {
  editingModule.value = null;
  formName.value = "";
  formParentId.value = parentId;
  formDesc.value = "";
  modalOpen.value = true;
}

function openEdit(mod: ProjectModule): void {
  editingModule.value = mod;
  formName.value = mod.name;
  formParentId.value = mod.parentId;
  formDesc.value = mod.description;
  modalOpen.value = true;
}

async function saveModule(): Promise<void> {
  const name = formName.value.trim();
  if (!name || saving.value) return;
  saving.value = true;
  try {
    if (editingModule.value) {
      await kbApi.projectModules.patch(props.projectId, editingModule.value.id, {
        name,
        parentId: formParentId.value,
        description: formDesc.value,
      });
      message.success(`模块“${name}”已更新`);
    } else {
      await kbApi.projectModules.create(props.projectId, {
        name,
        parentId: formParentId.value,
        description: formDesc.value,
      });
      message.success(`模块“${name}”已创建`);
    }
    modalOpen.value = false;
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "保存模块失败");
  } finally {
    saving.value = false;
  }
}

function confirmDelete(mod: ProjectModule): void {
  dialog.warning({
    title: "删除功能模块",
    content: `确定删除模块“${mod.name}”吗？其子模块将自动上移至上级目录，关联条目会保留并退回「未归类」。`,
    positiveText: "删除模块",
    negativeText: "取消",
    onPositiveClick: async () => {
      try {
        await kbApi.projectModules.delete(props.projectId, mod.id);
        if (props.selectedModuleId === mod.id) {
          emit("select", null);
        }
        message.success(`模块“${mod.name}”已删除`);
        emit("changed");
      } catch (cause: unknown) {
        message.error(cause instanceof Error ? cause.message : "删除模块失败");
      }
    },
  });
}

function nodeActions(mod: ProjectModule): DropdownOption[] {
  return [
    { label: "新建子模块", key: "add-child" },
    { label: "重命名 / 移动", key: "edit" },
    { label: "删除模块", key: "delete" },
  ];
}

function onNodeAction(action: string, mod: ProjectModule): void {
  if (action === "add-child") openCreate(mod.id);
  else if (action === "edit") openEdit(mod);
  else if (action === "delete") confirmDelete(mod);
}

function renderPrefix(): ReturnType<typeof h> {
  return h(KbIcon, { name: "iconoven:folder-open", size: 14 });
}

function renderSuffix({ option }: { option: TreeOption }): ReturnType<typeof h> {
  const node = option as unknown as ModuleTreeNode;
  const mod = node.module;
  const countTip =
    mod.totalItemCount > mod.directItemCount
      ? `含子模块共 ${mod.totalItemCount} 条（直属 ${mod.directItemCount} 条）`
      : `直属 ${mod.directItemCount} 条`;
  return h("div", { class: "kb-module-node-suffix" }, [
    h(
      NTooltip,
      { placement: "top" },
      {
        trigger: () =>
          h(NText, { depth: 3, class: "num-cell kb-module-count" }, { default: () => String(mod.totalItemCount) }),
        default: () => countTip,
      },
    ),
    h(
      NDropdown,
      {
        trigger: "click",
        options: nodeActions(mod),
        onSelect: (key: string) => onNodeAction(key, mod),
      },
      {
        default: () =>
          h(
            NTooltip,
            null,
            {
              trigger: () =>
                h(
                  NButton,
                  {
                    quaternary: true,
                    circle: true,
                    size: "tiny",
                    class: "kb-module-more-btn",
                    "aria-label": `操作模块 ${mod.name}`,
                    "data-testid": `module-more-${mod.name}`,
                    onClick: (event: MouseEvent) => event.stopPropagation(),
                  } as Record<string, unknown>,
                  { icon: () => h(KbIcon, { name: "iconoven:more-horizontal", size: 16 }) },
                ),
              default: () => "模块操作",
            },
          ),
      },
    ),
  ]);
}

function onTreeSelect(keys: Array<string | number>): void {
  const next = keys[0];
  emit("select", typeof next === "string" ? next : null);
}
</script>

<template>
  <aside
    v-if="!collapsed"
    class="kb-module-sidebar"
    data-testid="module-tree-sidebar"
  >
    <n-card
      size="small"
      class="kb-module-card"
      :content-style="{ padding: '10px', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' }"
    >
      <template #header>
        <n-flex align="center" justify="space-between" :size="6">
          <n-text strong style="font-size: 13px">功能模块</n-text>
          <n-flex align="center" :size="4">
            <n-tooltip>
              <template #trigger>
                <n-button
                  size="tiny"
                  quaternary
                  aria-label="新建功能模块"
                  data-testid="module-create-button"
                  @click="openCreate(null)"
                >
                  <template #icon><KbIcon name="iconoven:plus" :size="14" /></template>
                </n-button>
              </template>
              新建顶层功能模块
            </n-tooltip>
            <n-tooltip>
              <template #trigger>
                <n-button
                  size="tiny"
                  quaternary
                  aria-label="收起模块目录"
                  data-testid="module-collapse-button"
                  @click="emit('update:collapsed', true)"
                >
                  <template #icon><KbIcon name="iconoven:chevron-left" :size="14" /></template>
                </n-button>
              </template>
              收起模块目录
            </n-tooltip>
          </n-flex>
        </n-flex>
      </template>

      <n-list hoverable clickable :show-divider="false" size="small" class="kb-module-fixed-list">
        <n-list-item
          :class="{ 'kb-module-fixed-active': selectedModuleId === null }"
          data-testid="module-item-all"
          @click="emit('select', null)"
        >
          <n-flex align="center" justify="space-between" :size="8" :wrap="false">
            <n-flex align="center" :size="6" :wrap="false">
              <KbIcon name="iconoven:list" :size="16" />
              <span>全部条目</span>
            </n-flex>
            <n-tag size="tiny" round :bordered="false" class="num-cell kb-module-count">{{ totalCount }}</n-tag>
          </n-flex>
        </n-list-item>

        <n-list-item
          :class="{ 'kb-module-fixed-active': selectedModuleId === '__unassigned__' }"
          data-testid="module-item-unassigned"
          @click="emit('select', '__unassigned__')"
        >
          <n-flex align="center" justify="space-between" :size="8" :wrap="false">
            <n-flex align="center" :size="6" :wrap="false">
              <KbIcon name="iconoven:inbox" :size="16" />
              <span>未归类</span>
            </n-flex>
            <n-tag size="tiny" round :bordered="false" class="num-cell kb-module-count">{{ unassignedCount }}</n-tag>
          </n-flex>
        </n-list-item>
      </n-list>

      <n-divider style="margin: 8px 0" />

      <n-scrollbar v-if="modules.length > 0" class="kb-module-tree-wrap">
        <n-tree
          block-line
          expand-on-click
          default-expand-all
          :data="treeData"
          :selected-keys="selectedKeys"
          :render-prefix="renderPrefix"
          :render-suffix="renderSuffix"
          @update:selected-keys="onTreeSelect"
        />
      </n-scrollbar>
      <n-space v-else vertical align="center" :size="8" style="padding: 12px 4px">
        <n-text depth="3" style="font-size: 12px; text-align: center">
          尚未创建功能模块，可按业务域分层组织需求
        </n-text>
        <n-button size="tiny" secondary @click="openCreate(null)">新建首个模块</n-button>
      </n-space>
    </n-card>

    <n-modal
      :show="modalOpen"
      preset="card"
      :title="editingModule ? '编辑功能模块' : '新建功能模块'"
      class="create-dialog"
      data-testid="module-editor-modal"
      @update:show="modalOpen = $event"
    >
      <n-form @submit.prevent="saveModule">
        <n-form-item label="模块名称" required>
          <n-input
            v-model:value="formName"
            data-testid="module-name-input"
            placeholder="例如：商城首页 / 支付中心"
            maxlength="80"
          />
        </n-form-item>
        <n-form-item label="上级模块">
          <n-tree-select
            v-model:value="formParentId"
            :options="parentTreeOptions"
            clearable
            :consistent-menu-width="false"
            default-expand-all
            placeholder="不选则作为顶层模块"
            data-testid="module-parent-select"
          />
        </n-form-item>
        <n-form-item label="模块说明">
          <n-input
            v-model:value="formDesc"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 4 }"
            placeholder="可选：简述该功能模块负责的范围"
          />
        </n-form-item>
        <n-space justify="end" :size="10">
          <n-button :disabled="saving" @click="modalOpen = false">取消</n-button>
          <n-button
            type="primary"
            :loading="saving"
            :disabled="!formName.trim()"
            data-testid="module-submit-button"
            @click="saveModule"
          >
            {{ editingModule ? "保存修改" : "创建模块" }}
          </n-button>
        </n-space>
      </n-form>
    </n-modal>
  </aside>
</template>
