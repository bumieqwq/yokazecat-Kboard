import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";

const ITEM_REF_RE = /(^|[^A-Za-z0-9/])#([A-Z][A-Z0-9]{0,9}-\d+)\b/g;
const TASK_PREFIX_RE = /^\[( |x|X)\]\s+/;

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
});

// 支持 GFM 任务列表（- [ ] / - [x]）与正文 #KEY 双向跳转锚点（不改动代码块）。
md.core.ruler.after("inline", "kboard_enhancements", (state) => {
  let taskIndex = 0;
  const tokens = state.tokens;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token || token.type !== "inline" || !token.children) continue;

    // 检测当前 inline 是否位于 list_item 内首段且以 [ ] 或 [x] 开头
    const prev = tokens[i - 1];
    const prev2 = tokens[i - 2];
    const isListItemFirstPara = prev?.type === "paragraph_open" && prev2?.type === "list_item_open";
    const firstChild = token.children[0];
    if (isListItemFirstPara && firstChild?.type === "text") {
      const taskMatch = TASK_PREFIX_RE.exec(firstChild.content);
      if (taskMatch) {
        const checked = taskMatch[1]?.toLowerCase() === "x";
        firstChild.content = firstChild.content.slice(taskMatch[0].length);
        const checkboxToken = new state.Token("html_inline", "", 0);
        checkboxToken.content = `<input type="checkbox" class="md-task-checkbox" data-task-index="${taskIndex}"${checked ? " checked" : ""} /> `;
        taskIndex += 1;
        token.children.unshift(checkboxToken);
        prev2.attrJoin("class", "md-task-item");
      }
    }

    // 替换普通文本中的 #KEY 为可点击引用链接（跳过链接内部和行内代码）
    let inLink = 0;
    const nextChildren: typeof token.children = [];
    for (const child of token.children) {
      if (child.type === "link_open") {
        inLink += 1;
        nextChildren.push(child);
        continue;
      }
      if (child.type === "link_close") {
        inLink = Math.max(0, inLink - 1);
        nextChildren.push(child);
        continue;
      }
      if (child.type !== "text" || inLink > 0) {
        nextChildren.push(child);
        continue;
      }
      ITEM_REF_RE.lastIndex = 0;
      let lastIndex = 0;
      let match: RegExpExecArray | null = ITEM_REF_RE.exec(child.content);
      if (!match) {
        nextChildren.push(child);
        continue;
      }
      while (match !== null) {
        const prefix = match[1] ?? "";
        const key = match[2] ?? "";
        const matchStart = match.index + prefix.length;
        if (matchStart > lastIndex) {
          const textToken = new state.Token("text", "", 0);
          textToken.content = child.content.slice(lastIndex, matchStart);
          nextChildren.push(textToken);
        }
        const refToken = new state.Token("html_inline", "", 0);
        refToken.content = `<a href="#item-${key}" data-item-key="${key}" class="kb-item-ref">#${key}</a>`;
        nextChildren.push(refToken);
        lastIndex = match.index + match[0].length;
        match = ITEM_REF_RE.exec(child.content);
      }
      if (lastIndex < child.content.length) {
        const tail = new state.Token("text", "", 0);
        tail.content = child.content.slice(lastIndex);
        nextChildren.push(tail);
      }
    }
    token.children = nextChildren;
  }
});

const ALLOWED_TAGS = [
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "input",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
];

const ALLOWED_ATTR = [
  "alt",
  "checked",
  "class",
  "data-item-key",
  "data-task-index",
  "href",
  "rel",
  "src",
  "target",
  "title",
  "type",
];

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "INPUT" && node.classList.contains("md-task-checkbox")) {
    node.setAttribute("type", "checkbox");
  }
});

/** 安全渲染 Markdown 为消毒后的 HTML（防御 XSS，保留任务列表、表格、代码块与 #KEY 链接）。 */
export function renderMarkdown(source: string): string {
  if (!source.trim()) return "";
  const rawHtml = md.render(source);
  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/(?!\/)|#item-[A-Z][A-Z0-9]*-\d+$)/i,
  });
}

/** 切换 Markdown 源码中第 index 个任务列表项（- [ ] / - [x]）的勾选状态。 */
export function toggleMarkdownTask(source: string, taskIndex: number): string {
  const lines = source.split("\n");
  let current = 0;
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(\s*[-*+]\s+\[)( |x|X)(\]\s+.*)$/.exec(line);
    if (!match) continue;
    if (current === taskIndex) {
      const nextMark = match[2] === " " ? "x" : " ";
      lines[i] = `${match[1]}${nextMark}${match[3]}`;
      return lines.join("\n");
    }
    current += 1;
  }
  return source;
}
