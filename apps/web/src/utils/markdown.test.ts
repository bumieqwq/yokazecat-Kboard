import { describe, expect, it } from "vitest";
import { renderMarkdown, toggleMarkdownTask } from "./markdown";

describe("markdown utils", () => {
  it("安全渲染表格、代码块、任务列表与 #KEY 引用并拦截 XSS", () => {
    const src = [
      "依赖 #KB-12 与 #OPS-3，忽略颜色 #39C5BB。",
      "",
      "- [ ] 待办任务",
      "- [x] 已完成任务",
      "",
      "| 列1 | 列2 |",
      "| --- | --- |",
      "| A | B |",
      "",
      "```ts",
      "const ref = '#KB-99';",
      "```",
      "",
      '<script>alert(1)</script>[点我](javascript:alert(2))',
    ].join("\n");

    const html = renderMarkdown(src);
    expect(html).toContain('data-item-key="KB-12"');
    expect(html).toContain('data-item-key="OPS-3"');
    expect(html).not.toContain('data-item-key="39C5BB"');
    // 代码块内不转为链接
    expect(html).not.toContain('data-item-key="KB-99"');
    expect(html).toContain("<table>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('data-task-index="0"');
    expect(html).toContain('data-task-index="1"');
    expect(html).not.toContain("<script");
    expect(html).not.toContain('href="javascript:');
  });

  it("toggleMarkdownTask 精确切换指定索引的任务勾选并跳过代码块", () => {
    const src = ["```md", "- [ ] 代码内", "```", "- [ ] 第一项", "- [x] 第二项"].join("\n");
    const toggled0 = toggleMarkdownTask(src, 0);
    expect(toggled0).toContain("- [ ] 代码内");
    expect(toggled0).toContain("- [x] 第一项");
    expect(toggled0).toContain("- [x] 第二项");
    const toggled1 = toggleMarkdownTask(toggled0, 1);
    expect(toggled1).toContain("- [ ] 第二项");
  });
});
