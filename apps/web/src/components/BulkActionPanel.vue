<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { useMessage, type DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type { BulkActionType, CustomField } from "../api/types";
import EmptyState from "./EmptyState.vue";

const props = defineProps<{
  projectId: string;
  selectedKeys: string[];
  statuses: Array<{ label: string; value: string }>;
  sprints: Array<{ label: string; value: string }>;
  releases: Array<{ label: string; value: string }>;
  modules?: Array<{ label: string; value: string }>;
  fields: CustomField[];
  floating?: boolean | undefined;
}>();

const emit = defineEmits<{
  (event: "clear"): void;
  (event: "applied"): void;
}>();

const message = useMessage();

const bulkAction = ref<BulkActionType>("set_priority");
const bulkNumberValue = ref<number | null>(3);
const bulkTextValue = ref<string | null>("");
const bulkStatusId = ref<string | null>(null);
const bulkSprintId = ref<string | null>(null);
const bulkReleaseId = ref<string | null>(null);
const bulkModuleId = ref<string | null>(null);
const bulkField = ref("");
const bulkPreview = ref<{
  planned: Array<{ key: string; before: unknown; after: unknown }>;
  failures: Array<{ key: string; code: string }>;
} | null>(null);
const bulkPreviewOpen = ref(false);
const bulkLoading = ref(false);

const bulkActionDropdownOpen = ref(false);
const bulkValueDropdownOpen = ref(false);
const bulkFieldDropdownOpen = ref(false);
const bulkCustomValueDropdownOpen = ref(false);

const actionOptions: Array<{ label: string; value: BulkActionType }> = [
  { label: "改优先级", value: "set_priority" },
  { label: "改状态", value: "move_status" },
  { label: "移迭代", value: "set_sprint" },
  { label: "移版本", value: "set_release" },
  { label: "改模块", value: "set_module" },
  { label: "改严重度", value: "set_severity" },
  { label: "改字段", value: "set_field" },
  { label: "加标签", value: "add_label" },
  { label: "批量归档", value: "archive" },
];

const priorityOptions = [
  { label: "紧急", value: 1 },
  { label: "高", value: 2 },
  { label: "中", value: 3 },
  { label: "低", value: 4 },
  { label: "无", value: 0 },
];

const canPreviewBulk = computed(() => {
  if (!props.selectedKeys.length) return false;
  if (bulkAction.value === "move_status" && !bulkStatusId.value) return false;
  if (bulkAction.value === "set_field" && !bulkField.value) return false;
  if (bulkAction.value === "add_label" && !(bulkTextValue.value ?? "").trim()) return false;
  return true;
});

function priorityLabel(priority: number): string {
  return ({ 0: "无", 1: "紧急", 2: "高", 3: "中", 4: "低" } as Record<number, string>)[priority] ?? "无";
}

function bulkPayload(): Record<string, unknown> {
  if (bulkAction.value === "set_priority") return { priority: Number(bulkNumberValue.value) };
  if (bulkAction.value === "set_severity") return { severity: Number(bulkNumberValue.value) };
  if (bulkAction.value === "move_status") return { statusId: bulkStatusId.value };
  if (bulkAction.value === "set_sprint") return { sprintId: bulkSprintId.value ?? null };
  if (bulkAction.value === "set_release") return { releaseId: bulkReleaseId.value ?? null };
  if (bulkAction.value === "set_module") return { moduleId: bulkModuleId.value ?? null };
  if (bulkAction.value === "archive") return {};
  if (bulkAction.value === "set_field") {
    return {
      field: bulkField.value,
      value:
        props.fields.find((field) => field.key === bulkField.value)?.type === "number"
          ? bulkNumberValue.value
          : bulkTextValue.value,
    };
  }
  return { label: String(bulkTextValue.value ?? "").trim() };
}

function previewRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function previewValue(field: string, value: unknown, exists: boolean): string {
  if (!exists || value === null || value === undefined || value === "") return "—";
  if (field === "priority" && typeof value === "number") return priorityLabel(value);
  if (field === "severity" && typeof value === "number") return `S${value}`;
  if (field === "statusId" && typeof value === "string") {
    return props.statuses.find((s) => s.value === value)?.label ?? value;
  }
  if (field === "sprintId" && typeof value === "string") {
    return props.sprints.find((s) => s.value === value)?.label ?? value;
  }
  if (field === "releaseId" && typeof value === "string") {
    return props.releases.find((r) => r.value === value)?.label ?? value;
  }
  if (field === "moduleId" && typeof value === "string") {
    return props.modules?.find((m) => m.value === value)?.label ?? value;
  }
  if (field === "archived" && typeof value === "boolean") {
    return value ? "已归档（回收站）" : "未归档";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((entry) => String(entry)).join("、");
  return JSON.stringify(value) ?? String(value);
}

const fieldNameMap: Record<string, string> = {
  priority: "优先级",
  severity: "严重度",
  statusId: "状态",
  sprintId: "迭代",
  releaseId: "版本",
  moduleId: "模块",
  archived: "归档状态",
  label: "标签",
};

const bulkPreviewRows = computed(() =>
  (bulkPreview.value?.planned ?? []).flatMap((entry) => {
    const before = previewRecord(entry.before);
    const after = previewRecord(entry.after);
    return Object.keys(after).map((field) => ({
      key: entry.key,
      field:
        fieldNameMap[field] ??
        props.fields.find((custom) => custom.key === field)?.name ??
        field,
      before: previewValue(field, before[field], Object.prototype.hasOwnProperty.call(before, field)),
      after: previewValue(field, after[field], Object.prototype.hasOwnProperty.call(after, field)),
    }));
  }),
);

const bulkPreviewColumns: DataTableColumns<(typeof bulkPreviewRows.value)[number]> = [
  { title: "KEY", key: "key", width: 110 },
  { title: "变更字段", key: "field", width: 130 },
  { title: "原值", key: "before", width: 180 },
  { title: "新值", key: "after", width: 180 },
];

async function previewBulk(): Promise<void> {
  if (!canPreviewBulk.value) return;
  bulkActionDropdownOpen.value = false;
  bulkValueDropdownOpen.value = false;
  bulkFieldDropdownOpen.value = false;
  bulkCustomValueDropdownOpen.value = false;
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  await nextTick();
  bulkLoading.value = true;
  try {
    bulkPreview.value = await kbApi.bulk.preview(props.projectId, {
      keys: props.selectedKeys,
      action: bulkAction.value,
      payload: bulkPayload(),
    });
    bulkPreviewOpen.value = true;
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "预览批量操作失败");
  } finally {
    bulkLoading.value = false;
  }
}

async function applyBulk(): Promise<void> {
  if (!props.selectedKeys.length) return;
  bulkLoading.value = true;
  try {
    const result = await kbApi.bulk.execute(props.projectId, {
      keys: props.selectedKeys,
      action: bulkAction.value,
      payload: bulkPayload(),
    });
    message.success(
      `已更新 ${result.changed.length} 个条目${result.failures.length ? `，${result.failures.length} 个失败` : ""}`,
    );
    bulkPreviewOpen.value = false;
    bulkPreview.value = null;
    emit("clear");
    emit("applied");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "批量操作失败");
  } finally {
    bulkLoading.value = false;
  }
}

