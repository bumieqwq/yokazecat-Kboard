import { describe, expect, it } from "vitest";
import { DomainError, ITEM_KINDS, ItemSchema, ProjectCreateSchema, ProjectPatchSchema, STATUS_CATEGORIES } from "./index.js";

const validItem = {
  id: "01J0000000000000000000000A",
  key: "KB-1421",
  kind: "bug",
  title: "支付回调重试 3 次后丢单",
  statusId: "st_todo",
};

describe("ItemSchema", () => {
  it("接受合法条目并补全默认值", () => {
    const parsed = ItemSchema.parse(validItem);

    expect(parsed.body).toBe("");
    expect(parsed.priority).toBe(0);
  });

  it("拒绝不符合 KEY 形态的标识", () => {
    const result = ItemSchema.safeParse({ ...validItem, key: "1421" });

    expect(result.success).toBe(false);
  });

  it("拒绝未知的条目类型", () => {
    const result = ItemSchema.safeParse({ ...validItem, kind: "unknown" });

    expect(result.success).toBe(false);
  });

  it("拒绝越界的优先级", () => {
    const result = ItemSchema.safeParse({ ...validItem, priority: 9 });

    expect(result.success).toBe(false);
  });
});

describe("常量表", () => {
  it("条目类型覆盖七种", () => {
    expect(ITEM_KINDS).toHaveLength(7);
  });

  it("状态分类覆盖五种", () => {
    expect(STATUS_CATEGORIES).toEqual([
      "backlog",
      "unstarted",
      "started",
      "completed",
      "canceled",
    ]);
  });
});

describe("Project icon schema", () => {
  it("使用 Iconoven 默认值并接受任意 Iconify 前缀", () => {
    expect(ProjectCreateSchema.parse({ name: "Demo" }).icon).toBe("iconoven:folder-open");
    expect(ProjectCreateSchema.safeParse({ name: "Demo", icon: "material-symbols:home" }).success).toBe(true);
    expect(ProjectCreateSchema.safeParse({ name: "Demo", icon: "custom:project-mark" }).success).toBe(true);
    expect(ProjectCreateSchema.safeParse({ name: "Demo", icon: "invalid" }).success).toBe(false);
    expect(ProjectPatchSchema.safeParse({ icon: "iconoven:home" }).success).toBe(true);
  });
});

describe("DomainError", () => {
  it("携带稳定错误码与可选字段", () => {
    const error = new DomainError("ITEM_VERSION_CONFLICT", "条目已被修改", {
      field: "version",
      suggestion: "重新获取后再试",
    });

    expect(error.code).toBe("ITEM_VERSION_CONFLICT");
    expect(error.field).toBe("version");
    expect(error).toBeInstanceOf(Error);
  });
});
