# AGENTS.md

## Core Principles (CRITICAL)

**Less is more. The simplest solution is the best solution.** The action hierarchy for every change: **Delete > Replace > Add**.

1. **Solve at the owner**: Put behavior in the code path that owns or observes it. For fixes, never guard a symptom with a staleness check, initialization flag, skip-first-call branch, or `try/except` around broken logic; relocate the trigger and delete the wrong path. For features, extend the existing owner rather than creating a parallel abstraction.
2. **Search and reuse first**: Search the whole repository before creating a feature, component, helper, workflow, or utility. Reuse or adapt what exists, consolidate in-scope duplication in the shared owner, and delete duplicate paths. Three similar lines beat a helper nobody else calls.
3. **Delete and modify existing code before creating new code**: Bugfixes are net-negative by default unless deletion and relocation are demonstrably impossible. A new file must first prove it cannot fit cleanly in an existing owner.
4. **Keep scope minimal**: Implement only the simplest complete solution. Avoid impossible-state handling, speculative flags, compatibility shims, policy scaffolding, and unrelated cleanup. Tests are out of scope by default — rely on existing coverage and focused validation; only an uncovered, high-risk regression path justifies minimal new test code.
5. **Ship zero-regression, production-ready changes**: Understand what you remove instead of retaining broken code as insurance. Remove unused imports, functions, types, files, and comments; run relevant cleanup checks; and thoroughly debug and validate the changed owner. Do not break existing features or workflows unless the PR intentionally removes them with evidence.

**Review gate:** for every addition, the reviewer decides whether deleting or changing existing code would have fixed the problem instead — if it would, that is a blocking finding. A missing or thin PR description is never itself a finding.

NEVER push to `main`. NEVER force push. Always start work in a new git worktree (`git worktree add`) on a feature branch and open a PR — never edit the primary checkout directly, it may hold in-flight work.

## PR Workflow

After opening a PR:

1. Wait for the automated PR review and auto-format commit from Ultralytics Actions (`format.yml`), then pull and address every finding.
2. Review the full diff in-session against the Core Principles, performance, and the review gate above, then batch the fixes into one commit and push. After each round of bot or human commits, pull and resume the same reviewer on `<last-reviewed-sha>..HEAD` plus anything that delta could have invalidated. Repeat until the local head matches the live head.
3. Hand off or merge only on a clean final pass: one cold full-diff review returning LGTM with no findings, on a head that is still live at merge time.
4. Never fight other commits: Ultralytics Actions pushes auto-format and header commits, and multiple users may work on the same PR. `git pull --rebase` before pushing; never reset or revert commits you did not author.
5. After the PR merges, clean up: remove local worktrees and branches for it, then `git checkout main && git pull`.

## Commands

```bash
uv pip install -e ".[dev]"
python -m pytest tests -v
python -m pytest tests/test_client.py::test_client_init -v
bun install --frozen-lockfile && bun test --coverage --coverage-reporter=lcov
terser js/chat.js -o js/chat.min.js -c -m --comments false
```

The `bun` line is CI's Widget job; the `terser` line matches `minify.yml`. CI (`ci.yml`) runs the Python tests (with `--cov`) on ubuntu/macos/windows × Python 3.10 and 3.15 (`requires-python >=3.10`, Ruff `target-version = "py310"`) and the widget tests once on ubuntu. `format.yml` runs Ruff, Prettier, codespell and Lychee but sets `biome: false` (Biome would reformat the generated `js/chat.min.js`); `biome.json` applies only when run locally.

## Where to look

- Chat widget (the product): `js/chat.js`, one zero-dependency `UltralyticsChat` class; config defaults live in its constructor.
- Widget tests: `tests/chat.test.js` (Bun + happy-dom, the only npm dev dependency; `fetch` stubbed, no network).
- Python package: `ultralytics_llm/` is a placeholder; `LLMClient.chat()` raises `NotImplementedError`.
- User docs for widget config and the backend contract: `README.md` and `docs/API.md`; update both when either changes.
- Local demo: `examples/web/demo.html` loads `../../js/chat.js` directly, no server or build.

## Conventions

- `js/chat.min.js` is generated: `minify.yml` rebuilds and commits it on same-repo PRs that touch `js/chat.js` (not on fork PRs). Never hand-edit it.
- Widget releases are git tags (`v0.2.x`) created by the manual, maintainer-only `tag.yml`; they do not track `ultralytics_llm.__version__` (still `0.0.2`), so widget PRs need no version bump. There is no PyPI publish.
- `purge-cdn.yml` purges the jsDelivr `@main`/`@master`/`@latest` caches on pushes to `main` touching `js/**` and after each release, so a merge reaches `@main` embeds immediately.

## Pitfalls

- The HTTP contract is public and served by a separately deployed backend: chat `POST apiUrl` with `messages`, `session_id`, `context`, `analytics` and optional `instructions`/`edit_index`/`tools`, answered by SSE `data: {"content"}`, `{"error"}` or `[DONE]` plus `X-Session-ID`/`X-Total-User-Messages`/`X-Active-User-Messages` headers; search swaps `/chat` for `/search` (`{query}` → `{results}`); feedback posts `{session_id, query_index, vote}` to `feedbackUrl` (default `/chat` → `/feedback`). Renaming a field breaks production.
- The default `apiUrl` is the live production service used by every embed that does not override it.
- `UltralyticsChat` is a singleton: the constructor returns the existing instance until `destroy()` clears it.
- Session IDs live only in memory (new session per page load); `localStorage` holds only the dragged pill position.
