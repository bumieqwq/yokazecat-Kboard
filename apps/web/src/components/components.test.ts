import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import ItemCard from "./ItemCard.vue";
import BoardColumn from "./BoardColumn.vue";
import CreateItemDialog from "./CreateItemDialog.vue";
import { mapProblem } from "../api/client";
import { kbApi } from "../api";
import { useProjects } from "../composables/useProjects";

const item = { id: "1", seq: 1, key: "KB-1", kind: "bug" as const, title: "失败重试", body: "", statusId: "started", priority: 2 as const, dueDate: null, rank: "a", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01", closedAt: null, severity: 2, slaResponseDue: null, slaResolveDue: null, firstResponseAt: null, sprintId: null, releaseId: null };
const column = { id: "started", name: "进行中", category: "started" as const, color: "#39C5BB", position: 1, wipLimit: null, isDefault: false, count: 1, items: [item] };
const globalStubs = { KbIcon: true, "n-badge": { template: "<span><slot /></span>" }, "n-scrollbar": { template: "<div><slot /></div>" }, "n-checkbox": { template: "<input type='checkbox' />" }, "n-dropdown": { template: "<div><slot /></div>" }, "n-alert": { template: "<div><slot /></div>" }, "n-grid": { template: "<div><slot /></div>" }, "n-grid-item": { template: "<div><slot /></div>" }, "n-divider": { template: "<hr />" }, "n-card": { template: "<div><header><slot name='header' /><slot name='header-extra' /></header><slot /></div>" }, "n-text": { template: "<span><slot /></span>" }, "n-ellipsis": { template: "<span><slot /></span>" }, "n-flex": { template: "<div><slot /></div>" }, "n-space": { template: "<div><slot /></div>" }, "n-h3": { template: "<h3><slot /></h3>" }, "n-layout-content": { template: "<div><slot /></div>" }, "n-tag": { template: "<span><slot /></span>" }, "n-p": { template: "<p><slot /></p>" }, "n-button": { template: "<button @click='$emit(\"click\", $event)'><slot /></button>", emits: ["click"] }, "n-tooltip": { template: "<div><slot name='trigger' /><slot /></div>" }, "n-empty": { template: "<div><slot /><slot name='extra' /></div>" }, "n-modal": { template: "<div><slot /></div>" }, "n-form": { template: "<div><slot /></div>" }, "n-form-item": { template: "<div><slot /></div>" }, "n-input": { template: "<input />" }, "n-input-number": { template: "<input type='number' />" }, "n-date-picker": { template: "<input type='date' />" }, "n-select": { template: "<div role='combobox' />" }, "n-tree-select": { template: "<div role='combobox' />" } };

describe("看板交互", () => {
  it("只对临期或超期缺陷显示 SLA 徽标", () => {
    const atRisk = mount(ItemCard, { props: { item, slaState: "at_risk" }, global: { stubs: globalStubs } });
    expect(atRisk.text()).toContain("即将超期");
    const ordinary = mount(ItemCard, { props: { item: { ...item, kind: "task" }, slaState: "breached" }, global: { stubs: globalStubs } });
    expect(ordinary.text()).not.toContain("已超期");
    const onTrack = mount(ItemCard, { props: { item, slaState: "on_track" }, global: { stubs: globalStubs } });
    expect(onTrack.text()).not.toContain("正常");
  });

  it("列头新建按钮发出目标状态，卡片放下发出拖拽事件", async () => {
    const wrapper = mount(BoardColumn, { props: { column }, global: { stubs: { ...globalStubs, ItemCard: { props: ["item"], emits: ["dragstart"], template: "<div draggable='true' @dragstart='$emit(\"dragstart\", item, $event.dataTransfer)'>{{item.title}}</div>" } } } });
    await wrapper.find("button").trigger("click");
    expect(wrapper.emitted("create")?.[0]).toEqual(["started"]);
    const drag = new Event("dragstart", { bubbles: true });
    Object.defineProperty(drag, "dataTransfer", { value: { setData: vi.fn(), effectAllowed: "" } });
    await wrapper.find("[draggable=true]").element.dispatchEvent(drag);
    await wrapper.find('[data-testid="board-column-started"]').trigger("drop");
    expect(wrapper.emitted("drop")?.[0]).toEqual(["KB-1", "started", undefined]);
  });

  it("将 problem+json 领域错误映射为可操作中文提示", () => {
    const error = mapProblem(409, { code: "ITEM_VERSION_CONFLICT", detail: "版本冲突", field: "version" });
    expect(error.status).toBe(409); expect(error.code).toBe("ITEM_VERSION_CONFLICT");
    expect(error.message).toContain("刷新后重试"); expect(error.field).toBe("version");
  });

  it("新建条目标题必填，提交内容去除首尾空白", async () => {
    const wrapper = mount(CreateItemDialog, { props: { show: true, submitting: false, statusId: "started", statusName: "进行中", projectId: "project-1" }, global: { stubs: globalStubs } });
    const state = wrapper.vm as unknown as { title: string; valid: boolean; submit: () => void };
    expect(state.valid).toBe(false);
    state.title = "  修复故障  "; expect(state.valid).toBe(true); state.submit();
    expect(wrapper.emitted("submit")?.[0]?.[0]).toMatchObject({ title: "修复故障", statusId: "started" });
  });

  it("useProjects 持久化当前选中项目，并在项目失效或缺失时自动清理", async () => {
    const store = useProjects();
    store.setSelectedProjectId("proj-keep");
    expect(store.selectedProjectId.value).toBe("proj-keep");
    expect(window.localStorage.getItem("kb.currentProjectId")).toBe("proj-keep");

    const spy = vi.spyOn(kbApi.projects, "list");
    spy.mockResolvedValueOnce({
      projects: [{ id: "proj-keep", name: "测试项目", path: "projects/test", state: "active", createdAt: "2026-01-01", lastOpenedAt: null }],
    });
    await store.load();
    expect(store.selectedProjectId.value).toBe("proj-keep");

    spy.mockResolvedValueOnce({
      projects: [{ id: "proj-keep", name: "测试项目", path: "projects/test", state: "missing", createdAt: "2026-01-01", lastOpenedAt: null }],
    });
    await store.load();
    expect(store.selectedProjectId.value).toBe("");
    expect(window.localStorage.getItem("kb.currentProjectId")).toBeNull();
    spy.mockRestore();
  });

  it("useProjects.remove 调用删除接口并清理选中项目与列表状态", async () => {
    const store = useProjects();
    store.projects.value = [
      { id: "proj-del", name: "待删项目", path: "projects/del", state: "active", createdAt: "2026-01-01", lastOpenedAt: null },
      { id: "proj-stay", name: "保留项目", path: "projects/stay", state: "active", createdAt: "2026-01-01", lastOpenedAt: null },
    ];
    store.setSelectedProjectId("proj-del");
    const delSpy = vi.spyOn(kbApi.projects, "delete").mockResolvedValueOnce({
      deleted: true,
      projectId: "proj-del",
      backupName: "del-backup.kbkp.zip",
      vaultDeleted: false,
    });

    const result = await store.remove("proj-del", {
      confirmName: "待删项目",
      backupBeforeDelete: true,
      deleteVaultBackups: false,
    });
    expect(result.deleted).toBe(true);
    expect(store.selectedProjectId.value).toBe("");
    expect(store.projects.value.map((p) => p.id)).toEqual(["proj-stay"]);
    delSpy.mockRestore();
  });
});
