# AGENTS.md

The POS coding rules live in [`agent_rules_guardrails.md`](./agent_rules_guardrails.md) — read it before modifying any code.

Reference docs:
- `project_setup_guide.md` (SETUP.md)
- `database_schema_atomic_rpcs.md` (SCHEMA.md)
- `7_day_build_roadmap.md` (ROADMAP.md)

## Next.js 16 notes

- This project runs Next.js 16 (App Router). Middleware was renamed to **Proxy**: the auth/role guard lives in `src/proxy.ts` (`export async function proxy`), which always runs on the Node.js runtime.
- Read the relevant guide in `node_modules/next/dist/docs/` before using APIs that may have changed.
- Supabase clients: `src/lib/supabase/client.ts` (browser), `src/lib/supabase/server.ts` (server/actions), `src/lib/supabase/session.ts` (proxy session refresh).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
