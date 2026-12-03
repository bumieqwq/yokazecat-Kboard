<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useMessage } from "naive-ui";
import type { DataTableColumns } from "naive-ui";
import { useRoute, useRouter } from "vue-router";
import { api } from "../api";
import type { BoardColumn, CustomField, Item, ItemKind, Label } from "../api/types";
import ItemDrawer from "../components/ItemDrawer.vue";
import CommandPalette from "../components/CommandPalette.vue";
import EmptyState from "../components/EmptyState.vue";
import KbIcon from "../components/KbIcon.vue";
const route=useRoute(), router=useRouter(), message=useMessage(); const pid=computed(()=>String(route.params.pid));
type Query={q?:string|undefined;statusId?:string|undefined;kind?:ItemKind|undefined;priority?:number|undefined;labelId?:string|undefined;sprintId?:string|undefined;releaseId?:string|undefined;includeArchived?:boolean|undefined};
type SavedView={id:string;name:string;query:Query}; type Named={id:string;name:string};
const filters=ref<Query>({}); const items=ref<Item[]>([]); const columns=ref<BoardColumn[]>([]); const labels=ref<Label[]>([]); const sprints=ref<Named[]>([]); const releases=ref<Named[]>([]); const views=ref<SavedView[]>([]); const fields=ref<CustomField[]>([]); const selectedView=ref<string|null>(null); const viewSelectKey=ref(0); const loading=ref(false); const loadError=ref(""); const drawer=ref(false); const selected=ref<Item|null>(null); const saveDialog=ref(false); const viewName=ref(""); const selectedKeys=ref<Array<string|number>>([]); const bulkAction=ref<"set_priority"|"set_severity"|"set_field"|"add_label">("set_priority"); const bulkNumberValue=ref<number|null>(3); const bulkTextValue=ref<string|null>(""); const bulkField=ref(""); const bulkPreview=ref<{planned:Array<{key:string;before:unknown;after:unknown}>;failures:Array<{key:string;code:string}>}|null>(null); const bulkPreviewOpen=ref(false); const bulkLoading=ref(false); let timer:ReturnType<typeof setTimeout>|undefined;
const statuses=computed(()=>columns.value.flatMap(c=>[{label:c.name,value:c.id}]));
async function loadMeta():Promise<void>{const [board,labelData,sprintData,releaseData,viewData,fieldData]=await Promise.all([api.get<{columns:BoardColumn[]}>(`/api/v1/projects/${pid.value}/board`),api.get<{labels:Label[]}>(`/api/v1/projects/${pid.value}/labels`),api.get<{sprints:Named[]}>(`/api/v1/projects/${pid.value}/sprints`),api.get<{releases:Named[]}>(`/api/v1/projects/${pid.value}/releases`),api.get<{views:SavedView[]}>(`/api/v1/projects/${pid.value}/views`),api.get<{fields:CustomField[]}>(`/api/v1/projects/${pid.value}/fields`)]);columns.value=board.columns;labels.value=labelData.labels;sprints.value=sprintData.sprints;releases.value=releaseData.releases;views.value=viewData.views;fields.value=fieldData.fields;}
async function load():Promise<void>{loading.value=true;loadError.value="";try{const params=new URLSearchParams();for(const [key,value] of Object.entries(filters.value)){if(value!==undefined&&value!==null&&value!=="")params.set(key,String(value));}params.set("limit","200");items.value=(await api.get<{items:Item[]}>(`/api/v1/projects/${pid.value}/items/search?${params}`)).items;}catch(cause:unknown){loadError.value=cause instanceof Error?cause.message:"读取列表失败";message.error(loadError.value);}finally{loading.value=false;}}
function scheduleLoad():void{if(timer)clearTimeout(timer);timer=setTimeout(()=>void load(),filters.value.q?300:0);}
watch(filters,()=>{const selected=views.value.find(view=>view.id===selectedView.value);if(selected&&normalizeQuery(selected.query)!==normalizeQuery(filters.value))selectedView.value=null;scheduleLoad();},{deep:true});
watch(()=>route.query.item,async key=>{if(typeof key==="string"){try{selected.value=(await api.get<{item:Item}>(`/api/v1/projects/${pid.value}/items/${key}`)).item;drawer.value=true;}catch{drawer.value=false;}}else drawer.value=false;},{immediate:true});
onMounted(()=>{void Promise.all([loadMeta(),load()]);});
function searchShortcut():void{document.querySelector<HTMLInputElement>("[data-testid=search-input] input")?.focus();}
function createShortcut():void{void createOnBoard();}
function escapeShortcut():void{drawer.value=false;saveDialog.value=false;bulkPreviewOpen.value=false;}
window.addEventListener("kb:shortcut:create",createShortcut);window.addEventListener("kb:shortcut:search",searchShortcut);window.addEventListener("kb:shortcut:escape",escapeShortcut);
onBeforeUnmount(()=>{window.removeEventListener("kb:shortcut:create",createShortcut);window.removeEventListener("kb:shortcut:search",searchShortcut);window.removeEventListener("kb:shortcut:escape",escapeShortcut);if(timer)clearTimeout(timer);});
function openItem(item:Item):void{selected.value=item;drawer.value=true;router.replace({query:{...route.query,item:item.key}});}
function clearFilters():void{filters.value.q="";filters.value.statusId=undefined;filters.value.kind=undefined;filters.value.priority=undefined;filters.value.labelId=undefined;filters.value.sprintId=undefined;filters.value.releaseId=undefined;filters.value.includeArchived=false;selectedView.value=null;void load();}
async function createOnBoard():Promise<void>{await router.push(`/projects/${pid.value}/board`);await nextTick();document.querySelector<HTMLElement>("[data-testid=new-item-button]")?.click();}
function applyView(id:string|null):void{selectedView.value=id;if(!id)return;const view=views.value.find(entry=>entry.id===id);if(view)filters.value={...view.query};}
async function saveView():Promise<void>{const name=viewName.value.trim();if(!name)return;try{const {view}=await api.post<{view:SavedView}>(`/api/v1/projects/${pid.value}/views`,{name,query:filters.value});views.value.push(view);selectedView.value=view.id;saveDialog.value=false;viewName.value="";message.success("视图已保存");}catch(cause:unknown){message.error(cause instanceof Error?cause.message:"保存视图失败");}}
async function deleteView(id:string|null):Promise<void>{if(!id)return;try{await api.delete(`/api/v1/projects/${pid.value}/views/${id}`);views.value=views.value.filter(view=>view.id!==id);selectedView.value=null;viewSelectKey.value+=1;message.success("视图已删除");}catch(cause:unknown){message.error(cause instanceof Error?cause.message:"删除视图失败");}}
const kindLabel=(kind:string)=>({bug:"缺陷",task:"任务",feature:"功能",story:"用户故事",chore:"维护",spike:"调研",doc:"文档"} as Record<string,string>)[kind]??kind;
function normalizeQuery(query:Query):string{return JSON.stringify(Object.fromEntries(Object.entries(query).filter(([,value])=>value!==undefined&&value!==null&&value!=="").sort(([a],[b])=>a.localeCompare(b))));}
const priorityLabel=(priority:number)=>({0:"无",1:"紧急",2:"高",3:"中",4:"低"} as Record<number,string>)[priority]??"无";
const bulkActionDropdownOpen=ref(false), bulkValueDropdownOpen=ref(false), bulkFieldDropdownOpen=ref(false), bulkCustomValueDropdownOpen=ref(false);
function onSelection(keys:Array<string|number>):void{selectedKeys.value=keys;}
function bulkPayload():Record<string,unknown>{if(bulkAction.value==="set_priority")return{priority:Number(bulkNumberValue.value)};if(bulkAction.value==="set_severity")return{severity:Number(bulkNumberValue.value)};if(bulkAction.value==="set_field")return{field:bulkField.value,value:fields.value.find(field=>field.key===bulkField.value)?.type==="number"?bulkNumberValue.value:bulkTextValue.value};return{label:String(bulkTextValue.value??"")};}
function previewRecord(value:unknown):Record<string,unknown>{return typeof value==="object"&&value!==null&&!Array.isArray(value)?value as Record<string,unknown>:{};}
function previewValue(field:string,value:unknown,exists:boolean):string{
  if(!exists||value===null||value===undefined||value==="")return"—";
  if(field==="priority"&&typeof value==="number")return priorityLabel(value);
  if(field==="severity"&&typeof value==="number")return`S${value}`;
  if(typeof value==="string"||typeof value==="number"||typeof value==="boolean")return String(value);
  if(Array.isArray(value))return value.map(entry=>String(entry)).join("、");
  return JSON.stringify(value)??String(value);
}
const bulkPreviewRows=computed(()=> (bulkPreview.value?.planned??[]).flatMap(entry=>{
  const before=previewRecord(entry.before),after=previewRecord(entry.after);
  return Object.keys(after).map(field=>({
    key:entry.key,
    field:field==="priority"?"优先级":field==="severity"?"严重度":field==="label"?"标签":fields.value.find(custom=>custom.key===field)?.name??field,
    before:previewValue(field,before[field],Object.prototype.hasOwnProperty.call(before,field)),
    after:previewValue(field,after[field],Object.prototype.hasOwnProperty.call(after,field))
  }));
}));
const bulkPreviewColumns:DataTableColumns<(typeof bulkPreviewRows.value)[number]>=[
  {title:"KEY",key:"key",width:130},
  {title:"变更字段",key:"field",width:160},
  {title:"原值",key:"before",width:220},
  {title:"新值",key:"after",width:220},
];
async function previewBulk():Promise<void>{if(!selectedKeys.value.length)return;bulkActionDropdownOpen.value=false;bulkValueDropdownOpen.value=false;bulkFieldDropdownOpen.value=false;bulkCustomValueDropdownOpen.value=false;if(document.activeElement instanceof HTMLElement)document.activeElement.blur();await nextTick();bulkLoading.value=true;try{bulkPreview.value=await api.post<{planned:Array<{key:string;before:unknown;after:unknown}>;failures:Array<{key:string;code:string}>}>(`/api/v1/projects/${pid.value}/items/bulk`,{keys:selectedKeys.value.map(String),action:bulkAction.value,payload:bulkPayload(),dry_run:true});bulkPreviewOpen.value=true;}catch(cause:unknown){message.error(cause instanceof Error?cause.message:"预览批量操作失败");}finally{bulkLoading.value=false;}}
async function applyBulk():Promise<void>{if(!selectedKeys.value.length)return;bulkLoading.value=true;try{const result=await api.post<{changed:string[];failures:Array<{key:string;code:string}>}>(`/api/v1/projects/${pid.value}/items/bulk`,{keys:selectedKeys.value.map(String),action:bulkAction.value,payload:bulkPayload(),dry_run:false});message.success(`已更新 ${result.changed.length} 个条目${result.failures.length?`，${result.failures.length} 个失败`:""}`);bulkPreviewOpen.value=false;bulkPreview.value=null;selectedKeys.value=[];await load();}catch(cause:unknown){message.error(cause instanceof Error?cause.message:"批量操作失败");}finally{bulkLoading.value=false;}}
const columnsTable:DataTableColumns<Item>=[{type:"selection"},{title:"KEY",key:"key",width:110},{title:"标题",key:"title",minWidth:220},{title:"类型",key:"kind",render:(row:Item)=>kindLabel(row.kind)},{title:"状态",key:"statusId",render:(row:Item)=>columns.value.find(c=>c.id===row.statusId)?.name??row.statusId},{title:"优先级",key:"priority",render:(row:Item)=>priorityLabel(row.priority)},{title:"严重度",key:"severity",render:(row:Item)=>row.severity?`S${row.severity}`:"—"},{title:"迭代",key:"sprintId",render:(row:Item)=>sprints.value.find(s=>s.id===row.sprintId)?.name??"—"},{title:"版本",key:"releaseId",render:(row:Item)=>releases.value.find(s=>s.id===row.releaseId)?.name??"—"},{title:"截止",key:"dueDate",render:(row:Item)=>row.dueDate??"—"},{title:"更新时间",key:"updatedAt",render:(row:Item)=>new Date(row.updatedAt).toLocaleString("zh-CN")}];
</script>
<template><main class="app-shell list-page"><header class="topbar"><span class="topbar-spacer"/><n-button-group><n-button data-testid="view-toggle-board" @click="router.push(`/projects/${pid}/board`)">看板</n-button><n-button data-testid="view-toggle-list" type="primary">列表</n-button></n-button-group><n-tooltip><template #trigger><n-button secondary aria-label="刷新列表" @click="load"><template #icon><KbIcon name="ic:round-refresh" /></template>刷新</n-button></template>重新加载条目列表</n-tooltip></header>
<section class="list-content"><div class="list-heading"><div><p class="eyebrow">项目视图</p><h1>条目列表</h1></div><div class="saved-controls"><n-select :key="viewSelectKey" data-testid="view-select" v-model:value="selectedView" clearable placeholder="选择已保存视图" :options="views.map(v=>({label:v.name,value:v.id}))" @update:value="applyView"/><template v-for="view in views" :key="view.id"><n-button size="small" :type="selectedView===view.id?'primary':'tertiary'" @click="applyView(view.id)">{{ view.name }}</n-button><n-popconfirm positive-text="删除视图" negative-text="取消" @positive-click="deleteView(view.id)"><template #trigger><n-button size="small" quaternary type="error" :data-testid="`view-delete-${view.id}`" :aria-label="`删除 ${view.name}`">删除</n-button></template>确定删除已保存视图“{{ view.name }}”？</n-popconfirm></template><n-button secondary @click="saveDialog=true">保存当前筛选</n-button></div></div>
<div class="filter-bar"><n-input data-testid="search-input" v-model:value="filters.q" clearable placeholder="搜索条目"/><n-select data-testid="filter-status" v-model:value="filters.statusId" clearable placeholder="状态" :options="statuses"/><n-select v-model:value="filters.kind" clearable placeholder="类型" :options="[{label:'缺陷',value:'bug'},{label:'任务',value:'task'},{label:'功能',value:'feature'},{label:'用户故事',value:'story'},{label:'维护',value:'chore'},{label:'调研',value:'spike'},{label:'文档',value:'doc'}]"/><n-select v-model:value="filters.priority" clearable placeholder="优先级" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]"/><n-select v-model:value="filters.labelId" clearable placeholder="标签" :options="labels.map(l=>({label:l.name,value:l.id}))"/><n-select v-model:value="filters.sprintId" clearable placeholder="迭代" :options="sprints.map(s=>({label:s.name,value:s.id}))"/><n-select v-model:value="filters.releaseId" clearable placeholder="版本" :options="releases.map(s=>({label:s.name,value:s.id}))"/><n-checkbox v-model:checked="filters.includeArchived">含归档</n-checkbox><n-button data-testid="filter-clear" @click="clearFilters">清空</n-button></div>
<n-alert v-if="loadError" type="error" :title="loadError"><n-button size="small" @click="load">重试读取列表</n-button></n-alert>
<div v-if="selectedKeys.length" data-testid="bulk-bar" class="bulk-bar">
  <strong>已选 {{ selectedKeys.length }} 项</strong>
  <n-select v-model:value="bulkAction" v-model:show="bulkActionDropdownOpen" :options="[{label:'改优先级',value:'set_priority'},{label:'改严重度',value:'set_severity'},{label:'改字段',value:'set_field'},{label:'加标签',value:'add_label'}]"/>
  <n-select v-if="bulkAction==='set_priority'" v-model:value="bulkNumberValue" v-model:show="bulkValueDropdownOpen" :options="[{label:'紧急',value:1},{label:'高',value:2},{label:'中',value:3},{label:'低',value:4},{label:'无',value:0}]"/>
  <n-select v-else-if="bulkAction==='set_severity'" v-model:value="bulkNumberValue" v-model:show="bulkValueDropdownOpen" :options="[1,2,3,4].map(value=>({label:`S${value}`,value}))"/>
  <template v-else-if="bulkAction==='set_field'"><n-select v-model:value="bulkField" v-model:show="bulkFieldDropdownOpen" placeholder="选择字段" :options="fields.map(field=>({label:field.name,value:field.key}))"/><n-select v-if="fields.find(field=>field.key===bulkField)?.type==='select'" v-model:value="bulkTextValue" v-model:show="bulkCustomValueDropdownOpen" placeholder="选择值" :options="(fields.find(field=>field.key===bulkField)?.options??[]).map(value=>({label:value,value}))"/><n-input-number v-else-if="fields.find(field=>field.key===bulkField)?.type==='number'" v-model:value="bulkNumberValue" placeholder="字段值"/><n-input v-else :value="bulkTextValue??''" placeholder="字段值" @update:value="bulkTextValue=$event"/></template>
  <n-input v-else-if="bulkAction==='add_label'" :value="bulkTextValue??''" placeholder="标签名称" @update:value="bulkTextValue=$event"/>
  <n-button data-testid="bulk-preview-button" type="primary" :loading="bulkLoading" :disabled="bulkAction==='set_field'&&!bulkField" @click="previewBulk">预览</n-button>
