<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMessage } from "naive-ui";
import { useRoute } from "vue-router";
import { kbApi } from "../api";
import type { ExportFormat, Milestone, Release, ReleaseChangelogGroups as Groups } from "../api/types";
import { webModules } from "../modules";
import { downloadExportFile } from "../utils/fileDownload";
import EmptyState from "../components/EmptyState.vue";

const route = useRoute();
const message = useMessage();
const pid = computed(() => String(route.params.pid));
const releases = ref<Release[]>([]);
const milestones = ref<Milestone[]>([]);
const name = ref("");
const targetDate = ref<number | null>(null);
const milestoneName = ref("");
const milestoneDate = ref<number | null>(null);
const groups = ref<Record<string, Groups>>({});
const expandedByRelease = ref<Record<string, string[]>>({});
const loading = ref(false);
const error = ref("");
const creatingRelease = ref(false);
const creatingMilestone = ref(false);
const busyId = ref("");

function toDateStr(ts: number | null): string | null {
  if (ts === null) return null;
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = "";
  try {
    const [rel, ms] = await Promise.all([
      kbApi.releases.list(pid.value),
      kbApi.milestones.list(pid.value),
    ]);
    releases.value = rel.releases;
    milestones.value = ms.milestones;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "读取版本失败";
  } finally {
    loading.value = false;
  }
}

async function createRelease(): Promise<void> {
  if (!name.value.trim() || creatingRelease.value) return;
  creatingRelease.value = true;
  try {
    await kbApi.releases.create(pid.value, { name: name.value.trim(), targetDate: toDateStr(targetDate.value) });
    name.value = "";
    targetDate.value = null;
    message.success("版本已创建");
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "创建版本失败");
  } finally {
    creatingRelease.value = false;
  }
}

async function publish(r: Release): Promise<void> {
  busyId.value = r.id;
  try {
    await kbApi.releases.publish(pid.value, r.id);
    message.success(`版本“${r.name}”已发布`);
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "发布版本失败");
  } finally {
    busyId.value = "";
  }
}

async function toggleChangelog(r: Release): Promise<void> {
  if (groups.value[r.id]) {
    const next = { ...groups.value };
    delete next[r.id];
    groups.value = next;
    return;
  }
  busyId.value = `log-${r.id}`;
  try {
    const data = await kbApi.releases.changelog(pid.value, r.id);
    groups.value = { ...groups.value, [r.id]: data.groups };
    const defaultOpen: string[] = [];
    if (data.groups.added.length) defaultOpen.push("added");
    if (data.groups.fixed.length) defaultOpen.push("fixed");
    if (data.groups.changed.length) defaultOpen.push("changed");
    expandedByRelease.value = { ...expandedByRelease.value, [r.id]: defaultOpen.length ? defaultOpen : ["added"] };
  } catch (e) {
    message.error(e instanceof Error ? e.message : "读取变更日志失败");
  } finally {
    busyId.value = "";
  }
}

async function createMilestone(): Promise<void> {
  if (!milestoneName.value.trim() || creatingMilestone.value) return;
  creatingMilestone.value = true;
  try {
    await kbApi.milestones.create(pid.value, { name: milestoneName.value.trim(), dueDate: toDateStr(milestoneDate.value) });
    milestoneName.value = "";
    milestoneDate.value = null;
    message.success("里程碑已创建");
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "创建里程碑失败");
  } finally {
    creatingMilestone.value = false;
  }
}

async function toggleMilestone(m: Milestone): Promise<void> {
  busyId.value = m.id;
  try {
    await kbApi.milestones.patch(pid.value, m.id, { status: m.status === "reached" ? "planned" : "reached" });
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "更新里程碑失败");
  } finally {
    busyId.value = "";
  }
}

async function removeMilestone(m: Milestone): Promise<void> {
  busyId.value = m.id;
  try {
    await kbApi.milestones.delete(pid.value, m.id);
    message.success("里程碑已删除");
    await load();
  } catch (e) {
    message.error(e instanceof Error ? e.message : "删除里程碑失败");
  } finally {
    busyId.value = "";
  }
}

