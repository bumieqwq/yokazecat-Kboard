import type {
  AgentChangeDto,
  AutomationRuleDto,
  ChecklistEntryDto,
  CommentDto,
  CustomFieldDto,
  DocCategory,
  ItemKind,
  ItemTemplateDto,
  LabelDto,
  McpAuditEntryDto,
  MilestoneDto,
  NotificationDto,
  Priority,
  ProjectDto,
  ProjectModuleDto,
  RecurringRuleDto,
  ReleaseDto,
  RoadmapAutoRule,
  RoadmapConfig,
  RoadmapType,
  SavedViewDto,
  SprintDto,
  StatusCategory,
  WorkspaceLinkDto,
} from "@kboard/shared";

export interface DemoStatus {
  id: string;
  name: string;
  category: StatusCategory;
  color: string;
  position: number;
  wipLimit: number | null;
  isDefault: boolean;
}

export interface DemoRelation {
  id: string;
  kind: "blocks" | "relates_to" | "duplicates";
  sourceKey: string;
  targetKey: string;
  note: string;
  createdAt: string;
}

export interface DemoItem {
  id: string;
  key: string;
  title: string;
  kind: ItemKind;
  statusId: string;
  priority: Priority;
  severity: number | null;
  body: string;
  rank: number;
  version: number;
  estimatePts: number | null;
  moduleId: string | null;
  sprintId: string | null;
  releaseId: string | null;
  parentKey: string | null;
  labelIds: string[];
  startDate: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  modifiedByAgent: boolean;
  lastAgentActor: string | null;
  recurringRuleId: string | null;
  customFieldValues: Record<string, string>;
  comments: CommentDto[];
  checklist: ChecklistEntryDto[];
}

