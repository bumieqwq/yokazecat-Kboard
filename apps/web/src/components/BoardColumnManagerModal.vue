<script setup lang="ts">
import { ref, watch } from "vue";
import { useDialog, useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { BoardColumn, StatusCategory } from "../api/types";

const props = defineProps<{
  show: boolean;
  projectId: string;
  columns: BoardColumn[];
}>();
const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "changed"): void;
}>();

const message = useMessage();
const dialog = useDialog();

const categoryOptions: Array<{ label: string; value: StatusCategory }> = [
  { label: "待排期", value: "backlog" },
  { label: "待开始", value: "unstarted" },
  { label: "进行中", value: "started" },
  { label: "已完成", value: "completed" },
  { label: "已取消", value: "canceled" },
];
const categoryLabels: Record<StatusCategory, string> = {
  backlog: "待排期",
  unstarted: "待开始",
  started: "进行中",
  completed: "已完成",
  canceled: "已取消",
};

const editingId = ref<string | null>(null);
const editName = ref("");
const editCategory = ref<StatusCategory>("started");
const editColor = ref("#39C5BB");
const editWip = ref<number | null>(null);

const newName = ref("");
const newCategory = ref<StatusCategory>("started");
const newColor = ref("#39C5BB");
const newWip = ref<number | null>(null);
const busy = ref(false);

watch(
  () => props.show,
  (open) => {
    if (!open) {
      editingId.value = null;
      newName.value = "";
      newCategory.value = "started";
      newColor.value = "#39C5BB";
      newWip.value = null;
    }
  },
);

function startEdit(column: BoardColumn): void {
  editingId.value = column.id;
  editName.value = column.name;
  editCategory.value = column.category;
  editColor.value = column.color || "#39C5BB";
  editWip.value = column.wipLimit;
}

async function saveEdit(column: BoardColumn): Promise<void> {
  if (!editName.value.trim() || busy.value) return;
  busy.value = true;
  try {
    await kbApi.board.patchColumn(props.projectId, column.id, {
      name: editName.value.trim(),
      category: editCategory.value,
      color: editColor.value,
      wipLimit: editWip.value,
    });
    editingId.value = null;
    message.success("状态列已更新");
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "更新状态列失败");
  } finally {
    busy.value = false;
  }
}

async function moveColumn(index: number, delta: number): Promise<void> {
  const target = index + delta;
  if (target < 0 || target >= props.columns.length || busy.value) return;
  const ids = props.columns.map((col) => col.id);
  const current = ids[index];
  const swapped = ids[target];
  if (!current || !swapped) return;
  ids[index] = swapped;
  ids[target] = current;
  busy.value = true;
  try {
    await kbApi.board.reorderColumns(props.projectId, ids);
    message.success("列顺序已更新");
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "调整列顺序失败");
  } finally {
    busy.value = false;
  }
}

function removeColumn(column: BoardColumn): void {
  dialog.warning({
    title: "删除状态列",
    content: `确定删除状态列「${column.name}」吗？若该列存在条目将无法删除。`,
    positiveText: "删除列",
    negativeText: "取消",
    onPositiveClick: async () => {
      busy.value = true;
      try {
        await kbApi.board.deleteColumn(props.projectId, column.id);
        message.success(`状态列「${column.name}」已删除`);
        emit("changed");
      } catch (cause: unknown) {
        message.error(cause instanceof Error ? cause.message : "删除状态列失败");
      } finally {
        busy.value = false;
      }
    },
  });
}

