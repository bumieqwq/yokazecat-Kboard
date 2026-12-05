<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import type { Project, ProjectDeleteResult } from "../api/types";
import { useProjects } from "../composables/useProjects";
import { webModules } from "../modules";

const props = defineProps<{
  show: boolean;
  project: Project | null;
}>();

const emit = defineEmits<{
  (event: "update:show", value: boolean): void;
  (event: "deleted", result: ProjectDeleteResult): void;
}>();

const message = useMessage();
const projectsData = useProjects();
const backupsEnabled = computed(() => webModules.isEnabled("mod.backups"));

const confirmation = ref("");
const backupBeforeDelete = ref(true);
const deleteVaultBackups = ref(false);
const deleting = ref(false);
const formError = ref("");

const canBackupBeforeDelete = computed(
  () => backupsEnabled.value && props.project !== null && props.project.state !== "missing",
);
const canSubmit = computed(
  () =>
    !deleting.value &&
    props.project !== null &&
    confirmation.value.trim() === props.project.name,
);

watch(
  () => [props.show, props.project?.id] as const,
  ([open]) => {
    if (open) {
      confirmation.value = "";
      backupBeforeDelete.value = canBackupBeforeDelete.value;
      deleteVaultBackups.value = false;
      formError.value = "";
    }
  },
);

watch(backupBeforeDelete, (checked) => {
  if (checked) deleteVaultBackups.value = false;
});
watch(deleteVaultBackups, (checked) => {
  if (checked) backupBeforeDelete.value = false;
});

function close(): void {
  if (deleting.value) return;
  emit("update:show", false);
}

async function submit(): Promise<void> {
  if (!props.project || !canSubmit.value) return;
  deleting.value = true;
  formError.value = "";
  try {
    const result = await projectsData.remove(props.project.id, {
      confirmName: confirmation.value.trim(),
      backupBeforeDelete: canBackupBeforeDelete.value && backupBeforeDelete.value,
      deleteVaultBackups: deleteVaultBackups.value,
    });
    const tip = result.backupName
      ? `项目「${props.project.name}」已删除，删除前备份已保存至保险库`
      : `项目「${props.project.name}」已删除`;
    message.success(tip);
    emit("update:show", false);
    emit("deleted", result);
  } catch (cause: unknown) {
    formError.value = cause instanceof Error ? cause.message : "删除项目失败，请稍后重试";
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <n-modal
    :show="show"
    preset="card"
    title="删除项目"
    class="restore-dialog"
    :mask-closable="!deleting"
    @update:show="!$event && close()"
  >
    <n-space v-if="project" vertical :size="14">
      <n-alert type="error" title="此操作将永久删除本地项目数据">
        将移除项目「<strong>{{ project.name }}</strong>」的本地目录、数据库与附件，并清理关联的跨项目连线。
      </n-alert>

      <n-space vertical :size="8">
        <n-checkbox
          v-if="canBackupBeforeDelete"
          v-model:checked="backupBeforeDelete"
          data-testid="delete-project-backup-checkbox"
          :disabled="deleting"
        >
          删除前先向保险库留存一份完整备份（误删后可在「全量备份 → 项目保险库」恢复）
        </n-checkbox>
        <n-checkbox
          v-if="backupsEnabled"
          v-model:checked="deleteVaultBackups"
          data-testid="delete-project-purge-vault-checkbox"
          :disabled="deleting"
        >
          同时清除保险库中该项目的历史备份（勾选后将无法从保险库恢复）
        </n-checkbox>
      </n-space>

      <n-space vertical :size="6">
        <n-text>
          输入项目名称 <strong>{{ project.name }}</strong> 以确认永久删除：
        </n-text>
        <n-input
          v-model:value="confirmation"
          data-testid="delete-project-confirm-input"
          :placeholder="project.name"
          :disabled="deleting"
          autocomplete="off"
          @keydown.enter="submit"
        />
      </n-space>

      <n-alert v-if="formError" type="error" :title="formError" />

      <n-space justify="end" :size="12">
        <n-button :disabled="deleting" @click="close">取消</n-button>
        <n-button
          data-testid="delete-project-submit-button"
          type="error"
          :disabled="!canSubmit"
          :loading="deleting"
          @click="submit"
        >
          确认删除项目
        </n-button>
      </n-space>
    </n-space>
  </n-modal>
</template>
