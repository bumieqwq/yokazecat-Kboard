<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { api } from "../api";
import EmptyState from "../components/EmptyState.vue";
interface Release {id:string;name:string;status:string;targetDate:string|null;releasedAt:string|null;itemCount:number}
interface Milestone {id:string;name:string;dueDate:string|null;releaseId:string|null;status:string}
interface Entry {key:string;title:string;kind:string}
interface Groups {added:Entry[];fixed:Entry[];changed:Entry[]}
const route=useRoute();const pid=computed(()=>String(route.params.pid));const releases=ref<Release[]>([]);const milestones=ref<Milestone[]>([]);const name=ref("");const targetDate=ref("");const milestoneName=ref("");const milestoneDate=ref("");const groups=ref<Record<string,Groups>>({});const error=ref("");const url=(path:string)=>`/api/v1/projects/${pid.value}${path}`;
const expandedChangelogGroups=ref<string[]>(["added","fixed","changed"]);
async function load(){try{[releases.value,milestones.value]=await Promise.all([api.get<{releases:Release[]}>(url('/releases')).then(x=>x.releases),api.get<{milestones:Milestone[]}>(url('/milestones')).then(x=>x.milestones)]);}catch(e){error.value=e instanceof Error?e.message:'读取版本失败';}}
async function createRelease(){if(!name.value.trim())return;await api.post(url('/releases'),{name:name.value.trim(),targetDate:targetDate.value||null});name.value='';targetDate.value='';await load();}
async function publish(r:Release){await api.post(url(`/releases/${r.id}/release`));await load();}
async function changelog(r:Release){const data=await api.get<{groups:Groups}>(url(`/releases/${r.id}/changelog`));groups.value={...groups.value,[r.id]:data.groups};}
async function createMilestone(){if(!milestoneName.value.trim())return;await api.post(url('/milestones'),{name:milestoneName.value.trim(),dueDate:milestoneDate.value||null});milestoneName.value='';milestoneDate.value='';await load();}
async function toggle(m:Milestone){await api.patch(url(`/milestones/${m.id}`),{status:m.status==='reached'?'planned':'reached'});await load();}
async function remove(m:Milestone){await api.delete(url(`/milestones/${m.id}`));await load();}
function releasedAtLabel(value:string|null):string { if(!value)return "";const date=new Date(value);const pad=(part:number)=>String(part).padStart(2,"0");return `发布于 ${date.getFullYear()}/${pad(date.getMonth()+1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`; }
onMounted(load);
</script>
<template><main class="app-shell"><div class="page-content"><div class="page-title"><div><p class="eyebrow">交付管理</p><h1>版本与里程碑</h1><p>发布版本并查看已完成变更</p></div></div><n-alert v-if="error" type="error" :title="error"/>
<form class="inline-form" @submit.prevent="createRelease"><n-input v-model:value="name" placeholder="版本名称"/><n-input v-model:value="targetDate" type="date"/><n-button type="primary" @click="createRelease">新建版本</n-button></form>
<section v-for="r in releases" :key="r.id" class="m5-row" :data-testid="`release-row-${r.name}`">
  <div class="m5-row-main"><strong>{{r.name}}</strong><n-tag :type="r.status==='released'?'success':'default'">{{r.status==='released'?'已发布':'计划中'}}</n-tag><span v-if="r.status==='released'">{{releasedAtLabel(r.releasedAt)}}</span><span>目标 {{r.targetDate??'未设置'}}</span><span>{{r.itemCount}} 个成员</span><span class="topbar-spacer"/><n-button v-if="r.status==='planned'" :data-testid="`release-publish-${r.id}`" type="primary" @click="publish(r)">发布</n-button><n-button :data-testid="`release-changelog-${r.id}`" @click="changelog(r)">查看变更日志</n-button></div>
  <n-collapse v-if="groups[r.id]" v-model:expanded-names="expandedChangelogGroups" class="changelog-groups">
    <n-collapse-item name="added"><template #header>新增（{{groups[r.id]?.added.length??0}}）</template><p v-for="e in groups[r.id]?.added??[]" :key="e.key">{{e.key}} · {{e.title}}</p></n-collapse-item>
    <n-collapse-item name="fixed"><template #header>修复（{{groups[r.id]?.fixed.length??0}}）</template><p v-for="e in groups[r.id]?.fixed??[]" :key="e.key">{{e.key}} · {{e.title}}</p></n-collapse-item>
    <n-collapse-item name="changed"><template #header>其它（{{groups[r.id]?.changed.length??0}}）</template><p v-for="e in groups[r.id]?.changed??[]" :key="e.key">{{e.key}} · {{e.title}}</p></n-collapse-item>
  </n-collapse>
</section>
<h2 class="section-title">里程碑</h2><form class="inline-form" @submit.prevent="createMilestone"><n-input v-model:value="milestoneName" placeholder="里程碑名称"/><n-input v-model:value="milestoneDate" type="date"/><n-button data-testid="milestone-create-button" type="primary" @click="createMilestone">新建里程碑</n-button></form><EmptyState v-if="!milestones.length" description="还没有里程碑"/><div v-for="m in milestones" :key="m.id" class="m5-row milestone-row"><strong>{{m.name}}</strong><span>{{m.dueDate??'未设日期'}}</span><n-tag>{{m.status==='reached'?'已达成':'计划中'}}</n-tag><span class="topbar-spacer"/><n-button @click="toggle(m)">{{m.status==='reached'?'恢复计划':'标记达成'}}</n-button><n-popconfirm positive-text="删除里程碑" negative-text="取消" @positive-click="remove(m)"><template #trigger><n-button quaternary type="error">删除</n-button></template>确定删除里程碑“{{m.name}}”？</n-popconfirm></div></div></main></template>
<style scoped>.page-content{max-width:1100px;margin:auto;padding:28px}.m5-row{padding:18px 20px;border:1px solid var(--border-color,#e6e8ed);border-radius:12px;margin:12px 0;background:var(--card-color,#fff)}.m5-row-main,.milestone-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}.inline-form{display:flex;gap:10px;max-width:720px;margin:16px 0}.changelog-groups{margin-top:16px}.changelog-groups :deep(.n-collapse-item){padding:0 12px;border-radius:8px;background:#f6f7fa}.changelog-groups :deep(.n-collapse-item__header){font-weight:600}@media(max-width:700px){.inline-form{flex-wrap:wrap}}</style>
