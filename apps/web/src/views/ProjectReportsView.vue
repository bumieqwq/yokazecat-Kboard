<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import type { DataTableColumns } from "naive-ui";
import { useRoute } from "vue-router";
import { api } from "../api";
import EmptyState from "../components/EmptyState.vue";
interface Velocity {sprintId:string;committedCount:number;committedPoints:number;completedCount:number;completedPoints:number;carriedCount:number;missingEstimate:number}
interface Throughput {week:string;completedCount:number;completedPoints:number;missingEstimate:number}
interface Distribution {name:string;count:number;points:number;missingEstimate:number}
const route=useRoute();const pid=computed(()=>String(route.params.pid));const velocity=ref<Velocity[]>([]);const throughput=ref<Throughput[]>([]);const byKind=ref<Distribution[]>([]);const byPriority=ref<Distribution[]>([]);const bySeverity=ref<Distribution[]>([]);const missing=ref(0);const names=ref<Record<string,string>>({});const error=ref("");
const kindLabels:Record<string,string>={task:"任务",bug:"缺陷",feature:"功能",story:"用户故事",chore:"维护",spike:"调研",doc:"文档"};
const priorityLabels:Record<string,string>={"0":"无","1":"紧急","2":"高","3":"中","4":"低"};
const distributionLabel=(group:string,name:string)=>group==="按类型"?(kindLabels[name]??name):group==="按优先级"?(priorityLabels[name]??name):name==="none"||name==="null"?"无":`S${name}`;
const velocityColumns:DataTableColumns<Velocity>=[{title:"迭代",key:"sprintId",width:180,render:r=>names.value[r.sprintId]??r.sprintId},{title:"承诺数量",key:"committedCount",width:120},{title:"承诺点数",key:"committedPoints",width:120},{title:"完成数量",key:"completedCount",width:120},{title:"完成点数",key:"completedPoints",width:120},{title:"结转数量",key:"carriedCount",width:120}];
const throughputColumns:DataTableColumns<Throughput>=[{title:"周（起始日）",key:"week",width:180},{title:"完成数量",key:"completedCount",width:130},{title:"完成点数",key:"completedPoints",width:130},{title:"未估点",key:"missingEstimate",width:120}];
const distributionColumns:DataTableColumns<Distribution>=[{title:"类别",key:"name",width:150,render:r=>distributionLabel("",r.name)},{title:"数量",key:"count",width:100},{title:"点数",key:"points",width:100}];
onMounted(async()=>{const base=`/api/v1/projects/${pid.value}`;try{const [v,t,d,s]=await Promise.all([api.get<{sprints:Velocity[]}>(`${base}/reports/velocity`),api.get<{points:Throughput[]}>(`${base}/reports/throughput?from=2020-01-01&to=2099-12-31`),api.get<{byKind:Distribution[];byPriority:Distribution[];bySeverity:Distribution[];missingEstimate:number}>(`${base}/reports/distribution`),api.get<{sprints:Array<{id:string;name:string}>}>(`${base}/sprints`)]);velocity.value=v.sprints;throughput.value=t.points;byKind.value=d.byKind;byPriority.value=d.byPriority;bySeverity.value=d.bySeverity;missing.value=d.missingEstimate;names.value=Object.fromEntries(s.sprints.map(x=>[x.id,x.name]));}catch(e){error.value=e instanceof Error?e.message:'读取报表失败';}});
</script>
<template><main class="app-shell"><div class="page-content"><div class="page-title"><div><p class="eyebrow">交付度量</p><h1>项目报表</h1><p>迭代速度、每周吞吐与条目分布</p></div></div><n-alert v-if="error" type="error" :title="error"/><n-alert v-if="missing" type="warning" :title="`${missing} 条条目没有估点，点数口径按 0 计算`" data-testid="missing-estimate"/>
<h2>迭代速度</h2><EmptyState v-if="!velocity.length" description="暂无已完成迭代"/><div v-else class="table-scroll"><n-data-table data-testid="report-velocity" :columns="velocityColumns" :data="velocity" :row-key="(r:Velocity)=>r.sprintId" :scroll-x="780"/></div>
<h2>每周吞吐</h2><EmptyState v-if="!throughput.length" description="所选范围内暂无已完成条目"/><div v-else class="table-scroll"><n-data-table data-testid="report-throughput" :columns="throughputColumns" :data="throughput" :row-key="(r:Throughput)=>r.week" :scroll-x="600"/></div>
<div class="distribution-grid"><section v-for="group in [{title:'按类型',rows:byKind},{title:'按优先级',rows:byPriority},{title:'按严重度',rows:bySeverity}]" :key="group.title"><h2>{{group.title}}</h2><EmptyState v-if="!group.rows.length" description="暂无分布数据"/><div v-else class="table-scroll"><n-data-table :columns="[{...distributionColumns[0],render:(r:Distribution)=>distributionLabel(group.title,r.name)},...distributionColumns.slice(1)]" :data="group.rows" :row-key="(r:Distribution)=>r.name" :scroll-x="350"/></div></section></div></div></main></template>
<style scoped>.page-content{max-width:1180px;margin:auto;padding:28px}.page-content h2{margin:26px 0 12px}.distribution-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}@media(max-width:800px){.distribution-grid{grid-template-columns:1fr}}</style>