function closePreview(): void {
  bulkPreviewOpen.value = false;
}

defineExpose({ closePreview });
</script>

<template>
  <div v-if="selectedKeys.length" :class="floating ? 'board-bulk-bar' : 'bulk-sticky-bar'">
    <n-card data-testid="bulk-bar" size="small">
      <n-flex align="center" justify="space-between" :size="10" wrap>
        <n-flex align="center" :size="8" wrap>
          <n-tag size="small" type="info" :bordered="false">已选 {{ selectedKeys.length }} 项</n-tag>
          <n-select
            v-model:value="bulkAction"
            v-model:show="bulkActionDropdownOpen"
            :consistent-menu-width="false"
            size="small"
            style="width: 124px"
            data-testid="bulk-action-select"
            :options="actionOptions"
          />

          <n-select
            v-if="bulkAction === 'set_priority'"
            v-model:value="bulkNumberValue"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            size="small"
            style="width: 110px"
            :options="priorityOptions"
          />
          <n-select
            v-else-if="bulkAction === 'move_status'"
            v-model:value="bulkStatusId"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            size="small"
            placeholder="目标状态"
            style="width: 132px"
            data-testid="bulk-status-select"
            :options="statuses"
          />
          <n-select
            v-else-if="bulkAction === 'set_sprint'"
            v-model:value="bulkSprintId"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            clearable
            size="small"
            placeholder="移出迭代"
            style="width: 144px"
            data-testid="bulk-sprint-select"
            :options="sprints"
          />
          <n-select
            v-else-if="bulkAction === 'set_release'"
            v-model:value="bulkReleaseId"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            clearable
            size="small"
            placeholder="移出版本"
            style="width: 144px"
            data-testid="bulk-release-select"
            :options="releases"
          />
          <n-select
            v-else-if="bulkAction === 'set_module'"
            v-model:value="bulkModuleId"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            clearable
            size="small"
            placeholder="移至未归类"
            style="width: 156px"
            data-testid="bulk-module-select"
            :options="modules ?? []"
          />
          <n-select
            v-else-if="bulkAction === 'set_severity'"
            v-model:value="bulkNumberValue"
            v-model:show="bulkValueDropdownOpen"
            :consistent-menu-width="false"
            size="small"
            style="width: 110px"
            :options="[1, 2, 3, 4].map((value) => ({ label: `S${value}`, value }))"
          />
          <template v-else-if="bulkAction === 'set_field'">
            <n-select
              v-model:value="bulkField"
              v-model:show="bulkFieldDropdownOpen"
              :consistent-menu-width="false"
              size="small"
              placeholder="选择字段"
              style="width: 140px"
              :options="fields.map((field) => ({ label: field.name, value: field.key }))"
            />
            <n-select
              v-if="fields.find((field) => field.key === bulkField)?.type === 'select'"
              v-model:value="bulkTextValue"
              v-model:show="bulkCustomValueDropdownOpen"
              :consistent-menu-width="false"
              size="small"
              placeholder="选择值"
              style="width: 140px"
              :options="(fields.find((field) => field.key === bulkField)?.options ?? []).map((value) => ({ label: value, value }))"
            />
            <n-input-number
              v-else-if="fields.find((field) => field.key === bulkField)?.type === 'number'"
              v-model:value="bulkNumberValue"
              size="small"
              placeholder="字段值"
              style="width: 128px"
            />
            <n-input
              v-else
              :value="bulkTextValue ?? ''"
              size="small"
              placeholder="字段值"
              style="width: 128px"
              @update:value="bulkTextValue = $event"
            />
          </template>
          <n-input
            v-else-if="bulkAction === 'add_label'"
            :value="bulkTextValue ?? ''"
            size="small"
            placeholder="标签名称"
            style="width: 136px"
            @update:value="bulkTextValue = $event"
          />
          <n-text v-else-if="bulkAction === 'archive'" depth="3" style="font-size: 12px">
            将移入回收站（可还原）
          </n-text>

          <n-button
            data-testid="bulk-preview-button"
            size="small"
            :type="bulkAction === 'archive' ? 'error' : 'primary'"
            :loading="bulkLoading"
            :disabled="!canPreviewBulk"
            @click="previewBulk"
          >
            预览
          </n-button>
        </n-flex>
        <n-button size="small" quaternary data-testid="bulk-clear-button" @click="emit('clear')">
          取消选择
        </n-button>
      </n-flex>
    </n-card>
  </div>

  <n-modal
    data-testid="bulk-preview-dialog"
    :show="bulkPreviewOpen"
    preset="card"
    title="批量变更预览"
    class="bulk-preview"
    :mask-closable="false"
    @update:show="bulkPreviewOpen = $event"
  >
    <n-space vertical :size="12">
      <n-text depth="3">以下是服务器返回的计划差异，确认后才会写入。</n-text>
      <EmptyState v-if="!bulkPreviewRows.length" description="没有需要变更的条目" size="small" />
      <n-data-table
        v-else
        data-testid="bulk-preview-table"
        :columns="bulkPreviewColumns"
        :data="bulkPreviewRows"
        :row-key="(row: (typeof bulkPreviewRows)[number], index: number) => `${row.key}-${row.field}-${index}`"
        :scroll-x="600"
      />
      <n-alert
        v-if="bulkPreview?.failures.length"
        type="warning"
        :title="`${bulkPreview.failures.length} 项无法处理`"
      >
        {{ bulkPreview.failures.map((f) => `${f.key}（${f.code}）`).join("、") }}
      </n-alert>
      <n-space justify="end" :size="12">
        <n-button @click="bulkPreviewOpen = false">取消</n-button>
        <n-button
          data-testid="bulk-apply-button"
          :type="bulkAction === 'archive' ? 'error' : 'primary'"
          :loading="bulkLoading"
          :disabled="!bulkPreview?.planned.length"
          @click="applyBulk"
        >
          确认执行
        </n-button>
      </n-space>
    </n-space>
  </n-modal>
</template>