</div>
<n-data-table :columns="columnsTable" :data="items" :loading="loading" :pagination="{pageSize:50}" :row-key="(row:Item)=>row.key" :checked-row-keys="selectedKeys" @update:checked-row-keys="onSelection" :row-props="(row:Item)=>({ 'data-testid':`row-${row.key}`, onClick:(event:MouseEvent)=>{if(!(event.target as HTMLElement).closest('.n-data-table-td--selection'))openItem(row)} })"/>
<EmptyState v-if="!loading&&!items.length" description="没有符合条件的条目" action-label="清除筛选" @action="clearFilters" /></section>
<n-modal :show="saveDialog" preset="card" title="保存当前筛选" class="create-dialog" @update:show="saveDialog=$event"><n-input v-model:value="viewName" placeholder="视图名称" @keydown.enter="saveView"/><div class="dialog-actions"><n-button @click="saveDialog=false">取消</n-button><n-button data-testid="view-save-button" type="primary" :disabled="!viewName.trim()" @click="saveView">保存</n-button></div></n-modal>
<n-modal data-testid="bulk-preview-dialog" :show="bulkPreviewOpen" preset="card" title="批量变更预览" class="bulk-preview" :mask-closable="false" @update:show="bulkPreviewOpen=$event">
  <p>以下是服务器返回的计划差异，确认后才会写入。</p>
  <EmptyState v-if="!bulkPreviewRows.length" description="没有需要变更的条目" />
  <div v-else class="bulk-preview-table-wrap"><n-data-table data-testid="bulk-preview-table" class="bulk-preview-table" :columns="bulkPreviewColumns" :data="bulkPreviewRows" :row-key="(row: (typeof bulkPreviewRows)[number], index: number)=>`${row.key}-${row.field}-${index}`" :scroll-x="730" /></div>
  <p v-if="bulkPreview?.failures.length" class="bulk-failures">{{ bulkPreview.failures.length }} 项无法处理</p>
  <div class="dialog-actions"><n-button @click="bulkPreviewOpen=false">取消</n-button><n-button data-testid="bulk-apply-button" type="primary" :loading="bulkLoading" :disabled="!bulkPreview?.planned.length" @click="applyBulk">确认执行</n-button></div>
</n-modal>
<ItemDrawer v-model:show="drawer" :project-id="pid" :item="selected" @changed="load"/><CommandPalette :project-id="pid" @refresh="load" @create="createOnBoard"/></main></template>