export interface DemoRoadmap {
  id: string;
  name: string;
  type: RoadmapType;
  category: string;
  description: string;
  config: RoadmapConfig;
  autoRule: RoadmapAutoRule | null;
  rank: number;
  manualKeys: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DemoDoc {
  id: string;
  title: string;
  category: DocCategory;
  moduleId: string | null;
  body: string;
  pinned: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface DemoProjectData {
  project: ProjectDto;
  nextSeq: number;
  statuses: DemoStatus[];
  labels: LabelDto[];
  modules: ProjectModuleDto[];
  sprints: SprintDto[];
  releases: ReleaseDto[];
  milestones: MilestoneDto[];
  items: DemoItem[];
  relations: DemoRelation[];
  roadmaps: DemoRoadmap[];
  docs: DemoDoc[];
  views: SavedViewDto[];
  fields: CustomFieldDto[];
  templates: ItemTemplateDto[];
  automation: AutomationRuleDto[];
  recurring: RecurringRuleDto[];
}

export interface DemoState {
  projects: Record<string, DemoProjectData>;
  workspaceLinks: WorkspaceLinkDto[];
  notifications: NotificationDto[];
  agentChanges: AgentChangeDto[];
  mcpAudit: McpAuditEntryDto[];
}

export function isoDay(offsetDays: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function isoTime(offsetHours: number): string {
  return new Date(Date.now() + offsetHours * 3_600_000).toISOString();
}

export function defaultStatuses(): DemoStatus[] {
  return [
    { id: "backlog", name: "待排期", category: "backlog", color: "#94A3B8", position: 0, wipLimit: null, isDefault: true },
    { id: "unstarted", name: "待处理", category: "unstarted", color: "#3B82F6", position: 1, wipLimit: null, isDefault: false },
    { id: "started", name: "进行中", category: "started", color: "#F59E0B", position: 2, wipLimit: 5, isDefault: false },
    { id: "completed", name: "已完成", category: "completed", color: "#10B981", position: 3, wipLimit: null, isDefault: false },
  ];
}

export function createDemoSeed(): DemoState {
  const nowIso = isoTime(0);
  const sfId = "p_demo_starforge";
  const nbId = "p_demo_nebula";

  const sfProject: DemoProjectData = {
    project: {
      id: sfId,
      path: "/demo/starforge",
      name: "星际探索引擎（StarForge）",
      keyPrefix: "SF",
      color: "#39C5BB",
      state: "active",
      createdAt: isoTime(-240),
      lastOpenedAt: nowIso,
    },
    nextSeq: 13,
    statuses: defaultStatuses(),
    labels: [
      { id: "lbl_sf_perf", name: "性能优化", color: "#F59E0B" },
      { id: "lbl_sf_3d", name: "图形渲染", color: "#8B5CF6" },
      { id: "lbl_sf_api", name: "核心接口", color: "#06B6D4" },
      { id: "lbl_sf_ux", name: "交互体验", color: "#10B981" },
    ],
    modules: [
      { id: "mod_sf_core", parentId: null, name: "渲染与物理引擎", description: "核心图形管线与资源调度", rank: "a", directItemCount: 3, totalItemCount: 5, createdAt: isoTime(-200), updatedAt: nowIso },
      { id: "mod_sf_shader", parentId: "mod_sf_core", name: "着色器管线", description: "WGSL 热重载与深度缓冲", rank: "b", directItemCount: 2, totalItemCount: 2, createdAt: isoTime(-190), updatedAt: nowIso },
      { id: "mod_sf_net", parentId: null, name: "联机与状态同步", description: "帧同步预测与断线续传", rank: "c", directItemCount: 3, totalItemCount: 3, createdAt: isoTime(-180), updatedAt: nowIso },
      { id: "mod_sf_tool", parentId: null, name: "编辑器与工作流", description: "场景树、曲线轴与插件沙箱", rank: "d", directItemCount: 3, totalItemCount: 3, createdAt: isoTime(-170), updatedAt: nowIso },
    ],
    sprints: [
      { id: "sp_sf_1", name: "Sprint 1 · 渲染管线地基", goal: "完成 WebGPU 管线抽象与基础场景图", status: "completed", startDate: isoDay(-18), endDate: isoDay(-5), itemCount: 3, itemPoints: 18 },
      { id: "sp_sf_2", name: "Sprint 2 · 实时联机与星图交互", goal: "落地帧同步预测、全息编辑器与性能基准测试", status: "active", startDate: isoDay(-4), endDate: isoDay(10), itemCount: 7, itemPoints: 32 },
    ],
    releases: [
      { id: "rel_sf_1", name: "v1.0.0", status: "released", targetDate: isoDay(-5), releasedAt: isoTime(-110), itemCount: 3 },
      { id: "rel_sf_2", name: "v1.1.0", status: "planned", targetDate: isoDay(12), releasedAt: null, itemCount: 8 },
    ],
    milestones: [
      { id: "ms_sf_1", name: "v1.0 渲染内核冻结", dueDate: isoDay(-5), releaseId: "rel_sf_1", status: "reached" },
      { id: "ms_sf_2", name: "v1.1 Beta 联机封板", dueDate: isoDay(10), releaseId: "rel_sf_2", status: "planned" },
    ],
    items: [
      {
        id: "it_sf_1", key: "SF-1", title: "建立 WebGPU 渲染管线抽象与帧预算监控", kind: "feature", statusId: "completed", priority: 1, severity: null,
        body: "## 目标\n统一桌面与浏览器端渲染命令编码器，输出每帧 GPU 耗时。\n\n关联文档：见 ADR-01。", rank: 100, version: 3, estimatePts: 8,
        moduleId: "mod_sf_core", sprintId: "sp_sf_1", releaseId: "rel_sf_1", parentKey: null, labelIds: ["lbl_sf_3d", "lbl_sf_perf"],
        startDate: isoDay(-16), dueDate: isoDay(-9), createdAt: isoTime(-380), updatedAt: isoTime(-200), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: { env: "桌面/Web" },
        comments: [{ id: "cm_1", body: "已完成帧预算 HUD 接入，60fps 稳定运行。", createdAt: isoTime(-210), updatedAt: isoTime(-210) }],
        checklist: [
          { id: "ck_1", content: "封装 CommandEncoder 接口", done: true, position: 0 },
          { id: "ck_2", content: "接入每帧耗时统计", done: true, position: 1 },
        ],
      },
      {
        id: "it_sf_2", key: "SF-2", title: "实现 PBR 材质着色器热重载与编译缓存", kind: "feature", statusId: "completed", priority: 1, severity: null,
        body: "支持开发期修改 WGSL 后 200ms 内无闪烁热替换；依赖 #SF-1。", rank: 200, version: 2, estimatePts: 5,
        moduleId: "mod_sf_shader", sprintId: "sp_sf_1", releaseId: "rel_sf_1", parentKey: null, labelIds: ["lbl_sf_3d"],
        startDate: isoDay(-12), dueDate: isoDay(-6), createdAt: isoTime(-300), updatedAt: isoTime(-140), archivedAt: null,
        modifiedByAgent: true, lastAgentActor: "claude-coder", recurringRuleId: null, customFieldValues: { env: "开发期" },
        comments: [], checklist: [],
      },
      {
        id: "it_sf_3", key: "SF-3", title: "搭建状态快照压缩与增量帧同步协议", kind: "feature", statusId: "started", priority: 1, severity: null,
        body: "## 方案\n采用二进制 Delta 编码，目标带宽 < 24 KB/s。\n\n子任务拆解：#SF-4 与 #SF-5。", rank: 100, version: 4, estimatePts: 8,
        moduleId: "mod_sf_net", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_api", "lbl_sf_perf"],
        startDate: isoDay(-3), dueDate: isoDay(3), createdAt: isoTime(-90), updatedAt: isoTime(-2), archivedAt: null,
        modifiedByAgent: true, lastAgentActor: "mcp-architect", recurringRuleId: null, customFieldValues: { env: "联机服务" },
        comments: [{ id: "cm_2", body: "首版二进制编码已压测通过，正在接入客户端回滚预测。", createdAt: isoTime(-4), updatedAt: isoTime(-4) }],
        checklist: [
          { id: "ck_3", content: "定义帧头与序列号结构", done: true, position: 0 },
          { id: "ck_4", content: "完成弱网 150ms 抖动回放验证", done: false, position: 1 },
        ],
      },
      {
        id: "it_sf_4", key: "SF-4", title: "客户端输入预测与位置平滑插值", kind: "task", statusId: "completed", priority: 2, severity: null,
        body: "作为 #SF-3 的子任务，消除 80ms RTT 下的角色瞬移感。", rank: 300, version: 2, estimatePts: 3,
        moduleId: "mod_sf_net", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: "SF-3", labelIds: ["lbl_sf_ux"],
        startDate: isoDay(-3), dueDate: isoDay(-1), createdAt: isoTime(-80), updatedAt: isoTime(-18), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_5", key: "SF-5", title: "断线重连状态补齐与丢包重传缓冲", kind: "task", statusId: "started", priority: 1, severity: null,
        body: "作为 #SF-3 的子任务，确保 5 秒内短断网无缝续传。", rank: 200, version: 2, estimatePts: 5,
        moduleId: "mod_sf_net", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: "SF-3", labelIds: ["lbl_sf_api"],
        startDate: isoDay(-1), dueDate: isoDay(2), createdAt: isoTime(-72), updatedAt: isoTime(-5), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_6", key: "SF-6", title: "修复高倍率缩放下星云粒子混合闪烁缺陷", kind: "bug", statusId: "started", priority: 1, severity: 1,
        body: "在 4K 屏下缩放超过 300% 时深度缓冲精度抖动，需要切换反向 Z 缓冲。", rank: 300, version: 2, estimatePts: 3,
        moduleId: "mod_sf_shader", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_3d"],
        startDate: isoDay(-1), dueDate: isoDay(0), createdAt: isoTime(-20), updatedAt: isoTime(-1), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_7", key: "SF-7", title: "场景大纲支持多级折叠与拖拽重排层级", kind: "feature", statusId: "unstarted", priority: 2, severity: null,
        body: "编辑器左侧场景树对齐多级模块交互体验，支持批量多选与快捷键定位。", rank: 100, version: 1, estimatePts: 5,
        moduleId: "mod_sf_tool", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_ux"],
        startDate: isoDay(1), dueDate: isoDay(5), createdAt: isoTime(-60), updatedAt: isoTime(-30), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_8", key: "SF-8", title: "实现关键帧时间轴曲线编辑器与吸附刻度", kind: "feature", statusId: "unstarted", priority: 2, severity: null,
        body: "支持贝塞尔缓动曲线微调、滚轮缩放时间精度与网格吸附。", rank: 200, version: 1, estimatePts: 5,
        moduleId: "mod_sf_tool", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_ux", "lbl_sf_3d"],
        startDate: isoDay(3), dueDate: isoDay(8), createdAt: isoTime(-50), updatedAt: isoTime(-25), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_9", key: "SF-9", title: "修复资源包热卸载后显存纹理未释放泄漏", kind: "bug", statusId: "unstarted", priority: 1, severity: 2,
        body: "连续切换 10 次星系场景后 GPU 显存增长 420MB，需补齐 destroy 生命周期钩子。", rank: 300, version: 1, estimatePts: 3,
        moduleId: "mod_sf_core", sprintId: "sp_sf_2", releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_perf"],
        startDate: isoDay(0), dueDate: isoDay(2), createdAt: isoTime(-15), updatedAt: isoTime(-6), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_10", key: "SF-10", title: "每周渲染性能基准回归与帧率报告生成", kind: "chore", statusId: "backlog", priority: 3, severity: null,
        body: "周期性任务：每周一自动跑 3 个压力场景并归档 P95 帧时间。", rank: 100, version: 1, estimatePts: 2,
        moduleId: "mod_sf_core", sprintId: null, releaseId: "rel_sf_2", parentKey: null, labelIds: ["lbl_sf_perf"],
        startDate: isoDay(4), dueDate: isoDay(9), createdAt: isoTime(-40), updatedAt: isoTime(-40), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: "rec_sf_1", customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_11", key: "SF-11", title: "评估空间音频混响与多普勒效应模块接入", kind: "spike", statusId: "backlog", priority: 3, severity: null,
        body: "调研 Web Audio API HRTF 3D 声场开销，输出技术选型结论。", rank: 200, version: 1, estimatePts: 3,
        moduleId: "mod_sf_core", sprintId: null, releaseId: null, parentKey: null, labelIds: [],
        startDate: isoDay(6), dueDate: isoDay(11), createdAt: isoTime(-35), updatedAt: isoTime(-35), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_sf_12", key: "SF-12", title: "补齐插件热插拔沙箱与安全权限声明", kind: "feature", statusId: "completed", priority: 2, severity: null,
        body: "为第三方可视化插件提供独立权限清单与失败隔离降级。", rank: 400, version: 2, estimatePts: 5,
        moduleId: "mod_sf_tool", sprintId: "sp_sf_1", releaseId: "rel_sf_1", parentKey: null, labelIds: ["lbl_sf_api"],
        startDate: isoDay(-15), dueDate: isoDay(-7), createdAt: isoTime(-340), updatedAt: isoTime(-160), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
    ],
    relations: [
      { id: "rel_e_1", kind: "blocks", sourceKey: "SF-1", targetKey: "SF-2", note: "着色器管线依赖渲染内核抽象", createdAt: isoTime(-300) },
      { id: "rel_e_2", kind: "blocks", sourceKey: "SF-2", targetKey: "SF-6", note: "粒子修复基于新着色器管线", createdAt: isoTime(-20) },
      { id: "rel_e_3", kind: "blocks", sourceKey: "SF-3", targetKey: "SF-8", note: "时间轴回放依赖帧快照结构", createdAt: isoTime(-40) },
      { id: "rel_e_4", kind: "relates_to", sourceKey: "SF-7", targetKey: "SF-12", note: "场景树插件扩展点", createdAt: isoTime(-50) },
    ],
    roadmaps: [
      {
        id: "rm_sf_board",
        name: "Sprint 2 迭代执行看板",
        type: "board",
        category: "迭代执行",
        description: "实时跟踪 StarForge 当前迭代所有开发与缺陷修复任务",
        config: { groupBy: "status", defaultView: "board" },
        autoRule: { enabled: true, includeChildModules: true, sprintId: "sp_sf_2" },
        rank: 1,
        manualKeys: ["SF-10", "SF-11"],
        createdAt: isoTime(-100),
        updatedAt: nowIso,
      },
      {
        id: "rm_sf_timeline",
        name: "Q1 渲染与联机演进时间线",
        type: "timeline",
        category: "版本规划",
        description: "按时间轴统筹 v1.0 到 v1.1 的核心排期、里程碑与阻塞依赖",
        config: { zoom: "week", showMilestones: true, showBlockers: true },
        autoRule: { enabled: true, includeChildModules: true, priorities: [0, 1, 2, 3, 4] },
        rank: 2,
        manualKeys: [],
        createdAt: isoTime(-120),
        updatedAt: nowIso,
      },
    ],
    docs: [
      {
        id: "doc_sf_1",
        title: "ADR-01 · 为什么选择 WebGPU + 反向 Z 缓冲管线",
        category: "adr",
        moduleId: "mod_sf_core",
        pinned: true,
        version: 2,
        createdAt: isoTime(-240),
        updatedAt: isoTime(-24),
        archivedAt: null,
        body: "# ADR-01 · 渲染管线架构决策\n\n## 背景\n在超大规模星图场景下，传统深度缓冲在高倍率缩放时存在明显的 Z-Fighting 问题（见 #SF-6）。\n\n## 决策\n1. 在 #SF-1 中统一抽象 CommandEncoder，原生面向 WebGPU；\n2. 在 #SF-2 中引入着色器热重载与编译缓存，将迭代编译耗时压到 200ms 以内。\n\n## 收益\n- 4K 分辨率下稳定 60fps；\n- 显存占用与泄漏可通过 #SF-9 闭环监控。\n",
      },
      {
        id: "doc_sf_2",
        title: "联机帧同步与弱网回滚协议规范",
        category: "spec",
        moduleId: "mod_sf_net",
        pinned: false,
        version: 1,
        createdAt: isoTime(-80),
        updatedAt: isoTime(-10),
        archivedAt: null,
        body: "# 帧同步协议设计\n\n- 主任务：#SF-3\n- 客户端预测插值：#SF-4\n- 断线重连续传：#SF-5\n\n> 在线演示提示：你可以直接编辑并保存本篇文档，内容会保存在浏览器本地存储中。\n",
      },
      {
        id: "doc_sf_3",
        title: "Sprint 1 交付复盘与帧率基准报告",
        category: "retro",
        moduleId: "mod_sf_tool",
        pinned: false,
        version: 1,
        createdAt: isoTime(-110),
        updatedAt: isoTime(-110),
        archivedAt: null,
        body: "# Sprint 1 复盘\n\n- 按期交付 #SF-1、#SF-2 与 #SF-12；\n- 后续性能回归已沉淀为周期任务 #SF-10。\n",
      },
    ],
    views: [
      { id: "vw_sf_1", name: "高优进行中", query: { statusId: "started", priority: 1 } },
    ],
    fields: [
      { id: "fld_sf_env", key: "env", name: "运行环境", type: "select", options: ["桌面/Web", "联机服务", "开发期"], required: false, position: 0 },
    ],
    templates: [
      { id: "tpl_sf_bug", name: "渲染缺陷模板", kind: "bug", titlePattern: "【渲染】", body: "## 复现步骤\n1. \n\n## 预期表现\n", fieldValues: { env: "桌面/Web" }, labelNames: ["图形渲染"] },
    ],
    automation: [
      { id: "aut_sf_1", name: "进入进行中自动打标", enabled: true, position: 0, trigger: "status_changed", condition: { all: [{ field: "statusId", op: "eq", value: "started" }] }, actions: [{ type: "add_label", label: "进行中跟踪" }] },
    ],
    recurring: [
      {
        id: "rec_sf_1", name: "每周渲染性能基准回归", enabled: true, frequency: "weekly", intervalValue: 1,
        dayOfWeek: 1, dayOfMonth: null, nextRunAt: isoDay(5), lastRunAt: isoTime(-140),
        sourceItemId: "it_sf_10", sourceItemKey: "SF-10", titleTemplate: "每周渲染性能基准回归与帧率报告生成",
        kind: "chore", priority: 3, body: "每周一自动跑 3 个压力场景", statusId: "backlog",
        checklist: [], createdAt: isoTime(-200), updatedAt: nowIso,
      },
    ],
  };

  const nbProject: DemoProjectData = {
    project: {
      id: nbId,
      path: "/demo/nebula-ui",
      name: "前端组件库（Nebula UI）",
      keyPrefix: "NB",
      color: "#6366F1",
      state: "active",
      createdAt: isoTime(-200),
      lastOpenedAt: isoTime(-2),
    },
    nextSeq: 7,
    statuses: defaultStatuses(),
    labels: [
      { id: "lbl_nb_a11y", name: "无障碍", color: "#10B981" },
      { id: "lbl_nb_theme", name: "暗色主题", color: "#6366F1" },
      { id: "lbl_nb_table", name: "数据表格", color: "#F59E0B" },
    ],
    modules: [
      { id: "mod_nb_core", parentId: null, name: "基础交互组件", description: "按钮、菜单、无障碍与主题令牌", rank: "a", directItemCount: 4, totalItemCount: 4, createdAt: isoTime(-180), updatedAt: nowIso },
      { id: "mod_nb_data", parentId: null, name: "数据展示与图表", description: "数据表格与虚拟滚动", rank: "b", directItemCount: 2, totalItemCount: 2, createdAt: isoTime(-160), updatedAt: nowIso },
    ],
    sprints: [
      { id: "sp_nb_1", name: "Sprint 1 · 表格与主题打磨", goal: "统一暗色对比度与虚拟滚动表格体验", status: "active", startDate: isoDay(-5), endDate: isoDay(9), itemCount: 6, itemPoints: 22 },
    ],
    releases: [
      { id: "rel_nb_1", name: "v2.0.0", status: "planned", targetDate: isoDay(10), releasedAt: null, itemCount: 6 },
    ],
    milestones: [
      { id: "ms_nb_1", name: "Nebula v2.0 RC", dueDate: isoDay(9), releaseId: "rel_nb_1", status: "planned" },
    ],
    items: [
      {
        id: "it_nb_1", key: "NB-1", title: "统一暗色主题对比度令牌（WCAG AA 达标）", kind: "feature", statusId: "completed", priority: 1, severity: null,
        body: "校准全部次级文本、卡片边框与悬停态对比度至 >= 4.5:1。", rank: 100, version: 2, estimatePts: 5,
        moduleId: "mod_nb_core", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_theme", "lbl_nb_a11y"],
        startDate: isoDay(-5), dueDate: isoDay(-2), createdAt: isoTime(-120), updatedAt: isoTime(-48), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_nb_2", key: "NB-2", title: "修复数据表格固定列在 Safari 下的阴影错位", kind: "bug", statusId: "started", priority: 1, severity: 1,
        body: "横向滚动后右侧固定操作列阴影层偏移 1px，影响高频业务表。", rank: 100, version: 1, estimatePts: 3,
        moduleId: "mod_nb_data", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_table"],
        startDate: isoDay(-1), dueDate: isoDay(0), createdAt: isoTime(-28), updatedAt: isoTime(-3), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_nb_3", key: "NB-3", title: "修复下拉菜单在窄屏视口底部被裁切问题", kind: "bug", statusId: "unstarted", priority: 2, severity: 2,
        body: "当触发按钮位于视口最底 120px 时应自动向上翻转展开。", rank: 100, version: 1, estimatePts: 3,
        moduleId: "mod_nb_core", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_a11y"],
        startDate: isoDay(0), dueDate: isoDay(2), createdAt: isoTime(-18), updatedAt: isoTime(-8), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_nb_4", key: "NB-4", title: "支持分栏拖拽组件双击恢复默认比例", kind: "feature", statusId: "unstarted", priority: 2, severity: null,
        body: "提升宽屏工作台排版效率，并与 #NB-1 主题令牌保持一致。", rank: 200, version: 1, estimatePts: 3,
        moduleId: "mod_nb_core", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_theme"],
        startDate: isoDay(2), dueDate: isoDay(6), createdAt: isoTime(-50), updatedAt: isoTime(-20), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_nb_5", key: "NB-5", title: "虚拟滚动列表支持动态行高预估与锚点跳转", kind: "feature", statusId: "backlog", priority: 2, severity: null,
        body: "万级数据条目下保持 60fps 流畅滚动。", rank: 100, version: 1, estimatePts: 5,
        moduleId: "mod_nb_data", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_table"],
        startDate: isoDay(4), dueDate: isoDay(9), createdAt: isoTime(-40), updatedAt: isoTime(-40), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
      {
        id: "it_nb_6", key: "NB-6", title: "补齐键盘焦点环与全站快捷键无障碍校验", kind: "task", statusId: "completed", priority: 2, severity: null,
        body: "全组件通过 Tab 焦点顺序与 aria-label 自动化审计。", rank: 200, version: 1, estimatePts: 3,
        moduleId: "mod_nb_core", sprintId: "sp_nb_1", releaseId: "rel_nb_1", parentKey: null, labelIds: ["lbl_nb_a11y"],
        startDate: isoDay(-4), dueDate: isoDay(-1), createdAt: isoTime(-100), updatedAt: isoTime(-24), archivedAt: null,
        modifiedByAgent: false, lastAgentActor: null, recurringRuleId: null, customFieldValues: {}, comments: [], checklist: [],
      },
    ],
    relations: [
      { id: "rel_nb_1", kind: "blocks", sourceKey: "NB-1", targetKey: "NB-4", note: "分栏组件依赖暗色令牌", createdAt: isoTime(-50) },
    ],
    roadmaps: [
      {
        id: "rm_nb_board",
        name: "Nebula v2.0 迭代看板",
        type: "board",
        category: "迭代执行",
        description: "跟踪 Nebula UI v2.0 组件打磨与缺陷修复",
        config: { groupBy: "status", defaultView: "board" },
        autoRule: { enabled: true, includeChildModules: true, priorities: [0, 1, 2, 3, 4] },
        rank: 1,
        manualKeys: [],
        createdAt: isoTime(-100),
        updatedAt: nowIso,
      },
    ],
    docs: [
      {
        id: "doc_nb_1",
        title: "Nebula UI 暗色语义设计令牌手册",
        category: "spec",
        moduleId: "mod_nb_core",
        pinned: true,
        version: 1,
        createdAt: isoTime(-120),
        updatedAt: isoTime(-48),
        archivedAt: null,
        body: "# 暗色语义令牌\n\n已完成 #NB-1 对比度校准与 #NB-6 焦点环无障碍校验。\n",
      },
    ],
    views: [],
    fields: [],
    templates: [],
    automation: [],
    recurring: [],
  };

  return {
    projects: {
      [sfId]: sfProject,
      [nbId]: nbProject,
    },
    workspaceLinks: [
      {
        id: "wl_demo_1",
        sourceType: "item",
        sourceProjectId: nbId,
        sourceItemKey: "NB-2",
        targetType: "item",
        targetProjectId: sfId,
        targetItemKey: "SF-7",
        kind: "relates_to",
        note: "编辑器面板表格样式联动",
        createdAt: isoTime(-24),
      },
    ],
    notifications: [
      {
        id: "ntf_demo_1",
        category: "due_soon",
        severity: "warning",
        projectId: sfId,
        projectName: sfProject.project.name,
        itemKey: "SF-6",
        title: "SF-6 今日到期：修复高倍率缩放下星云粒子混合闪烁缺陷",
        body: "高优 S1 缺陷距离解决截止时间不足 6 小时，请优先处理。",
        readAt: null,
        createdAt: isoTime(-1),
      },
      {
        id: "ntf_demo_2",
        category: "agent",
        severity: "info",
        projectId: sfId,
        projectName: sfProject.project.name,
        itemKey: "SF-3",
        title: "Agent（mcp-architect）更新了 SF-3 描述与子任务拆解",
        body: "可在 MCP 设置页的「Agent 变更审阅」抽屉中查看差异或一键回滚。",
        readAt: null,
        createdAt: isoTime(-3),
      },
    ],
    agentChanges: [
      {
        id: "chg_demo_1",
        projectId: sfId,
        projectName: sfProject.project.name,
        itemId: "it_sf_3",
        itemKey: "SF-3",
        itemTitle: "搭建状态快照压缩与增量帧同步协议",
        actorId: "mcp-architect",
        verb: "item.updated",
        before: { title: "搭建状态快照压缩协议", priority: 2, statusId: "unstarted", body: "", dueDate: null, sprintId: "sp_sf_2", releaseId: "rel_sf_2" },
        after: { title: "搭建状态快照压缩与增量帧同步协议", priority: 1, statusId: "started", body: "采用二进制 Delta 编码", dueDate: isoDay(3), sprintId: "sp_sf_2", releaseId: "rel_sf_2" },
        rolledBackAt: null,
        createdAt: isoTime(-3),
      },
    ],
    mcpAudit: [
      { id: "aud_1", tokenId: "tok_demo", tokenName: "Demo Agent", tool: "kb_roadmap", action: "get", projectId: sfId, projectName: sfProject.project.name, target: "rm_sf_board", ok: true, errorCode: null, durationMs: 14, params: "{}", createdAt: isoTime(-1) },
      { id: "aud_2", tokenId: "tok_demo", tokenName: "Demo Agent", tool: "kb_item", action: "update", projectId: sfId, projectName: sfProject.project.name, target: "SF-3", ok: true, errorCode: null, durationMs: 22, params: "{}", createdAt: isoTime(-3) },
      { id: "aud_3", tokenId: "tok_demo", tokenName: "Demo Agent", tool: "kb_graph", action: "query", projectId: sfId, projectName: sfProject.project.name, target: "workspace", ok: true, errorCode: null, durationMs: 18, params: "{}", createdAt: isoTime(-6) },
    ],
  };
}
