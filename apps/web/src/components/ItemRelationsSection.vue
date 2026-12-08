<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import { kbApi } from "../api";
import type { ExplicitItemRelationKind, ExplicitRelation, Project } from "../api/types";
import KbIcon from "./KbIcon.vue";
import { renderOptionWithTooltip } from "../utils/selectHelpers";

type RelationFormKind = "blocks" | "blocked_by" | "relates_to" | "duplicates";

const props = defineProps<{
  projectId: string;
  itemKey: string;
}>();

const emit = defineEmits<{
  (event: "navigate", key: string): void;
  (event: "navigateCrossProject", projectId: string, key: string): void;
  (event: "changed"): void;
}>();

const message = useMessage();
const loading = ref(false);
const saving = ref(false);
const deletingId = ref<string | null>(null);
const relations = ref<ExplicitRelation[]>([]);
const blockedByCount = ref(0);

const projects = ref<Project[]>([]);
const formKind = ref<RelationFormKind>("blocks");
const targetProjectId = ref(props.projectId);
const targetKey = ref<string | null>(null);
const note = ref("");
const targetItems = ref<Array<{ key: string; title: string }>>([]);

const kindOptions: Array<{ label: string; value: RelationFormKind }> = [
  { label: "阻塞目标", value: "blocks" },
  { label: "被目标阻塞", value: "blocked_by" },
  { label: "相关联", value: "relates_to" },
  { label: "重复条目", value: "duplicates" },
];

const projectOptions = computed(() =>
  projects.value
    .filter((p) => p.state !== "missing")
    .map((p) => ({ label: p.name, value: p.id })),
);

const targetItemOptions = computed(() =>
  targetItems.value
    .filter((it) => !(targetProjectId.value === props.projectId && it.key === props.itemKey))
    .map((it) => ({ label: `${it.key} · ${it.title}`, value: it.key })),
);

const blockedByList = computed(() =>
  relations.value.filter((r) => r.kind === "blocks" && r.direction === "incoming"),
);
const blocksList = computed(() =>
  relations.value.filter((r) => r.kind === "blocks" && r.direction === "outgoing"),
);
const otherList = computed(() => relations.value.filter((r) => r.kind !== "blocks"));

function statusTagType(category: string): "success" | "info" | "default" {
  if (category === "completed") return "success";
  if (category === "started") return "info";
  return "default";
}

function relationLabel(rel: ExplicitRelation): string {
  if (rel.kind === "blocks") return rel.direction === "incoming" ? "被阻塞于" : "阻塞了";
  if (rel.kind === "duplicates") return "重复";
  return "关联";
}

async function loadRelations(): Promise<void> {
  if (!props.projectId || !props.itemKey) return;
  loading.value = true;
  try {
    const res = await kbApi.relations.listForItem(props.projectId, props.itemKey);
    relations.value = res.relations;
    blockedByCount.value = res.blockedByCount;
  } catch {
    relations.value = [];
    blockedByCount.value = 0;
  } finally {
    loading.value = false;
  }
}

async function loadProjects(): Promise<void> {
  try {
    const res = await kbApi.projects.list();
    projects.value = res.projects;
  } catch {
    projects.value = [];
  }
}

async function loadTargetItems(pid: string): Promise<void> {
  if (!pid) {
    targetItems.value = [];
    return;
  }
  try {
    const res = await kbApi.items.search(pid, { limit: 200 });
    targetItems.value = res.items.map((it) => ({ key: it.key, title: it.title }));
  } catch {
    targetItems.value = [];
  }
}

async function handleCreate(): Promise<void> {
  if (!targetKey.value || saving.value) return;
  saving.value = true;
  try {
    const kind: ExplicitItemRelationKind =
      formKind.value === "blocked_by" ? "blocks" : formKind.value;
    const direction: "outgoing" | "incoming" =
      formKind.value === "blocked_by" ? "incoming" : "outgoing";
    await kbApi.relations.createForItem(props.projectId, props.itemKey, {
      ...(targetProjectId.value !== props.projectId ? { targetProjectId: targetProjectId.value } : {}),
      targetKey: targetKey.value,
      kind,
      direction,
      ...(note.value.trim() ? { note: note.value.trim() } : {}),
    });
    targetKey.value = null;
    note.value = "";
    message.success("已添加显式关系");
    await loadRelations();
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "添加关系失败");
  } finally {
    saving.value = false;
  }
}

async function handleDelete(rel: ExplicitRelation): Promise<void> {
  deletingId.value = rel.id;
  try {
    if (rel.scope === "workspace") {
      await kbApi.graph.removeLink(rel.id);
    } else {
      await kbApi.relations.removeProjectRelation(props.projectId, rel.id);
    }
    message.success("已移除显式关系");
    await loadRelations();
    emit("changed");
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "移除关系失败");
  } finally {
    deletingId.value = null;
  }
}

function handleJump(rel: ExplicitRelation): void {
  if (rel.peer.projectId === props.projectId) {
    emit("navigate", rel.peer.key);
  } else {
    emit("navigateCrossProject", rel.peer.projectId, rel.peer.key);
  }
}

watch(
  () => [props.projectId, props.itemKey] as const,
  ([pid]) => {
    targetProjectId.value = pid;
    targetKey.value = null;
    void loadRelations();
    void loadProjects();
    void loadTargetItems(pid);
  },
  { immediate: true },
);

watch(targetProjectId, (pid) => {
  targetKey.value = null;
  void loadTargetItems(pid);
});
</script>

