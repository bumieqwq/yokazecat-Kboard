export interface ProblemDetails {
  type?: string; title?: string; status?: number; detail?: string; code?: string;
  field?: string; suggestion?: string;
}

export class KboardError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly field?: string,
    public readonly suggestion?: string,
  ) { super(message); this.name = "KboardError"; }
}

export function mapProblem(status: number, body: unknown): KboardError {
  const problem = isRecord(body) ? body as ProblemDetails : {};
  const code = problem.code ?? problem.title ?? "NETWORK_ERROR";
  const known: Record<string, string> = {
    ITEM_VERSION_CONFLICT: "条目已被修改，请刷新后重试",
    PROJECT_SLUG_TAKEN: "项目标识已存在，请更换后重试",
    VALIDATION_FAILED: "提交内容不符合要求，请检查后重试",
    ITEM_NOT_FOUND: "条目不存在，请刷新看板",
    PROJECT_NOT_FOUND: "项目不存在，请返回项目列表",
    LABEL_NAME_TAKEN: "标签名称已存在，请更换名称",
  };
  return new KboardError(status, code, known[code] ?? problem.detail ?? "请求失败，请稍后重试", problem.field, problem.suggestion);
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
    });
  } catch {
    throw new KboardError(0, "NETWORK_ERROR", "无法连接服务器，请检查网络后重试");
  }
  if (!response.ok) {
    let body: unknown;
    try { body = await response.json() as unknown; } catch { body = undefined; }
    throw mapProblem(response.status, body);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
