<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { api } from "../api";
import GlobalNav from "../components/GlobalNav.vue";
import EmptyState from "../components/EmptyState.vue";
interface Sprint { id: string; name: string; status: string; startDate: string | null; endDate: string | null; itemCount: number; itemPoints?: number; goal?: string | null }
interface Day { date: string; remainingCount: number; remainingPoints: number; idealCount: number; idealPoints: number }
const route = useRoute(); const pid = computed(() => String(route.params.pid));
const sprints = ref<Sprint[]>([]); const selected = ref<string | null>(null); const days = ref<Day[]>([]); const totals = ref<{count:number;points:number;missingEstimate?:number}|null>(null);
const points = ref(false); const error = ref(""); const modal = ref(false); const editing = ref(""); const name = ref(""); const startDate = ref(""); const endDate = ref(""); const goal = ref(""); const carryModal = ref(""); const carryTo = ref("");
const choices = computed(() => sprints.value.filter((s) => s.status === "planned" && s.id !== carryModal.value));
const chart = computed(() => { const values = days.value.map((d) => points.value ? [d.remainingPoints, d.idealPoints] : [d.remainingCount, d.idealCount]); const max = Math.max(1, ...values.flat()); const width=720, height=240, left=56, right=20, pad=28; const line=(index:number)=>values.map((v,i)=>`${i===0?'M':'L'} ${left+(values.length<2?0:i*(width-left-right)/(values.length-1))} ${height-pad-((v[index]??0)/max)*(height-pad*2)}`).join(" "); const yTicks=[0,max/2,max].map((value)=>({value,label:Number.isInteger(value)?String(value):value.toFixed(1),y:height-pad-(value/max)*(height-pad*2)})); return {remaining:line(0),ideal:line(1),width,height,left,yTicks}; });
const url = (suffix="") => `/api/v1/projects/${pid.value}/sprints${suffix}`;
async function load(): Promise<void> { try { sprints.value=(await api.get<{sprints:Sprint[]}>(url())).sprints; } catch (e) { error.value=e instanceof Error?e.message:"读取迭代失败"; } }
function openCreate(sprint?: Sprint): void { editing.value=sprint?.id??""; name.value=sprint?.name??""; startDate.value=sprint?.startDate?.slice(0,10)??""; endDate.value=sprint?.endDate?.slice(0,10)??""; goal.value=sprint?.goal??""; modal.value=true; }
async function save(): Promise<void> { const payload={name:name.value.trim(),startDate:startDate.value||null,endDate:endDate.value||null,goal:goal.value||null}; if(editing.value) await api.patch(url(`/${editing.value}`),payload); else await api.post(url(),payload); modal.value=false; await load(); }
async function start(s: Sprint): Promise<void> { await api.post(url(`/${s.id}/start`)); await load(); }
async function complete(s: Sprint): Promise<void> { await api.post(url(`/${s.id}/complete`),{carryTo:carryTo.value||null}); carryModal.value=""; await load(); if(selected.value===s.id) await expand(s.id); }
function closeCarry(show:boolean): void { if(!show) carryModal.value=""; }
async function expand(id:string): Promise<void> { selected.value=selected.value===id?null:id; days.value=[]; totals.value=null; if(selected.value) { try { const result=await api.get<{days:Day[];totals:{count:number;points:number;missingEstimate?:number}}>(url(`/${id}/burndown`)); days.value=result.days; totals.value=result.totals; error.value=""; } catch(e) { days.value=[]; totals.value=null; error.value=e instanceof Error?e.message:"无法读取燃尽数据"; } } }
onMounted(load);
</script>

