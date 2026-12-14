<script setup lang="ts">
import { ref, watch } from "vue";
import { renderOptionWithTooltip } from "../utils/selectHelpers";

const props = defineProps<{
  kind: "select" | "date" | "text" | "number";
  value: string | number | null;
  options?: Array<{ label: string; value: string | number }> | undefined;
  clearable?: boolean | undefined;
  loading?: boolean | undefined;
  placeholder?: string | undefined;
  testId?: string | undefined;
}>();

const emit = defineEmits<{
  (event: "commit", value: string | number | null): void;
}>();

function dateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateTimestamp(raw: string | number | null): number | null {
  if (typeof raw !== "string" || !raw) return null;
  const parsed = new Date(`${raw}T00:00:00`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

const localText = ref(typeof props.value === "string" ? props.value : "");
watch(
  () => props.value,
  (next) => {
    localText.value = typeof next === "string" ? next : "";
  },
);

function onTextBlur(): void {
  const trimmed = localText.value.trim();
  const prev = typeof props.value === "string" ? props.value.trim() : "";
  if (trimmed !== prev) {
    emit("commit", trimmed || null);
  }
}

function onTextKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter") (event.target as HTMLInputElement | null)?.blur();
}
</script>

<template>
  <div class="inline-cell-wrap" @click.stop>
    <n-select
      v-if="kind === 'select'"
      size="tiny"
      :consistent-menu-width="false"
      :render-option="renderOptionWithTooltip"
      :clearable="clearable"
      :loading="loading"
      :placeholder="placeholder ?? '—'"
      :value="value"
      :options="options ?? []"
      :data-testid="testId"
      @update:value="emit('commit', $event ?? null)"
    />
    <n-date-picker
      v-else-if="kind === 'date'"
      size="tiny"
      type="date"
      clearable
      style="width: 100%"
      :placeholder="placeholder ?? '—'"
      :value="dateTimestamp(value)"
      :data-testid="testId"
      @update:value="emit('commit', $event ? dateOnly($event) : null)"
    />
    <n-input-number
      v-else-if="kind === 'number'"
      size="tiny"
      :show-button="false"
      clearable
      style="width: 100%"
      :placeholder="placeholder ?? '—'"
      :value="typeof value === 'number' ? value : null"
      :data-testid="testId"
      @update:value="emit('commit', $event ?? null)"
    />
    <n-input
      v-else
      v-model:value="localText"
      size="tiny"
      :placeholder="placeholder ?? '—'"
      :data-testid="testId"
      @blur="onTextBlur"
      @keydown="onTextKeydown"
    />
  </div>
</template>
