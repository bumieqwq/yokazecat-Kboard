import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DomainError } from "@kboard/shared";
import { readGitLog } from "./git.js";

const run = promisify(execFile);
const folders: string[] = [];
async function repository(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "kanban-git-"));
  folders.push(path);
  await run("git", ["init", path], { shell: false, windowsHide: true });
  await run("git", ["-C", path, "config", "user.name", "Test User"], { shell: false, windowsHide: true });
  await run("git", ["-C", path, "config", "user.email", "test@example.invalid"], { shell: false, windowsHide: true });
  return path;
}
afterEach(async () => { await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true }))); });

describe("只读 Git 读取", () => {
  it("读取临时仓库中的 KEY 提交元数据", async () => {
    const path = await repository();
    await writeFile(join(path, "note.txt"), "metadata only");
    await run("git", ["-C", path, "add", "note.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", path, "commit", "-m", "KB-1 修复登录"], { shell: false, windowsHide: true });
    const commits = await readGitLog(path);
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({ title: "KB-1 修复登录", author: "Test User" });
    expect(commits[0]?.sha).toMatch(/^[a-f0-9]{40}$/);
    expect(commits[0]?.committedAt).toContain("T");
  });
  it("空仓库返回空提交列表", async () => {
    expect(await readGitLog(await repository())).toEqual([]);
  });
  it("拒绝不存在的仓库路径", async () => {
    await expect(readGitLog(join(tmpdir(), "missing-kanban-git"))).rejects.toMatchObject({ code: "GIT_REPO_INVALID" });
  });
  it("拒绝存在但不是仓库的目录", async () => {
    const path = await mkdtemp(join(tmpdir(), "kanban-not-git-"));
    folders.push(path);
    await expect(readGitLog(path)).rejects.toMatchObject({ code: "GIT_REPO_INVALID" });
  });
  it("命令失败使用稳定领域错误码", async () => {
    const path = await repository();
    await expect(readGitLog(path, "not-a-valid-ref..HEAD")).rejects.toBeInstanceOf(DomainError);
  });
  it("增量范围只读取范围内的新提交", async () => {
    const path = await repository();
    await writeFile(join(path, "a.txt"), "a");
    await run("git", ["-C", path, "add", "a.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", path, "commit", "-m", "KB-1 初次提交"], { shell: false, windowsHide: true });
    const first = (await readGitLog(path))[0];
    await writeFile(join(path, "b.txt"), "b");
    await run("git", ["-C", path, "add", "b.txt"], { shell: false, windowsHide: true });
    await run("git", ["-C", path, "commit", "-m", "KB-2 后续提交"], { shell: false, windowsHide: true });
    expect(await readGitLog(path, `${first?.sha}..HEAD`)).toHaveLength(1);
  });
});