<template>
  <main class="app-shell"><header class="topbar"><GlobalNav/><span class="topbar-spacer"/><n-button data-testid="sprint-create-button" type="primary" @click="openCreate()">新建迭代</n-button></header>
    <div class="page-content"><div class="page-title"><div><p class="eyebrow">项目规划</p><h1>迭代</h1><p>管理迭代周期、目标与交付进度</p></div></div>
      <n-alert v-if="error && !selected" type="error" :title="error"/><EmptyState v-if="!sprints.length" description="还没有迭代" />
      <section v-for="s in sprints" :key="s.id" class="m5-row" :data-testid="`sprint-row-${s.name}`"><div class="m5-row-main"><button class="m5-title" @click="expand(s.id)">{{ s.name }}</button><n-tag :type="s.status==='active'?'success':s.status==='completed'?'info':'default'">{{s.status==='active'?'进行中':s.status==='completed'?'已完成':'计划中'}}</n-tag><span>{{s.startDate?.slice(0,10)??'未设开始'}} – {{s.endDate?.slice(0,10)??'未设结束'}}</span><span>{{s.itemCount}} 个成员 · {{s.itemPoints??0}} 点</span><n-button quaternary @click="openCreate(s)">编辑</n-button><n-button v-if="s.status==='planned'" :data-testid="`sprint-start-${s.id}`" @click="start(s)">开始</n-button><n-button v-if="s.status==='active'" type="warning" :data-testid="`sprint-complete-${s.id}`" @click="carryModal=s.id;carryTo=''">完成</n-button></div>
        <div v-if="selected===s.id" class="burndown-panel"><div class="m5-row-main"><h2>燃尽图 · {{s.name}}</h2><span class="topbar-spacer"/><n-button-group><n-button :type="!points?'primary':'default'" @click="points=false">数量</n-button><n-button data-testid="burndown-toggle-points" :type="points?'primary':'default'" @click="points=true">点数</n-button></n-button-group></div>
          <svg v-if="days.length" data-testid="burndown-chart" class="burndown-chart" :viewBox="`0 0 ${chart.width} ${chart.height}`" role="img" aria-label="燃尽图"><path :d="chart.ideal" fill="none" stroke="#98a2b3" stroke-width="3" stroke-dasharray="8 7"/><path :d="chart.remaining" fill="none" stroke="#3f6df6" stroke-width="4"/><text v-for="tick in chart.yTicks" :key="tick.value" data-testid="burndown-y-tick" x="4" :y="tick.y+4" class="chart-label">{{tick.label}}</text><text :x="chart.left" y="18" class="chart-label">剩余 —　理想 - - -</text><text :x="chart.left" :y="chart.height-5" class="chart-label">{{days[0]?.date}}　→　{{days[days.length-1]?.date}}</text></svg>
          <EmptyState v-else :description="error || '暂无燃尽数据；请检查迭代开始和结束日期'" size="small"/><p v-if="totals" class="approximation"><strong>近似口径：按当前迭代成员与时间戳重建，中途移入移出会失真；新增条目会让剩余量上升</strong><span>范围 {{points?totals.points:totals.count}}{{points?' 点':' 条'}}<template v-if="totals.missingEstimate"> · {{totals.missingEstimate}} 条未估点</template></span></p>
        </div>
      </section>
    </div>
    <n-modal v-model:show="modal" preset="card" :title="editing?'编辑迭代':'新建迭代'" class="create-dialog"><n-form><n-form-item label="名称"><n-input v-model:value="name" data-testid="sprint-name-input"/></n-form-item><n-form-item label="开始日期"><n-input v-model:value="startDate" type="date"/></n-form-item><n-form-item label="结束日期"><n-input v-model:value="endDate" type="date"/></n-form-item><n-form-item label="目标"><n-input v-model:value="goal" type="textarea"/></n-form-item><div class="dialog-actions"><n-button @click="modal=false">取消</n-button><n-button type="primary" @click="save">保存</n-button></div></n-form></n-modal>
    <n-modal :show="Boolean(carryModal)" preset="card" title="完成迭代并结转未完成条目" class="create-dialog" @update:show="closeCarry"><n-form-item label="结转目标"><n-select data-testid="sprint-carry-select" v-model:value="carryTo" clearable :options="[{label:'待排期',value:''},...choices.map(s=>({label:s.name,value:s.id}))]"/></n-form-item><div class="dialog-actions"><n-button @click="carryModal=''">取消</n-button><n-button type="primary" @click="complete(sprints.find(s=>s.id===carryModal)!)">完成并结转</n-button></div></n-modal>
  </main>
</template>

<style scoped>
.m5-row{padding:18px 20px;border:1px solid var(--border-color,#e6e8ed);border-radius:12px;margin:12px 0;background:var(--card-color,#fff)}.m5-row-main{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.m5-title{font:600 16px inherit;border:0;background:none;color:inherit;cursor:pointer}.burndown-panel{border-top:1px solid #e8eaf0;margin-top:16px;padding-top:16px}.burndown-chart{width:100%;max-height:340px;margin:12px 0}.chart-label{font-size:11px;fill:#667085}.approximation{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 16px;background:#fff4d6;color:#6f4d00;border-radius:8px}.page-content{max-width:1100px;margin:auto;padding:28px}
</style>
