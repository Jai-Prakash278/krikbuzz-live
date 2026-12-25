# Krikbuzz Live — Release Readiness Checklist (Phase P9)

**Release Candidate Commit Base:** `3ecec8d` (+ P9 hardening fixes)  
**Target Stack:** Render Static Site (`frontend/dist`) + Render Web Service (`backend/dist`, `0.0.0.0:$PORT`) + Neon PostgreSQL 17 (TLS) + Google Gemini Free Tier (`gemini-3.5-flash-lite`)

---

## 1. Automated Verification Commands

```bash
pnpm typecheck                  # Backend & frontend strict TypeScript checks
pnpm lint                       # Backend & frontend ESLint
pnpm build                      # NestJS production build + Vite static build
pnpm test:backend               # 15 suites, 63 unit tests
pnpm test:backend:e2e           # 9 suites, 39 live PostgreSQL E2E tests (krikbuzz_live_test)
pnpm test:frontend              # 6 files, 25 Vitest + RTL tests
pnpm db:migrate:show            # Verify all 5 migrations applied (dev & test)
node scripts/load-test/ws-load-test.mjs --clients 50 --min-balls 10 --reconnect-count 10
pnpm audit --prod --audit-level=moderate
```

---

## 2. Production Deployment Environment Variables

### Backend (Render Web Service)
- `NODE_ENV=production`
- `PORT` (provided by Render; backend now binds explicitly to `0.0.0.0`)
- `DATABASE_URL` (Neon pooled/direct PostgreSQL string with `?sslmode=require`)
- `DATABASE_SSL=true`
- `JWT_SECRET` (random CSPRNG secret, ≥ 32 bytes)
- `JWT_EXPIRES_IN=1d`
- `BCRYPT_ROUNDS=12`
- `CORS_ORIGINS=https://<frontend-domain>` (exact HTTPS origin, no trailing slash)
- `TRUST_PROXY=1` (single Render reverse-proxy hop)
- `SIMULATOR_ENABLED=true`
- `SIMULATOR_INTERVAL_MS=2500`
- `DEMO_INIT_ENABLED=true`
- `GEMINI_API_KEY=<server-only secret>`
- `GEMINI_MODEL=gemini-3.5-flash-lite`
- `AI_COMMENTARY_ENABLED=true`
- `AI_DAILY_TOTAL_BUDGET=450` / `AI_MINUTE_TOTAL_BUDGET=12`

### Frontend (Render Static Site)
- `VITE_API_BASE_URL=https://<backend-domain>/api`
- `VITE_WS_URL=wss://<backend-domain>/ws`
- SPA rewrite configured via `frontend/public/_redirects` (`/* /index.html 200`).
- **Never** set `GEMINI_API_KEY`, `JWT_SECRET`, or `DATABASE_URL` in frontend env vars.

### Explicit Admin Seed (Post-Migration, Manual Only)
Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` temporarily and execute:
```bash
pnpm db:seed:admin
```

---

## 3. Security Audit Summary

- **Auth & RBAC:** HS256 JWT (≥32-byte secret, DB-backed user & role check on every request), bcrypt cost 12 (72-byte UTF-8 max enforced), public signup always assigns `FAN`, strict `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`), uniform `401` login message, safe redirect sanitizer prevents open redirects.
- **Database:** `synchronize: false` everywhere, parameterized TypeORM queries, unique constraints (`(match_id, seq)`, `(user_id, match_id, cycle_number, innings_number, over_number)`), check constraints on scores/wickets/buckets/quota, isolated test DB safety assertions.
- **API & Realtime:** Helmet headers, strict CORS allowlist (no 500 stack trace on rejection), endpoint-specific rate limits (auth, chat `5/10s/user`, Q&A `3/60s/user`), WS Origin checks (allows non-browser native clients), slow-consumer backpressure closing, `503` operational messages preserved in production while `500` stack traces remain masked.
- **Frontend:** Zero `dangerouslySetInnerHTML`, zero leaked secrets in `frontend/dist`, plain-text rendering for all user/AI strings, `localStorage` JWT trade-off documented.
- **Dependency Audit (`pnpm audit --prod`):** 1 high (`frontend>zod <4.6.6` — collection DoS; not exploitable with our flat scalar schemas; major v4 upgrade deferred), 3 moderate (`typeorm>glob/minimatch` — no user input reaches glob/minimatch).

---

## 4. Known Limitations & Manual Checks Before Release

- **Free-tier Gemini commentary coverage:** At 2.5s simulator intervals (~34,560 balls/day), 1 independent Gemini call per ball exceeds published `gemini-3.5-flash-lite` free-tier limits (`15 RPM / 500 RPD`). Batched commentary (up to 12 balls/call, paused when 0 viewers are connected) + deterministic `TEMPLATE` fallback is used. Fallback `TEMPLATE` lines are **not** LLM-generated.
- **Google AI Studio manual check:** Confirm project billing is disabled and inspect actual live project quota console before submission.
- **Single-instance in-memory state:** Chat/Q&A rate limiters, Q&A cache, WS room registry, and simulator scheduler are single-instance only.
- **Free-tier hosting sleep:** Render free-tier web services sleep after inactivity (30–60s cold start, dropped WS). Reconnect replay (`/ws?matchId=demo&since=<seq>`) recovers missed balls on wake, but strict 24/7 uninterrupted simulation requires always-on hosting.
- **Unverified manual checks:** Visual accessibility audit with a screen reader (NVDA/VoiceOver), axe-core pass, mobile on-screen keyboard ergonomics on a physical phone, and live Render + Neon deployment checks (Phase P10).
