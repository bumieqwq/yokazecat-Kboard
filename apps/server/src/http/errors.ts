import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { DomainError, type DomainErrorCode } from "@kboard/shared";

/**
 * 领域错误码 → HTTP 状态码。未列出的领域错误按 500 处理。
 */
const STATUS_BY_CODE: Readonly<Record<DomainErrorCode, number>> = {
  ITEM_NOT_FOUND: 404,
  ITEM_VERSION_CONFLICT: 409,
  PROJECT_NOT_FOUND: 404,
  PROJECT_SLUG_TAKEN: 409,
  PROJECT_DELETE_CONFIRM_MISMATCH: 400,
  VALIDATION_FAILED: 400,
  MIGRATION_SEQUENCE_GAP: 500,
  INTERNAL_ERROR: 500,
  COMMENT_NOT_FOUND: 404,
  LABEL_NOT_FOUND: 404,
  LABEL_NAME_TAKEN: 409,
  CHECKLIST_ITEM_NOT_FOUND: 404,
  BACKUP_NOT_FOUND: 404,
  BACKUP_INVALID: 400,
  BACKUP_HASH_MISMATCH: 400,
  RESTORE_TOKEN_INVALID: 400,
  PROJECT_BUSY: 409,
  BACKUP_VERSION_UNSUPPORTED: 409,
  VAULT_BACKUP_NOT_FOUND: 404,
  SLA_POLICY_INVALID: 400,
  GIT_NOT_CONFIGURED: 400,
  GIT_REPO_INVALID: 400,
  GIT_COMMAND_FAILED: 502,
  SPRINT_NOT_FOUND: 404,
  RELEASE_NOT_FOUND: 404,
  SPRINT_NAME_TAKEN: 409,
  SPRINT_ALREADY_ACTIVE: 409,
  SPRINT_NOT_PLANNED: 409,
  SPRINT_NOT_ACTIVE: 409,
  RELEASE_NAME_TAKEN: 409,
  RELEASE_ALREADY_RELEASED: 409,
  MILESTONE_NAME_TAKEN: 409,
  MILESTONE_NOT_FOUND: 404,
  VIEW_NOT_FOUND: 404,
  VIEW_NAME_TAKEN: 409,
  TOKEN_INVALID: 401,
  TOKEN_NAME_TAKEN: 409,
  FORBIDDEN_SCOPE: 403,
  FORBIDDEN_PROJECT: 403,
  NOT_IMPLEMENTED: 501,
  FIELD_KEY_TAKEN: 409,
  FIELD_NOT_FOUND: 404,
  FIELD_VALUE_INVALID: 400,
  RULE_NOT_FOUND: 404,
  TEMPLATE_NOT_FOUND: 404,
  TEMPLATE_NAME_TAKEN: 409,
  ATTACHMENT_TOO_LARGE: 413,
  ATTACHMENT_NOT_FOUND: 404,
  MODULE_DISABLED: 404,
  STATUS_NOT_FOUND: 404,
  STATUS_IN_USE: 409,
  STATUS_NAME_TAKEN: 409,
  PARENT_NOT_FOUND: 404,
  PARENT_CYCLE_DETECTED: 409,
  RECURRING_RULE_NOT_FOUND: 404,
  AGENT_CHANGE_NOT_FOUND: 404,
  AGENT_CHANGE_ALREADY_ROLLED_BACK: 409,
  EXPORT_IMPORT_EMPTY: 400,
  GITHUB_NOT_CONFIGURED: 400,
  GITHUB_API_FAILED: 502,
  RELATION_CYCLE: 409,
  RELATION_EXISTS: 409,
  RELATION_NOT_FOUND: 404,
  MODULE_NOT_FOUND: 404,
  MODULE_CYCLE_DETECTED: 409,
  DOC_NOT_FOUND: 404,
  DOC_VERSION_CONFLICT: 409,
  NOTIFICATION_NOT_FOUND: 404,
  ROADMAP_NOT_FOUND: 404,
  ROADMAP_NAME_TAKEN: 409,
};

function isClientError(status: number): boolean {
  return status >= 400 && status < 500;
}

/**
 * 统一错误出口：领域错误映射为稳定状态码，框架错误保留其自身状态码。
 *
 * 关键点：**不能把 Fastify 的 4xx（如 415 不支持的媒体类型）吞成 500**，
 * 否则客户端会误以为服务端崩溃。
 */
export function registerErrorHandler(
  app: FastifyInstance,
  notFoundHandler?: (request: FastifyRequest, reply: FastifyReply) => unknown,
): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const domain = error instanceof DomainError ? error : undefined;
    const frameworkStatus =
      typeof error.statusCode === "number" ? error.statusCode : undefined;

    const status = domain
      ? (STATUS_BY_CODE[domain.code] ?? 500)
      : frameworkStatus !== undefined && isClientError(frameworkStatus)
        ? frameworkStatus
        : 500;

    const body = domain
      ? {
          type: "about:blank",
          title: domain.code,
          status,
          detail: domain.message,
          code: domain.code,
          field: domain.field,
          suggestion: domain.suggestion,
        }
      : {
          type: "about:blank",
          title: error.code ?? "INTERNAL_ERROR",
          status,
          detail: isClientError(status) ? error.message : "服务器内部错误",
          code: error.code ?? "INTERNAL_ERROR",
        };

    const payload = { err: error, traceId: request.id };
    if (isClientError(status)) {
      request.log.warn(payload, "request rejected");
    } else {
      request.log.error(payload, "request failed");
    }

    return reply.code(status).type("application/problem+json").send(body);
  });

  app.setNotFoundHandler(notFoundHandler ?? ((request, reply) =>
    reply
      .code(404)
      .type("application/problem+json")
      .send({
        type: "about:blank",
        title: "NOT_FOUND",
        status: 404,
        detail: `路由不存在：${request.method} ${request.url}`,
        code: "NOT_FOUND",
      })),
  );
}