async function createColumn(): Promise<void> {
  if (!newName.value.trim() || busy.value) return;
  busy.value = true;
  try {
    await kbApi.board.createColumn(props.projectId, {
      name: newName.value.trim(),
      category: newCategory.value,
      color: newColor.value,
      wipLimit: newWip.value,
    });
    newName.value = "";
    newWip.value = null;
    message.success("状态列已创建");
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "创建状态列失败");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="管理看板状态列"
    style="width: min(680px, 94vw)"
    data-testid="column-manager-modal"
    @update:show="emit('update:show', $event)"
  >
    <n-space vertical :size="16">
      <n-list bordered>
        <n-list-item
          v-for="(col, index) in columns"
          :key="col.id"
          :data-testid="`column-manage-row-${col.id}`"
        >
          <n-flex v-if="editingId === col.id" align="center" :size="8" wrap>
            <n-input
              v-model:value="editName"
              size="small"
              placeholder="列名称"
              style="width: 140px"
              data-testid="column-edit-name"
            />
            <n-select
              v-model:value="editCategory"
              :consistent-menu-width="false"
              size="small"
              :options="categoryOptions"
              style="width: 112px"
            />
            <n-color-picker
              v-model:value="editColor"
              size="small"
              :show-alpha="false"
              :modes="['hex']"
              style="width: 84px"
            />
            <n-input-number
              v-model:value="editWip"
              size="small"
              clearable
              :show-button="false"
              :min="1"
              :max="999"
              placeholder="WIP 不限"
              style="width: 108px"
              data-testid="column-edit-wip"
            />
            <n-button size="small" type="primary" :loading="busy" data-testid="column-edit-save" @click="saveEdit(col)">保存</n-button>
            <n-button size="small" quaternary @click="editingId = null">取消</n-button>
          </n-flex>

          <n-flex v-else align="center" justify="space-between" :size="10" wrap>
            <n-flex align="center" :size="8">
              <span class="column-status-dot" :style="{ backgroundColor: col.color || '#39C5BB' }" />
              <n-text strong>{{ col.name }}</n-text>
              <n-tag size="small" :bordered="false">{{ categoryLabels[col.category] }}</n-tag>
              <n-tag size="small" round :bordered="false">
                {{ col.wipLimit !== null ? `${col.count} / WIP ${col.wipLimit}` : `${col.count} 条` }}
              </n-tag>
            </n-flex>
            <n-flex align="center" :size="6">
              <n-button size="tiny" secondary :disabled="index === 0 || busy" @click="moveColumn(index, -1)">上移</n-button>
              <n-button size="tiny" secondary :disabled="index === columns.length - 1 || busy" @click="moveColumn(index, 1)">下移</n-button>
              <n-button size="tiny" secondary :disabled="busy" :data-testid="`column-edit-btn-${col.id}`" @click="startEdit(col)">编辑</n-button>
              <n-button size="tiny" type="error" quaternary :disabled="busy" :data-testid="`column-delete-btn-${col.id}`" @click="removeColumn(col)">删除</n-button>
            </n-flex>
          </n-flex>
        </n-list-item>
      </n-list>

      <n-card size="small" title="新增状态列">
        <n-flex align="center" :size="8" wrap>
          <n-input
            v-model:value="newName"
            size="small"
            placeholder="例如：待验收"
            style="width: 160px"
            data-testid="column-new-name"
            @keydown.enter.prevent="createColumn"
          />
          <n-select
            v-model:value="newCategory"
            :consistent-menu-width="false"
            size="small"
            :options="categoryOptions"
            style="width: 112px"
          />
          <n-color-picker
            v-model:value="newColor"
            size="small"
            :show-alpha="false"
            :modes="['hex']"
            style="width: 84px"
          />
          <n-input-number
            v-model:value="newWip"
            size="small"
            clearable
            :show-button="false"
            :min="1"
            :max="999"
            placeholder="WIP 上限"
            style="width: 108px"
            data-testid="column-new-wip"
          />
          <n-button
            size="small"
            type="primary"
            :loading="busy"
            :disabled="!newName.trim()"
            data-testid="column-new-submit"
            @click="createColumn"
          >
            添加状态列
          </n-button>
        </n-flex>
      </n-card>
    </n-space>
  </n-modal>
</template>
