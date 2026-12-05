import type { ProblemDetails } from "@kboard/shared";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface KboardClientOptions {
  baseUrl?: string;
  fetcher?: FetchLike;
  getHeaders?: () => Record<string, string> | undefined;
}

export class KboardError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly field?: string,
    public readonly suggestion?: string,
  ) {
    super(message);
    this.name = "KboardError";
  }
}

const KNOWN_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ITEM_VERSION_CONFLICT: "条目已被修改，请刷新后重试",
  PROJECT_SLUG_TAKEN: "项目标识已存在，请更换后重试",
  PROJECT_DELETE_CONFIRM_MISMATCH: "输入的项目名称与当前项目不一致，未执行删除",
  PROJECT_BUSY: "项目或工作区正在维护中，请稍后重试",
  BACKUP_INVALID: "备份文件格式无效或已损坏",
  BACKUP_HASH_MISMATCH: "备份文件校验哈希不匹配，可能已被篡改或损坏",
  RESTORE_TOKEN_INVALID: "恢复令牌无效或已过期，请重新执行预演",
  VAULT_BACKUP_NOT_FOUND: "保险库备份不存在或已被删除",
  VALIDATION_FAILED: "提交内容不符合要求，请检查后重试",
  ITEM_NOT_FOUND: "条目不存在，请刷新看板",
  PROJECT_NOT_FOUND: "项目不存在，请返回项目列表",
  LABEL_NAME_TAKEN: "标签名称已存在，请更换名称",
  ATTACHMENT_TOO_LARGE: "单个附件不能超过 10 MB，请选择较小的文件",
  ATTACHMENT_NOT_FOUND: "附件不存在或已被删除",
  MODULE_DISABLED: "当前功能模块未启用",
  STATUS_NOT_FOUND: "状态列不存在，请刷新后重试",
  STATUS_IN_USE: "该状态列下仍有条目，请先移走或清空回收站后再删除",
  STATUS_NAME_TAKEN: "状态列名称已存在，请更换名称",
  PARENT_NOT_FOUND: "指定的父条目不存在或已归档",
  PARENT_CYCLE_DETECTED: "不能将自身或子孙条目设为父条目（存在循环依赖）",
  RECURRING_RULE_NOT_FOUND: "周期任务规则不存在或已被删除",
  AGENT_CHANGE_NOT_FOUND: "未找到对应的 Agent 变更记录",
  AGENT_CHANGE_ALREADY_ROLLED_BACK: "该条 Agent 变更已经回滚，无法重复操作",
  EXPORT_IMPORT_EMPTY: "未从 Markdown 中解析到可导入的任务条目",
  GITHUB_NOT_CONFIGURED: "尚未配置 GitHub 仓库或同步已关闭",
  GITHUB_API_FAILED: "GitHub API 请求失败，请检查仓库名称、网络或访问令牌",
};

export function mapProblem(status: number, body: unknown): KboardError {
  const problem = isRecord(body) ? (body as ProblemDetails) : {};
  const code = problem.code ?? problem.title ?? "NETWORK_ERROR";
  return new KboardError(
    status,
    code,
    KNOWN_ERROR_MESSAGES[code] ?? problem.detail ?? "请求失败，请稍后重试",
    problem.field,
    problem.suggestion,
  );
}

export interface HttpTransport {
  readonly baseUrl: string;
  resolveUrl(path: string): string;
  request<T>(path: string, init?: RequestInit): Promise<T>;
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  upload<T>(path: string, form: FormData): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  delete<T>(path: string, body?: unknown): Promise<T>;
}

export function createHttpTransport(options: KboardClientOptions = {}): HttpTransport {
  const baseUrl = (options.baseUrl ?? "").replace(/\/+$/, "");
  const fetcher: FetchLike = options.fetcher ?? ((input, init) => fetch(input, init));

  function resolveUrl(path: string): string {
    if (/^https?:\/\//i.test(path)) return path;
    const normalized = path.startsWith("/") ? path : `/${path}`;
    return `${baseUrl}${normalized}`;
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    const url = resolveUrl(path);
    const extraHeaders = options.getHeaders?.() ?? {};
    try {
      const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
      response = await fetcher(url, {
        ...init,
        credentials: init.credentials ?? "same-origin",
        headers: {
          ...(init.body === undefined || isFormData ? {} : { "content-type": "application/json" }),
          ...extraHeaders,
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    } catch {
      throw new KboardError(0, "NETWORK_ERROR", "无法连接服务器，请检查网络后重试");
    }
    if (!response.ok) {
      let body: unknown;
      try {
        body = (await response.json()) as unknown;
      } catch {
        body = undefined;
      }
      throw mapProblem(response.status, body);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    baseUrl,
    resolveUrl,
    request,
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body?: unknown) =>
      request<T>(path, { method: "POST", body: JSON.stringify(body ?? {}) }),
    upload: <T>(path: string, form: FormData) =>
      request<T>(path, { method: "POST", body: form }),
    patch: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
    delete: <T>(path: string, body?: unknown) =>
      request<T>(path, {
        method: "DELETE",
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
