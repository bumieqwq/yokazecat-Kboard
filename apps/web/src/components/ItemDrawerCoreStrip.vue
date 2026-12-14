<script setup lang="ts">
import type { Priority } from "../api/types";

defineProps<{
  statusId: string;
  priority: Priority;
  startDate: string | null;
  dueDate: string | null;
  statusOptions: Array<{ label: string; value: string }>;
  priorityOptions: Array<{ label: string; value: number }>;
  combinedProgress: { done: number; total: number; percent: number };
}>();

const emit = defineEmits<{
  (e: "change-status", statusId: string): void;
  (e: "change-priority", priority: Priority): void;
  (e: "change-start-date", value: string | null): void;
  (e: "change-due-date", value: string | null): void;
}>();

function dateOnly(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
</script>

<template>
  <n-card size="small" embedded data-testid="drawer-core-strip" :content-style="{ padding: '10px 12px' }">
    <div class="kb-drawer-core-strip">
      <div class="kb-drawer-core-cell">
        <n-text depth="3" class="kb-drawer-core-label">状态</n-text>
        <n-select
          size="small"
          :consistent-menu-width="false"
          :value="statusId"
          :options="statusOptions"
          data-testid="drawer-status-select"
          @update:value="emit('change-status', $event)"
        />
      </div>
      <div class="kb-drawer-core-cell">
        <n-text depth="3" class="kb-drawer-core-label">优先级</n-text>
        <n-select
          size="small"
          :consistent-menu-width="false"
          :value="priority"
          :options="priorityOptions"
          data-testid="drawer-priority-select"
          @update:value="emit('change-priority', $event)"
        />
      </div>
      <div class="kb-drawer-core-cell">
        <n-text depth="3" class="kb-drawer-core-label">开始日期</n-text>
        <n-date-picker
          size="small"
          style="width: 100%"
          data-testid="drawer-start-date"
          :value="startDate ? new Date(`${startDate}T00:00:00`).getTime() : null"
          type="date"
          clearable
          placeholder="开始日期"
          @update:value="emit('change-start-date', $event ? dateOnly($event) : null)"
        />
      </div>
      <div class="kb-drawer-core-cell">
        <n-text depth="3" class="kb-drawer-core-label">截止日期</n-text>
        <n-date-picker
          size="small"
          style="width: 100%"
          data-testid="drawer-due-date"
          :value="dueDate ? new Date(`${dueDate}T00:00:00`).getTime() : null"
          type="date"
          clearable
          placeholder="截止日期"
          @update:value="emit('change-due-date', $event ? dateOnly($event) : null)"
        />
      </div>
      <div class="kb-drawer-core-cell">
        <n-text depth="3" class="kb-drawer-core-label">完成度（{{ combinedProgress.done }}/{{ combinedProgress.total }}）</n-text>
        <n-progress
          type="line"
          :percentage="combinedProgress.percent"
          :height="8"
          class="kb-progress-nowrap"
          style="margin-top: 6px"
        />
      </div>
    </div>
  </n-card>
</template>
