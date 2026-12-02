<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useMessage } from "naive-ui";
import { useRouter } from "vue-router";
import { useProjects } from "../composables/useProjects";
import GlobalNav from "../components/GlobalNav.vue";
import EmptyState from "../components/EmptyState.vue";
const router = useRouter(); const message = useMessage(); const data = useProjects();
const showCreate = ref(false); const name = ref(""); const slug = ref(""); const prefix = ref(""); const saving = ref(false); const formError = ref("");
const templateProjectId = ref<string | null>(null);
const ready = computed(() => name.value.trim().length > 0 && slug.value.length > 0 && prefix.value.length > 0);
function setName(value: string): void { name.value = value; if (!slug.value || slug.value === slugify(name.value.slice(0, -1))) slug.value = slugify(value); if (!prefix.value) prefix.value = prefixFor(value); }
async function create(): Promise<void> { if (!ready.value || saving.value) return; saving.value = true; formError.value = ""; try { const project = await data.create({ name: name.value.trim(), slug: slug.value, keyPrefix: prefix.value, ...(templateProjectId.value ? { templateProjectId: templateProjectId.value } : {}) }); showCreate.value = false; message.success("项目已创建"); await data.load(); await router.push(`/projects/${project.id}/board`); } catch (cause: unknown) { formError.value = cause instanceof Error ? cause.message : "创建项目失败，请重试"; } finally { saving.value = false; } }
onMounted(() => data.load());
function slugify(value: string): string { return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64); }
function prefixFor(value: string): string { const letters = value.toUpperCase().replace(/[^A-Z0-9]/g, ""); return letters.slice(0, 4) || "KB"; }
</script>

<template>
  <main class="app-shell project-page">
    <header class="topbar"><GlobalNav /><span class="topbar-caption">项目空间</span><span class="topbar-spacer"/><n-button data-testid="project-create-button" aria-label="新建项目" type="primary" @click="showCreate = true"><template #icon><KbIcon name="ic:round-add" /></template>新建项目</n-button></header>
    <section class="page-content"><div class="page-title"><div><p class="eyebrow">工作区</p><h1>项目</h1><p>管理和查看本地项目</p></div><n-button secondary aria-label="刷新项目列表" @click="data.load()" :loading="data.loading.value"><template #icon><KbIcon name="ic:round-refresh" /></template>刷新</n-button></div>
      <n-alert v-if="data.error.value" type="error" :title="data.error.value" closable><template #default><n-button size="small" @click="data.load()">重试</n-button></template></n-alert>
      <section><h2 class="section-title">进行中的项目 <span>{{ data.active.value.length }}</span></h2><n-skeleton v-if="data.loading.value && !data.projects.value.length" text :repeat="4" />
        <EmptyState v-else-if="!data.active.value.length" description="创建一个项目，开始整理工作" action-label="新建项目" action-type="primary" @action="showCreate = true" />
        <div v-else class="project-grid"><n-card v-for="project in data.active.value" :key="project.id" hoverable class="project-card" tabindex="0" @click="router.push(`/projects/${project.id}/board`)" @keydown.enter="router.push(`/projects/${project.id}/board`)"><div class="project-icon"><KbIcon name="ic:round-folder-open" size="24" /></div><h3>{{ project.name }}</h3><div class="project-meta"><n-tag size="small">{{ project.state === 'missing' ? '目录缺失' : '进行中' }}</n-tag><time>{{ project.lastOpenedAt ? new Date(project.lastOpenedAt).toLocaleDateString('zh-CN') : '尚未打开' }}</time></div></n-card></div>
      </section>
      <section v-if="data.archived.value.length"><h2 class="section-title">已归档 <span>{{ data.archived.value.length }}</span></h2><div class="project-grid"><n-card v-for="project in data.archived.value" :key="project.id" class="project-card archived" @click="router.push(`/projects/${project.id}/board`)"><h3>{{ project.name }}</h3><div class="project-meta"><n-tag size="small">已归档</n-tag></div></n-card></div></section>
    </section>
    <n-modal :show="showCreate" preset="card" title="新建项目" class="create-dialog" @update:show="showCreate = $event"><n-form @submit.prevent="create"><n-form-item label="项目名称" required><n-input data-testid="project-name-input" :value="name" maxlength="100" placeholder="例如：产品研发" @update:value="setName" /></n-form-item><n-form-item label="项目标识" required><n-input v-model:value="slug" maxlength="64" placeholder="product-development" /></n-form-item><n-form-item label="KEY 前缀" required><n-input v-model:value="prefix" maxlength="6" placeholder="例如：PD" /></n-form-item><n-form-item label="从项目模板复制"><n-select data-testid="project-template-select" v-model:value="templateProjectId" clearable placeholder="不复制，创建空项目" :options="data.projects.value.filter(project => project.state === 'active').map(project => ({ label: project.name, value: project.id }))" /></n-form-item><n-alert v-if="formError" type="error">{{ formError }}</n-alert><div class="dialog-actions"><n-button @click="showCreate = false">取消</n-button><n-button data-testid="project-submit-button" type="primary" :disabled="!ready" :loading="saving" @click="create">创建项目</n-button></div></n-form></n-modal>
  </main>
</template>
