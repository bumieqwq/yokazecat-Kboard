<script setup lang="ts">
import { computed, h, ref, watch } from "vue";
import { NTag, useMessage, type DataTableColumns } from "naive-ui";
import { kbApi } from "../api";
import type { WorkspaceRestorePreview } from "../api/types";
import { useProjects } from "../composables/useProjects";

const CONFIRM_PHRASE = "恢复全部数据";

const props = defineProps<{
  show: boolean;
  backupName: string;
  preview: WorkspaceRestorePreview | null;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "restored"): void;
}>();

const message = useMessage();
const projectsData = useProjects();

const confirmation = ref("");
const restoring = ref(false);
const completed = ref(false);
const resultText = ref("");

watch(
  () => [props.show, props.backupName] as const,
  ([open]) => {
    if (open) {
      confirmation.value = "";
      completed.value = false;
      resultText.value = "";
    }
  },
);

const rows = computed(() => {
  const backup = props.preview?.backup;
  const current = props.preview?.current;
  if (!backup || !current) return [];
  const defs = [
    { key: "projectCount", label: "项目总数", b: backup.projectCount, c: current.projectCount },
    { key: "totalItems", label: "条目总数", b: backup.totalItems, c: current.totalItems },
    { key: "totalComments", label: "评论总数", b: backup.totalComments, c: current.totalComments },
    { key: "totalLabels", label: "标签总数", b: backup.totalLabels, c: current.totalLabels },
    { key: "totalChecklistItems", label: "清单项总数", b: backup.totalChecklistItems, c: current.totalChecklistItems },
    { key: "totalAttachments", label: "附件总数", b: backup.totalAttachments, c: current.totalAttachments },
  ];
  return defs.map((entry) => ({
    key: entry.key,
    label: entry.label,
    backup: entry.b,
    current: entry.c,
    delta: entry.b - entry.c,
  }));
});

const columns: DataTableColumns<(typeof rows.value)[number]> = [
  { title: "统计项", key: "label", width: 150 },
  { title: "备份", key: "backup", width: 92, align: "right", render: (row) => h("span", { class: "num-cell" }, String(row.backup)) },
  { title: "当前", key: "current", width: 92, align: "right", render: (row) => h("span", { class: "num-cell" }, String(row.current)) },
  {
    title: "变化",
    key: "delta",
    width: 96,
    align: "right",
    render: (row) =>
      row.delta === 0
        ? h("span", { class: "num-cell num-zero" }, "0")
        : h(
            NTag,
            { size: "small", bordered: false, type: row.delta < 0 ? "error" : "success" },
            { default: () => (row.delta > 0 ? `+${row.delta}` : String(row.delta)) },
          ),
  },
];

function close(): void {
  if (restoring.value) return;
  emit("update:show", false);
}

async function execute(): Promise<void> {
  if (!props.preview || completed.value || confirmation.value.trim() !== CONFIRM_PHRASE) return;
  restoring.value = true;
  try {
    const response = await kbApi.workspaceBackups.restore({
      name: props.backupName,
      token: props.preview.token,
    });
    completed.value = true;
    resultText.value = response.previousDirectory
      ? `全量恢复完成。原项目目录已保留：${response.previousDirectory}`
      : "全量恢复完成。";
    message.success("工作区全量恢复完成");
    await projectsData.load();
    emit("restored");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "全量恢复失败");
  } finally {
    restoring.value = false;
  }
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="全量恢复预演与确认"
    class="restore-dialog"
    :mask-closable="false"
    @update:show="!$event && close()"
  >
    <n-space v-if="preview" vertical :size="14">
      <n-alert type="error" title="全量恢复会覆盖当前工作区的全部项目数据">
        确认恢复全量备份「<span class="restore-backup-name">{{ backupName }}</span>」吗？原项目根目录将保留为
        <code class="inline-code">.projects.pre-restore-&lt;时间戳&gt;</code>。
      </n-alert>

      <n-data-table
        data-testid="workspace-restore-counts"
        :columns="columns"
        :data="rows"
        :row-key="(row: (typeof rows)[number]) => row.key"
        :scroll-x="430"
      />

      <n-alert v-if="preview.warnings.length" type="warning" title="恢复注意事项">
        <div v-for="warning in preview.warnings" :key="warning">{{ warning }}</div>
      </n-alert>

      <n-alert v-if="resultText" type="success" :title="resultText" role="status" />

      <template v-if="!completed">
        <n-text>输入确认口令 <strong>{{ CONFIRM_PHRASE }}</strong> 以执行全量恢复：</n-text>
        <n-input
          v-model:value="confirmation"
          data-testid="workspace-restore-confirm-input"
          :placeholder="CONFIRM_PHRASE"
          :disabled="restoring"
          autocomplete="off"
        />
      </template>

      <n-space justify="end" :size="12">
        <n-button :disabled="restoring" @click="close">{{ completed ? "关闭" : "取消" }}</n-button>
        <n-button
          v-if="!completed"
          data-testid="workspace-restore-execute-button"
          type="error"
          :disabled="confirmation.trim() !== CONFIRM_PHRASE"
          :loading="restoring"
          @click="execute"
        >
          执行全量恢复
        </n-button>
      </n-space>
    </n-space>
  </n-modal>
</template>
