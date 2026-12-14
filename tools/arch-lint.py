#!/usr/bin/env python3
"""轻量架构门禁校验（无第三方依赖，stdlib only）。

校验项（对照项目分层架构与界面契约）：
  1. 后端 L2 services 禁止依赖 Fastify 或 L3 接入层（http/ws/mcp/modules）
  2. 后端 L3 http 路由禁止直接依赖 L1 repos
  3. 后端 L1 repos 禁止反向依赖 L2 services 或 L3 接入层
  4. 后端 L0 infra 禁止反向依赖 L1 repos / L2 services / L3 接入层 / kernel / modules
  5. 后端模块隔离：modules/<A> 禁止直接 import modules/<B>（必须经 kernel ServiceRegistry）
  6. 前端 L4 组件、视图、模块、composables 禁止绕过 api/ 直调 fetch() 或手写 /api/v1/ 裸路径
  7. 前端模块隔离：modules/<A> 禁止直接 import modules/<B>
  8. 前端禁止 import 后端代码
  9. packages/shared 与 packages/api-client 禁止依赖运行框架（fastify/vue/naive-ui/better-sqlite3）
  10. 非测试源码禁止使用显式 any（: any / as any / <any>）
  11. Vue 组件禁止使用 <style scoped>
  12. 前端 CSS 禁止使用原生滚动条（overflow / overflow-x / overflow-y: auto | scroll），统一使用 Naive UI <n-scrollbar>
  13. Vue 模板禁止手写原生 <button>，统一使用 Naive UI <n-button>
  14. <n-drawer-content> 与 <n-layout-sider> 必须显式配置 :native-scrollbar="false"
  15. 前端 CSS/Vue 引用的 var(--kb-*) 变量必须有定义，禁止引用未定义变量
  16. 前端 CSS 禁止误写 .n-card__content（Naive UI NCard 真实类名为 .n-card-content）

用法：
  python tools/arch-lint.py
退出码：0 通过，1 有违规。
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SERVER_SRC = ROOT / "apps" / "server" / "src"
WEB_SRC = ROOT / "apps" / "web" / "src"
SHARED_SRC = ROOT / "packages" / "shared" / "src"
API_CLIENT_SRC = ROOT / "packages" / "api-client" / "src"

IMPORT_RE = re.compile(
    r"""(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']"""
)
ANY_RE = re.compile(r"\b(?:as\s+any\b|<any>)|:\s*any\b")
FETCH_RE = re.compile(r"\bfetch\s*\(")
RAW_API_PATH_RE = re.compile(r"""["'`]/api/v1/""")
SCOPED_STYLE_RE = re.compile(r"<style\b[^>]*\bscoped\b", re.IGNORECASE)
NATIVE_OVERFLOW_RE = re.compile(r"\boverflow(?:-[xy])?\s*:\s*(?:auto|scroll)\b", re.IGNORECASE)
RAW_BUTTON_RE = re.compile(r"<button\b", re.IGNORECASE)
SCROLLBAR_COMP_TAG_RE = re.compile(r"<(n-drawer-content|n-layout-sider)\b([^>]*)>", re.IGNORECASE | re.DOTALL)
KB_VAR_REF_RE = re.compile(r"var\(\s*(--kb-[a-z0-9-]+)")
KB_VAR_DEF_RE = re.compile(r"(--kb-[a-z0-9-]+)\s*:")


def is_test_file(path: Path) -> bool:
    name = path.name
    return name.endswith(".test.ts") or name.endswith(".spec.ts") or "test-support" in name


def rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def iter_source_files(base: Path, suffixes: tuple[str, ...]):
    if not base.exists():
        return
    for p in sorted(base.rglob("*")):
        if not p.is_file() or p.suffix not in suffixes:
            continue
        if is_test_file(p):
            continue
        yield p


def resolve_relative_parts(file_path: Path, specifier: str, base_src: Path) -> tuple[str, ...] | None:
    if not specifier.startswith("."):
        return None
    target = (file_path.parent / specifier).resolve()
    try:
        return target.relative_to(base_src.resolve()).parts
    except ValueError:
        return None