<template>
  <n-card size="small" data-testid="item-relations-section">
    <template #header>
      <n-flex align="center" :size="8">
        <KbIcon name="iconoven:constellation" :size="16" />
        <span>依赖与关联</span>
        <n-tag
          v-if="blockedByCount > 0"
          size="small"
          :bordered="false"
          type="error"
          data-testid="item-blocked-badge"
        >
          被阻塞 {{ blockedByCount }}
        </n-tag>
        <n-tag v-else-if="relations.length > 0" size="small" round :bordered="false">
          {{ relations.length }}
        </n-tag>
      </n-flex>
    </template>

    <n-space vertical :size="10">
      <div v-if="blockedByList.length">
        <n-text depth="3" style="font-size: 12px">前置阻塞（完成前受阻）</n-text>
        <div
          v-for="rel in blockedByList"
          :key="rel.id"
          class="subtask-row"
          :data-testid="`relation-row-${rel.peer.key}`"
        >
          <n-flex align="center" :size="6" :wrap="false" style="min-width: 0; flex: 1">
            <n-tag size="tiny" :bordered="false" type="error">{{ relationLabel(rel) }}</n-tag>
            <n-button text size="small" type="primary" @click="handleJump(rel)">
              {{ rel.peer.key }}
            </n-button>
            <n-tag v-if="rel.peer.projectId !== projectId" size="tiny" :bordered="false">
              {{ rel.peer.projectName }}
            </n-tag>
            <n-tag size="tiny" :bordered="false" :type="statusTagType(rel.peer.statusCategory)">
              {{ rel.peer.statusName }}
            </n-tag>
            <n-ellipsis style="flex: 1; min-width: 0">{{ rel.peer.title }}</n-ellipsis>
          </n-flex>
          <n-button
            size="tiny"
            quaternary
            :loading="deletingId === rel.id"
            :data-testid="`relation-delete-${rel.peer.key}`"
            @click="handleDelete(rel)"
          >
            移除
          </n-button>
        </div>
      </div>

      <div v-if="blocksList.length">
        <n-text depth="3" style="font-size: 12px">阻塞下游</n-text>
        <div
          v-for="rel in blocksList"
          :key="rel.id"
          class="subtask-row"
          :data-testid="`relation-row-${rel.peer.key}`"
        >
          <n-flex align="center" :size="6" :wrap="false" style="min-width: 0; flex: 1">
            <n-tag size="tiny" :bordered="false" type="warning">{{ relationLabel(rel) }}</n-tag>
            <n-button text size="small" type="primary" @click="handleJump(rel)">
              {{ rel.peer.key }}
            </n-button>
            <n-tag v-if="rel.peer.projectId !== projectId" size="tiny" :bordered="false">
              {{ rel.peer.projectName }}
            </n-tag>
            <n-tag size="tiny" :bordered="false" :type="statusTagType(rel.peer.statusCategory)">
              {{ rel.peer.statusName }}
            </n-tag>
            <n-ellipsis style="flex: 1; min-width: 0">{{ rel.peer.title }}</n-ellipsis>
          </n-flex>
          <n-button
            size="tiny"
            quaternary
            :loading="deletingId === rel.id"
            :data-testid="`relation-delete-${rel.peer.key}`"
            @click="handleDelete(rel)"
          >
            移除
          </n-button>
        </div>
      </div>

      <div v-if="otherList.length">
        <n-text depth="3" style="font-size: 12px">相关与重复</n-text>
        <div
          v-for="rel in otherList"
          :key="rel.id"
          class="subtask-row"
          :data-testid="`relation-row-${rel.peer.key}`"
        >
          <n-flex align="center" :size="6" :wrap="false" style="min-width: 0; flex: 1">
            <n-tag size="tiny" :bordered="false" type="info">{{ relationLabel(rel) }}</n-tag>
            <n-button text size="small" type="primary" @click="handleJump(rel)">
              {{ rel.peer.key }}
            </n-button>
            <n-tag v-if="rel.peer.projectId !== projectId" size="tiny" :bordered="false">
              {{ rel.peer.projectName }}
            </n-tag>
            <n-ellipsis style="flex: 1; min-width: 0">{{ rel.peer.title }}</n-ellipsis>
          </n-flex>
          <n-button
            size="tiny"
            quaternary
            :loading="deletingId === rel.id"
            :data-testid="`relation-delete-${rel.peer.key}`"
            @click="handleDelete(rel)"
          >
            移除
          </n-button>
        </div>
      </div>

      <n-text v-if="!loading && relations.length === 0" depth="3" style="font-size: 13px">
        暂无显式阻塞或关联关系，可在下方快速建立（支持跨项目）
      </n-text>

      <n-space vertical :size="6">
        <n-flex :size="6" :wrap="false">
          <n-select
            v-model:value="formKind"
            :consistent-menu-width="false"
            size="small"
            style="width: 118px; flex: 0 0 auto"
            :options="kindOptions"
            data-testid="relation-kind-select"
          />
          <n-select
            v-if="projectOptions.length > 1"
            v-model:value="targetProjectId"
            :consistent-menu-width="false"
            :render-option="renderOptionWithTooltip"
            size="small"
            filterable
            style="flex: 1; min-width: 0"
            placeholder="目标项目"
            :options="projectOptions"
            data-testid="relation-project-select"
          />
        </n-flex>
        <div class="inline-add" style="margin-top: 0">
          <n-select
            v-model:value="targetKey"
            :consistent-menu-width="false"
            :render-option="renderOptionWithTooltip"
            size="small"
            filterable
            clearable
            placeholder="搜索选择目标条目"
            :options="targetItemOptions"
            data-testid="relation-target-select"
          />
          <n-button
            size="small"
            type="primary"
            secondary
            :loading="saving"
            :disabled="!targetKey"
            data-testid="relation-add-button"
            @click="handleCreate"
          >
            添加
          </n-button>
        </div>
      </n-space>
    </n-space>
  </n-card>
</template>
