import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DomainError } from "@kboard/shared";
import { McpTokenRepo, type McpScope } from "../repos/mcp-token-repo.js";
const scrypt = promisify(scryptCallback);
export interface VerifiedMcpToken { tokenId: string; name: string; scope: McpScope; projects: "*" | string[] }
export class McpTokenService {
  public constructor(private readonly repo: McpTokenRepo, private readonly now: () => Date = () => new Date()) {}
  public async create(input: { name: string; scope: McpScope; projects?: "*" | string[]; expiresAt?: string | null }): Promise<{ token: string; tokenId: string }> {
    const id = randomBytes(9).toString("hex").slice(0, 12);
    const secret = randomBytes(16).toString("hex");
    const salt = randomBytes(16);
    const hash = await scrypt(secret, salt, 64) as Buffer;
    const plain = `kb_${id}_${secret}`;
    try {
      this.repo.insert({ id, name: input.name, scope: input.scope, projects: input.projects ?? "*", secretHash: `${salt.toString("hex")}:${hash.toString("hex")}`, createdAt: this.now().toISOString(), expiresAt: input.expiresAt ?? null, lastUsedAt: null, revokedAt: null });
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes("UNIQUE constraint failed: mcp_tokens.name")) {
        throw new DomainError("TOKEN_NAME_TAKEN", "令牌名称已存在", { field: "name" });
      }
      throw error;
    }
    return { token: plain, tokenId: id };
  }
  public async verify(plain: string): Promise<VerifiedMcpToken> {
    const match = /^kb_([a-f0-9]{12})_([a-f0-9]{32})$/.exec(plain);
    if (!match) throw invalidToken();
    const token = this.repo.get(match[1]!);
    if (!token || token.revokedAt || (token.expiresAt && Date.parse(token.expiresAt) <= this.now().getTime())) throw invalidToken();
    const [saltHex, hashHex] = token.secretHash.split(":");
    if (!saltHex || !hashHex) throw invalidToken();
    const expected = Buffer.from(hashHex, "hex");
    const actual = await scrypt(match[2]!, Buffer.from(saltHex, "hex"), expected.length) as Buffer;
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalidToken();
    this.repo.markUsed(token.id, this.now().toISOString());
    return { tokenId: token.id, name: token.name, scope: token.scope, projects: token.projects };
  }
  public revoke(id: string): void { this.repo.revoke(id, this.now().toISOString()); }
  public getMetadata(id: string): { name: string; scope: McpScope; projects: "*" | string[]; expiresAt: string | null } | undefined {
    const token = this.repo.get(id);
    return token ? { name: token.name, scope: token.scope, projects: token.projects, expiresAt: token.expiresAt } : undefined;
  }
  public list(): Array<{ id: string; name: string; scope: McpScope; projects: "*" | string[]; createdAt: string; expiresAt: string | null; lastUsedAt: string | null; useCount: number; revokedAt: string | null }> {
    return this.repo.all().map(({ secretHash: _secretHash, ...token }) => ({ ...token, useCount: token.useCount ?? 0 }));
  }
}
function invalidToken(): DomainError { return new DomainError("TOKEN_INVALID", "令牌无效、已过期或已吊销", { field: "token", suggestion: "检查令牌或创建新令牌" }); }