def check_server_layering(errors: list[str]) -> int:
    count = 0
    for p in iter_source_files(SERVER_SRC, (".ts",)):
        count += 1
        text = p.read_text(encoding="utf-8")
        rel_parts = p.relative_to(SERVER_SRC).parts
        layer = rel_parts[0]
        imports = IMPORT_RE.findall(text)

        for spec in imports:
            target_parts = resolve_relative_parts(p, spec, SERVER_SRC)
            target_area = target_parts[0] if target_parts else None
            if layer == "services":
                if spec == "fastify" or spec.startswith("@fastify/"):
                    errors.append(f"{rel(p)}: L2 service 禁止依赖框架 {spec}")
                if target_area in {"http", "ws", "mcp", "composition", "modules"}:
                    errors.append(f"{rel(p)}: L2 service 禁止反向依赖 {target_area} ({spec})")
            elif layer == "http":
                if target_area == "repos":
                    errors.append(f"{rel(p)}: L3 http 路由禁止直调 L1 repos ({spec})")
            elif layer == "repos":
                if target_area in {"services", "http", "ws", "mcp", "composition", "modules"}:
                    errors.append(f"{rel(p)}: L1 repo 禁止反向依赖 {target_area} ({spec})")
            elif layer == "infra":
                if target_area in {"repos", "services", "http", "ws", "mcp", "realtime", "composition", "kernel", "modules"}:
                    errors.append(f"{rel(p)}: L0 infra 禁止反向依赖 {target_area} ({spec})")
            elif layer == "modules" and len(rel_parts) >= 3:
                # modules/<A>/... 禁止直接引用 modules/<B>/...，须通过 kernel ServiceRegistry
                current_mod = rel_parts[1]
                if target_area == "modules" and target_parts and len(target_parts) >= 2:
                    target_mod = target_parts[1]
                    if target_mod != current_mod and target_mod != "index.js":
                        errors.append(
                            f"{rel(p)}: 后端模块 {current_mod} 禁止直接依赖模块 {target_mod} ({spec})，请通过 kernel ServiceRegistry 解耦"
                        )

        check_any(p, text, errors)
    return count


def check_web_rules(errors: list[str]) -> int:
    count = 0
    for p in iter_source_files(WEB_SRC, (".ts", ".vue")):
        count += 1
        text = p.read_text(encoding="utf-8")
        parts = p.relative_to(WEB_SRC).parts

        for spec in IMPORT_RE.findall(text):
            if "@kboard/server" in spec or "apps/server" in spec:
                errors.append(f"{rel(p)}: 前端禁止依赖服务端代码 ({spec})")
            if parts[0] == "modules" and len(parts) >= 3:
                target_parts = resolve_relative_parts(p, spec, WEB_SRC)
                if target_parts and target_parts[0] == "modules" and len(target_parts) >= 2:
                    current_mod = parts[1]
                    target_mod = target_parts[1]
                    if target_mod != current_mod and target_mod not in {"index", "index.ts"}:
                        errors.append(
                            f"{rel(p)}: 前端模块 {current_mod} 禁止直接依赖模块 {target_mod} ({spec})"
                        )

        if parts[0] != "api":
            for lineno, line in enumerate(text.splitlines(), 1):
                if FETCH_RE.search(line):
                    errors.append(f"{rel(p)}:{lineno}: 前端组件/视图禁止绕过 api/ 直调 fetch()")
                if RAW_API_PATH_RE.search(line):
                    errors.append(f"{rel(p)}:{lineno}: 前端禁止手写 /api/v1/ 裸路径，请通过 @kboard/api-client 调用")

        if p.suffix == ".vue":
            if SCOPED_STYLE_RE.search(text):
                errors.append(f"{rel(p)}: 禁止在 Vue 组件中使用 <style scoped>")
            for lineno, line in enumerate(text.splitlines(), 1):
                if RAW_BUTTON_RE.search(line):
                    errors.append(f"{rel(p)}:{lineno}: 禁止手写原生 <button>，请使用 Naive UI <n-button>")
            for match in SCROLLBAR_COMP_TAG_RE.finditer(text):
                tag_name, attrs = match.group(1), match.group(2)
                if "native-scrollbar" not in attrs:
                    lineno = text.count("\n", 0, match.start()) + 1
                    errors.append(f"{rel(p)}:{lineno}: <{tag_name}> 必须显式配置 :native-scrollbar=\"false\"")

        check_any(p, text, errors)
    return count


