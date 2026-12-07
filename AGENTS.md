## Branch Workflow

Use the default `main` branch for development unless the user explicitly asks to create a new development branch. Do not create feature branches proactively; only create one when the user clearly requests a new branch or isolated branch workflow.

## 教育机构班级管理（edu）

- 入口：画布个人面板的「班级管理」链接，仅 `canOpenEduConsole(me)`（`src/utils/eduEntry.js`）为真时显示，即 `/api/user/me` 的 `edu` 为机构主账号或老师；学生和普通用户不显示
- 页面：`src/views/EduConsole.vue`（`/edu`）、`src/views/EduJoin.vue`（`/edu/join#code=`），组件在 `src/components/edu/`，接口封装 `src/api/edu.js`，样式 `src/styles/edu-console.css`（沿用画布中性主题变量）
- 以学生身份查看：`src/utils/eduImpersonation.js` 把老师会话暂存在 `localStorage.edu_return_session`，`EduImpersonationBanner.vue` 在 `App.vue` 顶部提供一键返回
- 文案在 `src/i18n/locales/zh-CN.js` 和 `en.js` 的 `edu` 命名空间，其他语言回退中文
- 测试：`node --test src/utils/eduImpersonation.test.mjs`

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **bananaapiboard** (19138 symbols, 40200 relationships, 300 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> Index stale? Run `node .gitnexus/run.cjs analyze` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? `npx gitnexus analyze` (npm 11 crash → `npm i -g gitnexus`; #1939).

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows. For regression review, compare against the default branch: `detect_changes({scope: "compare", base_ref: "main"})`.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `query({search_query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `context({name: "symbolName"})`.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method without first running `impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit changes without running `detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/bananaapiboard/context` | Codebase overview, check index freshness |
| `gitnexus://repo/bananaapiboard/clusters` | All functional areas |
| `gitnexus://repo/bananaapiboard/processes` | All execution flows |
| `gitnexus://repo/bananaapiboard/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
