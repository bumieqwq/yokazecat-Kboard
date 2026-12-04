<script setup lang="ts">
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

function onTextBlur(event: FocusEvent): void {
  const target = event.target as HTMLInputElement | null;
  if (!target) return;
  const trimmed = target.value.trim();
  emit("commit", trimmed || null);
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
      size="tiny"
      :placeholder="placeholder ?? '—'"
      :default-value="typeof value === 'string' ? value : ''"
      :data-testid="testId"
      @blur="onTextBlur"
      @keydown="onTextKeydown"
    />
  </div>
</template>