function releasedAtLabel(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `发布于 ${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const exportEnabled = computed(() => webModules.isEnabled("mod.export"));
const releaseExportOptions = [
  { label: "导出 Markdown", key: "markdown" },
  { label: "导出 CSV", key: "csv" },
  { label: "导出 JSON", key: "json" },
];
async function exportRelease(release: Release, format: string): Promise<void> {
  try {
    const res = await kbApi.export.exportProject(pid.value, {
      format: format as ExportFormat,
      releaseId: release.id,
    });
    downloadExportFile(res);
    message.success(`已导出版本「${release.name}」的 ${res.count} 条条目`);
  } catch (cause: unknown) {
    message.error(cause instanceof Error ? cause.message : "导出版本失败");
  }
}

onMounted(load);
</script>

<template>
  <n-layout-content content-style="padding: 20px 24px 24px; max-width: 1360px; margin: 0 auto">
    <n-space vertical :size="16">
      <n-page-header title="版本与里程碑" subtitle="交付管理 · 发布版本并查看已完成变更">
        <template #extra>
          <n-tooltip>
            <template #trigger>
              <n-button secondary aria-label="刷新版本与里程碑" :loading="loading" @click="load">
                <template #icon><KbIcon name="iconoven:refresh" :size="16" /></template>刷新
              </n-button>
            </template>
            重新加载版本与里程碑
          </n-tooltip>
        </template>
      </n-page-header>

      <n-alert v-if="error" type="error" :title="error">
        <n-button size="small" @click="load">重试</n-button>
      </n-alert>

      <n-card title="新建版本" size="small">
        <n-form @submit.prevent="createRelease">
          <n-flex align="center" :size="10" wrap>
            <n-input v-model:value="name" placeholder="版本名称" style="width: 260px" />
            <n-date-picker v-model:value="targetDate" type="date" clearable placeholder="目标发布日期" style="width: 200px" />
            <n-button type="primary" attr-type="submit" :loading="creatingRelease" :disabled="!name.trim()">新建版本</n-button>
          </n-flex>
        </n-form>
      </n-card>

      <n-skeleton v-if="loading && !releases.length" text :repeat="3" />
      <n-card v-else-if="!releases.length && !error">
        <EmptyState description="还没有版本" detail="在上方创建一个版本，开始归集交付物与变更日志。" size="small" />
      </n-card>

      <n-card v-for="r in releases" :key="r.id" :data-testid="`release-row-${r.name}`">
        <n-flex align="center" justify="space-between" :size="12" wrap>
          <n-flex align="center" :size="10" wrap>
            <n-ellipsis class="release-name" :line-clamp="1" tooltip><strong>{{ r.name }}</strong></n-ellipsis>
            <n-tag size="small" :bordered="false" :type="r.status === 'released' ? 'success' : 'default'">
              {{ r.status === "released" ? "已发布" : "计划中" }}
            </n-tag>
            <n-text v-if="r.status === 'released'" depth="3" style="font-size: 13px">{{ releasedAtLabel(r.releasedAt) }}</n-text>
            <n-text depth="3" style="font-size: 13px">目标 {{ r.targetDate ? r.targetDate.slice(0, 10) : "未设置" }}</n-text>
            <n-tag size="small" round :bordered="false">{{ r.itemCount }} 个成员</n-tag>
          </n-flex>

          <n-flex align="center" :size="8">
            <n-dropdown
              v-if="exportEnabled"
              trigger="click"
              :options="releaseExportOptions"
              @select="(fmt: string) => exportRelease(r, fmt)"
            >
              <n-button size="small" quaternary aria-label="导出版本条目">
                <template #icon><KbIcon name="iconoven:download" :size="14" /></template>
                导出
              </n-button>
            </n-dropdown>
            <n-popconfirm
              v-if="r.status === 'planned'"
              positive-text="确认发布"
              negative-text="取消"
              @positive-click="publish(r)"
            >
              <template #trigger>
                <n-button size="small" type="primary" :loading="busyId === r.id" :data-testid="`release-publish-${r.id}`">
                  发布
                </n-button>
              </template>
              发布版本“{{ r.name }}”后将记录发布时间，确认发布吗？
            </n-popconfirm>
            <n-button size="small" secondary :loading="busyId === `log-${r.id}`" :data-testid="`release-changelog-${r.id}`" @click="toggleChangelog(r)">
              {{ groups[r.id] ? "收起变更日志" : "查看变更日志" }}
            </n-button>
          </n-flex>
        </n-flex>

        <n-collapse
          v-if="groups[r.id]"
          :expanded-names="expandedByRelease[r.id] ?? []"
          class="changelog-groups"
          @update:expanded-names="expandedByRelease = { ...expandedByRelease, [r.id]: $event }"
        >
          <n-collapse-item name="added">
            <template #header>新增（{{ groups[r.id]?.added.length ?? 0 }}）</template>
            <n-text v-if="!(groups[r.id]?.added.length)" depth="3">暂无新增条目</n-text>
            <n-space v-else vertical :size="6">
              <n-flex v-for="e in groups[r.id]?.added ?? []" :key="e.key" align="center" :size="8">
                <code class="inline-code">{{ e.key }}</code>
                <span>{{ e.title }}</span>
              </n-flex>
            </n-space>
          </n-collapse-item>
          <n-collapse-item name="fixed">
            <template #header>修复（{{ groups[r.id]?.fixed.length ?? 0 }}）</template>
            <n-text v-if="!(groups[r.id]?.fixed.length)" depth="3">暂无修复条目</n-text>
            <n-space v-else vertical :size="6">
              <n-flex v-for="e in groups[r.id]?.fixed ?? []" :key="e.key" align="center" :size="8">
                <code class="inline-code">{{ e.key }}</code>
                <span>{{ e.title }}</span>
              </n-flex>
            </n-space>
          </n-collapse-item>
          <n-collapse-item name="changed">
            <template #header>其它（{{ groups[r.id]?.changed.length ?? 0 }}）</template>
            <n-text v-if="!(groups[r.id]?.changed.length)" depth="3">暂无其它变更</n-text>
            <n-space v-else vertical :size="6">
              <n-flex v-for="e in groups[r.id]?.changed ?? []" :key="e.key" align="center" :size="8">
                <code class="inline-code">{{ e.key }}</code>
                <span>{{ e.title }}</span>
              </n-flex>
            </n-space>
          </n-collapse-item>
        </n-collapse>
      </n-card>

      <n-card title="里程碑">
        <n-space vertical :size="14">
          <n-form @submit.prevent="createMilestone">
            <n-flex align="center" :size="10" wrap>
              <n-input v-model:value="milestoneName" placeholder="里程碑名称" style="width: 260px" />
              <n-date-picker v-model:value="milestoneDate" type="date" clearable placeholder="截止日期" style="width: 200px" />
              <n-button data-testid="milestone-create-button" type="primary" attr-type="submit" :loading="creatingMilestone" :disabled="!milestoneName.trim()">
                新建里程碑
              </n-button>
            </n-flex>
          </n-form>

          <EmptyState v-if="!milestones.length" description="还没有里程碑" size="small" />
          <n-list v-else :show-divider="true">
            <n-list-item v-for="m in milestones" :key="m.id">
              <n-flex align="center" justify="space-between" :size="12" wrap>
                <n-flex align="center" :size="10" style="min-width: 0; flex: 1">
                  <n-ellipsis :line-clamp="1" tooltip style="max-width: 320px"><strong>{{ m.name }}</strong></n-ellipsis>
                  <n-tag size="small" :bordered="false" :type="m.status === 'reached' ? 'success' : 'default'">
                    {{ m.status === "reached" ? "已达成" : "计划中" }}
                  </n-tag>
                  <n-text depth="3" style="font-size: 13px">{{ m.dueDate ? m.dueDate.slice(0, 10) : "未设日期" }}</n-text>
                </n-flex>
                <n-flex align="center" :size="8">
                  <n-button size="small" secondary :loading="busyId === m.id" @click="toggleMilestone(m)">
                    {{ m.status === "reached" ? "恢复计划" : "标记达成" }}
                  </n-button>
                  <n-popconfirm positive-text="删除里程碑" negative-text="取消" @positive-click="removeMilestone(m)">
                    <template #trigger>
                      <n-button size="small" quaternary type="error" :disabled="busyId === m.id">删除</n-button>
                    </template>
                    确定删除里程碑“{{ m.name }}”？
                  </n-popconfirm>
                </n-flex>
              </n-flex>
            </n-list-item>
          </n-list>
        </n-space>
      </n-card>
    </n-space>
  </n-layout-content>
</template>