def check_web_css_and_tokens(errors: list[str]) -> int:
    css_files = list(iter_source_files(WEB_SRC, (".css",)))
    defined_vars: set[str] = set()
    for p in list(iter_source_files(WEB_SRC, (".css", ".vue", ".ts"))):
        text = p.read_text(encoding="utf-8")
        for m in KB_VAR_DEF_RE.finditer(text):
            defined_vars.add(m.group(1))
        for m in re.finditer(r"""["'](--kb-[a-z0-9-]+)["']\s*:""", text):
            defined_vars.add(m.group(1))

    for p in css_files:
        text = p.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            if "arch-lint-allow: native-scroll" in line:
                continue
            if NATIVE_OVERFLOW_RE.search(line):
                errors.append(
                    f"{rel(p)}:{lineno}: 禁止在 CSS 中使用原生滚动条 ({line.strip()[:80]})，请改用 Naive UI <n-scrollbar>"
                )
            if ".n-card__content" in line:
                errors.append(
                    f"{rel(p)}:{lineno}: 禁止误写 .n-card__content，Naive UI NCard 真实类名为 .n-card-content"
                )
            for m in KB_VAR_REF_RE.finditer(line):
                var_name = m.group(1)
                if var_name not in defined_vars:
                    errors.append(f"{rel(p)}:{lineno}: 引用了未定义的 CSS 变量 {var_name}")

    for p in iter_source_files(WEB_SRC, (".vue",)):
        text = p.read_text(encoding="utf-8")
        for lineno, line in enumerate(text.splitlines(), 1):
            for m in KB_VAR_REF_RE.finditer(line):
                var_name = m.group(1)
                if var_name not in defined_vars:
                    errors.append(f"{rel(p)}:{lineno}: 引用了未定义的 CSS 变量 {var_name}")

    return len(css_files)


def check_pure_package_rules(base: Path, pkg_name: str, errors: list[str]) -> int:
    count = 0
    for p in iter_source_files(base, (".ts",)):
        count += 1
        text = p.read_text(encoding="utf-8")
        for spec in IMPORT_RE.findall(text):
            if spec in {"fastify", "vue", "naive-ui", "better-sqlite3"} or spec.startswith("@fastify/"):
                errors.append(f"{rel(p)}: {pkg_name} 禁止依赖运行框架 {spec}")
            if "@kboard/server" in spec or "@kboard/web" in spec:
                errors.append(f"{rel(p)}: {pkg_name} 禁止反向依赖应用包 {spec}")
        check_any(p, text, errors)
    return count


def check_any(path: Path, text: str, errors: list[str]) -> None:
    for lineno, line in enumerate(text.splitlines(), 1):
        stripped = line.strip()
        if stripped.startswith("//") or stripped.startswith("*"):
            continue
        if ANY_RE.search(line):
            errors.append(f"{rel(path)}:{lineno}: 禁止显式 any ({stripped[:80]})")


def main() -> int:
    errors: list[str] = []
    server_count = check_server_layering(errors)
    web_count = check_web_rules(errors)
    css_count = check_web_css_and_tokens(errors)
    shared_count = check_pure_package_rules(SHARED_SRC, "packages/shared", errors)
    api_client_count = check_pure_package_rules(API_CLIENT_SRC, "packages/api-client", errors)

    if errors:
        print(f"架构校验失败（{len(errors)} 项）：")
        for item in errors:
            print("  -", item)
        return 1

    total = server_count + web_count + css_count + shared_count + api_client_count
    print(
        f"架构校验通过：扫描 {total} 个源码文件"
        f"（server {server_count} / web {web_count} / css {css_count} / shared {shared_count} / api-client {api_client_count}），0 违规。"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
