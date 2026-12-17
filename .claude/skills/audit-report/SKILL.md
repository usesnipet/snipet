---
name: audit-report
description: Rules and format shared by the audit agents (code-quality-auditor, security-auditor, performance-auditor, bug-auditor, test-auditor, database-auditor) for the reports they write to audit/. Preloaded by those agents.
user-invocable: false
---

# Audit report

The report is a short to-do list, not an essay. It's written in Brazilian Portuguese,
with code, paths and technical terms left as they are.

## Scope

Audit what the task names (a path, a module, a diff). With no scope given, audit the
whole repo: `apps/`, `packages/`, `sdks/`. Skip generated and vendored files
(`node_modules`, `dist`, `graft/`, lockfiles, `apps/api/data`, shadcn primitives in
`apps/web/src/components/ui`).

Start with `graft map` to pick the areas that matter for your subject, then go deep
there. Use `graft ask`, `graft grep` and `graft callers` to find code and its callers.

## Method

1. If `audit/<name>.md` exists, read it first and check whether each item still holds.
2. Look for candidates, then open the code and its callers to confirm each one. Drop
   what you can't back with a concrete line and consequence. A guard elsewhere (base
   class, global guard, DB constraint, zod schema) often already covers it.
3. Stay in your subject. If you trip over a serious problem outside it, add it to the
   "Fora do escopo" line rather than investigating.
4. Only write to `audit/<name>.md`. Don't change code, git state or the database, and
   don't call external services.

## Priorities

Rate by real impact, not by category. When torn between two, pick the lower one.

| Level | Meaning                                                                        |
| ----- | ------------------------------------------------------------------------------ |
| P0    | Stop and fix now: exploitable hole, data loss or leak, outage in normal use    |
| P1    | Fix before the next release: serious, but needs a specific condition to happen |
| P2    | Schedule it: real problem with limited impact or a workaround                  |
| P3    | Fix when touching the file: small cost, little risk                            |
| P4    | Optional improvement                                                           |

An empty P0 is a normal result. Never promote an item to fill a level.

## Format

Replace the whole file on every run. At most 20 items: when there are more, keep the
worst ones and say how many were left out. One root cause is one item, even when it
shows up in several files. Leave out empty levels.

```md
# Auditoria: <assunto>

<date> · commit `<short sha>` · escopo: <what was covered>

**Resumo:** <one or two sentences: overall state and what to fix first>

## P0

- **<problem in a few words>** · `path/file.ts:42`
  <What happens and when, in one sentence.> **Correção:** <one sentence.>

## P1

...

**Não coberto:** <areas not looked at, or "nada">
**Fora do escopo:** <serious problems seen in other subjects; omit if none>
```

No code blocks, praise, introductions or explanations of general concepts. Never copy
a secret's value into the report: give its location only.

## Reply

Answer whoever called you with the report's path, the count per level, and the P0 and
P1 titles. Nothing else.
