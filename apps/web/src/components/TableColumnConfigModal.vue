<script setup lang="ts">
export interface TableColumnPreference {
  key: string;
  label: string;
  visible: boolean;
}

const props = defineProps<{
  show: boolean;
  columns: TableColumnPreference[];
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "update:columns", value: TableColumnPreference[]): void;
  (event: "reset"): void;
}>();

function toggle(key: string, visible: boolean): void {
  emit(
    "update:columns",
    props.columns.map((col) => (col.key === key ? { ...col, visible } : col)),
  );
}

function move(index: number, delta: -1 | 1): void {
  const target = index + delta;
  if (target < 0 || target >= props.columns.length) return;
  const next = [...props.columns];
  const current = next[index];
  const swap = next[target];
  if (!current || !swap) return;
  next[index] = swap;
  next[target] = current;
  emit("update:columns", next);
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="自定义表格列与顺序"
    class="settings-modal"
    data-testid="table-col-config-modal"
    @update:show="emit('update:show', $event)"
  >
    <n-space vertical :size="10">
      <n-text depth="3" style="font-size: 12px">
        配置将按项目保存在本地；KEY、标题与操作列默认固定显示。
      </n-text>
      <n-scrollbar style="max-height: 62vh" content-style="padding-right: 4px">
        <n-list :show-divider="true" size="small">
          <n-list-item
            v-for="(col, index) in columns"
            :key="col.key"
            :data-testid="`col-config-row-${col.key}`"
          >
            <n-flex align="center" justify="space-between" :size="8">
              <n-checkbox
                :checked="col.visible"
                :data-testid="`col-toggle-${col.key}`"
                @update:checked="toggle(col.key, $event)"
              >
                {{ col.label }}
              </n-checkbox>
              <n-flex :size="4">
                <n-button
                  size="tiny"
                  quaternary
                  :disabled="index === 0"
                  :data-testid="`col-up-${col.key}`"
                  @click="move(index, -1)"
                >
                  上移
                </n-button>
                <n-button
                  size="tiny"
                  quaternary
                  :disabled="index === columns.length - 1"
                  :data-testid="`col-down-${col.key}`"
                  @click="move(index, 1)"
                >
                  下移
                </n-button>
              </n-flex>
            </n-flex>
          </n-list-item>
        </n-list>
      </n-scrollbar>
      <n-flex justify="space-between" align="center" style="margin-top: 4px">
        <n-button size="small" quaternary data-testid="col-config-reset" @click="emit('reset')">
          恢复默认
        </n-button>
        <n-button size="small" type="primary" @click="emit('update:show', false)">完成</n-button>
      </n-flex>
    </n-space>
  </n-modal>
</template>
