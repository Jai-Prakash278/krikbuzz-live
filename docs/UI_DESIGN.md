# Krikbuzz Live — Frontend Design System (Phase UI3.1)

This document describes the single unified dark sports broadcast design foundation powering Krikbuzz Live.

## 1. Token Sources (Single Source of Truth)
- **CSS Variables & Tailwind v4 `@theme`:** [frontend/src/index.css](../frontend/src/index.css)
- **Ant Design v6 Theme Config:** [frontend/src/lib/theme.ts](../frontend/src/lib/theme.ts) (`KB_TOKENS` + `krikbuzzTheme`)

### Core Palette
| Role | Hex | Usage |
| --- | --- | --- |
| Background | `#080D18` | App canvas |
| Primary Surface | `#101828` | Cards & panels |
| Elevated Surface | `#172235` | Popovers, dropdowns, active controls |
| Inset Surface | `#0B111E` | Inputs, score boxes, nested tiles |
| Border / Hover | `#243248` / `#334663` | Hairline separation |
| Text (Primary / Secondary / Muted) | `#F8FAFC` / `#CBD5E1` / `#94A3B8` | Readable dark hierarchy |
| Brand Green | `#22C55E` (fg `#052E16`) | Primary actions, live indicator, `FOUR` |
| AI Violet | `#A78BFA` | AI actions & provenance pills |
| India Accent | `#38BDF8` | `IND` badge & `SIX` delivery marker |
| Australia Accent | `#FACC15` | `AUS` badge |
| Wicket / Error | `#EF4444` | Wickets, offline/error states |
| Extras / Warning | `#F59E0B` | Wides, no-balls, reconnecting |

## 2. Self-Hosted Typography
No external CDN requests are made at runtime. All webfonts are served from `frontend/public/fonts/` under **SIL Open Font License 1.1** (see [LICENSES.md](../frontend/public/fonts/LICENSES.md)):
- **`Inter`** (variable `400..700`, `48.4 kB` woff2) — UI, body, tables, controls.
- **`Barlow Condensed`** (`700` & `800`, `44.9 kB` total woff2) — prominent scores & display headings (`.kb-display`).
- Tabular numerals (`.kb-tabular` / `tabular-nums`) are mandatory for scores, overs, rates, and sequence numbers.

## 3. Brand Assets
- Original inline SVG mark: [BrandLogo.tsx](../frontend/src/components/common/BrandLogo.tsx) (`full`, `compact`, `icon`) — emerald cricket ball + seam arcs on obsidian rounded square.
- Matching inline SVG favicon in [frontend/index.html](../frontend/index.html).

## 4. Shared Visual Primitives (`frontend/src/components/common/`)
- `BrandLogo` — wordmark + cricket-ball emblem.
- `TeamBadge` — monogram shield (`IND` sapphire, `AUS` gold, neutral slate fallback).
- `ContentSourceBadge` — `AI GENERATED`, `AI GROUNDED`, `DATA SUMMARY`, `DATA ANALYSIS`, `DATA ANSWER`, `TEMPLATE` (never presents fallback as Gemini-generated).
- `OutcomePill` — semantic markers for all 9 `DeliveryOutcome` values (`0`, `1`, `2`, `3`, `4`, `6`, `W`, `Wd`, `Nb`) with `aria-label` + `title`.
- `ConnectionStatusBadge` — authoritative WS states (`Live`, `Connecting`, `Reconnecting`, `Stale`, `Offline`, `Disconnected`).
- `SurfaceCard` (`default` / `elevated` / `inset` / `ai` / `team`), `SectionHeader`, `EmptyState`.

## 5. Accessibility & Motion Rules
- Visible `2px` emerald `:focus-visible` outline on all interactive elements.
- `prefers-reduced-motion: reduce` disables animations (`kb-score-flash`, `kb-live-pulse`) and transitions (`.kb-btn`).
- Motion durations: `--kb-motion-fast: 120ms`, `--kb-motion-standard: 180ms`, `--kb-motion-surface: 240ms`.
- Never convey essential meaning exclusively through color.

## 6. Home Page Structure (Phase UI3.2)
- **Container & Rhythm:** Single centered `max-w-7xl` layout reusing `AppHeader`, `SurfaceCard`, `getTeamAccentClasses`, and `ErrorState`.
- **No WebSocket on Home:** Uses TanStack Query against `GET /api/matches`, `GET /api/matches/:id/predictions/window`, `GET /api/matches/:id/leaderboard`, and read-only `GET /api/matches/:id/innings-summaries` (2nd innings / completed only; **zero AI calls**, **never** fabricates a 1st innings score from `targetRuns - 1`).
- **Desktop Composition (`>= 1024px`):** Hero + actions → 2-col preview (`1.48fr` Featured Live Match card, `1fr` Next-Over Prediction + Top-3 Fan Leaderboard) → 6-card feature grid (violet `Understand the game.` card) → Bottom CTA banner → Compact disclaimer footer.
- **Mobile Composition (`< 640px`):** Compact header → Hero → Stacked team score rows → Prediction preview → Bottom CTA → Compact footer (leaderboard preview & feature grid omitted on compact mobile; accessible in Match Centre).
- **Intentional deviations from Stitch mockup:**
  - Prediction preview uses the **real** 3-bucket contract (`0–5`, `6–10`, `11+`, `+10 / +3 / 0 pts`), **not** the mockup's illustrative `0–5 / 6–9 / 10–14 / 15+` or `+50 pts`.
  - No preselected prediction bucket and no invented over number (falls back to `Predict the Next Over` if the window endpoint is unavailable).
  - Preview bucket links navigate to `/match/:id` instead of submitting predictions directly from Home.
  - Real API leaderboard rows (or `Be among the first fans to earn prediction points.`) replace illustrative mockup names.
  - Shows truthful `offline` notice (`navigator.onLine`) and pauses Home queries when offline; displays cold-start hint after `3s`.

## 7. Live Match Centre (Phase UI3.3)
- **Layout & Proportions:** Centered `max-w-7xl` container with `LiveScoreboard` → `RecentDeliveries` → desktop two-column grid (`1.52fr` main tabs / `1fr` engagement sidebar: `PredictionPanel`, `LeaderboardPanel`, `FanChatPanel`).
- **Single Connection Badge:** `AppHeader` displays `ConnectionStatusBadge` on `sm+` viewports; `LiveScoreboard` renders it only on `< sm` to avoid duplicate live badges while keeping retry accessible at every width.
- **Scoreboard & Chase Math:**
  - Two side-by-side team cards (`TeamBadge`, `getTeamAccentClasses`, `Barlow Condensed` scores, `tabular-nums`).
  - Respects actual `battingTeamShortName` (and `firstInningsSummary.battingShortName`) across both `LiveScoreboard` and `liveMatchReducer` — never assumes `teamA` bats first.
  - Uses integer `legalBalls` for remaining balls & chase status (handles target reached, all out, `0` balls left, undefined RRR → `—`). Never fabricates a 1st-innings score from `targetRuns - 1`.
  - Shows verified `Last Batter` (`runs(balls)`) and `Last Bowler` (`wkts/runs`) computed from `cycleBalls` via `buildInningsScorecard` (explicitly labeled as last-delivery participants, never assuming current striker).
- **Recent Deliveries (`RecentDeliveries.tsx`):**
  - Groups `OutcomePill` markers by `(cycleNumber, inningsNumber, overNumber)` in exact sequence order, preserving illegal deliveries without advancing legal ball counts.
  - Scroll-friendly on mobile: tracks whether the user is near the latest ball before auto-scrolling; exposes a `Latest →` jump button when scrolled back.
- **Commentary Feed (`CommentaryFeed.tsx` + `commentaryUtils.ts`):**
  - Local client-side filter controls (`All`, `Boundaries` = `FOUR`/`SIX`, `Wickets` = `isWicket`) — zero extra API calls and zero effect on match state or WebSocket cursor.
  - Truthful end-of-over banners: only emits a full over summary (runs including extras, wickets, extras, score) when the over starts cleanly at its boundary and has exactly `6` legal deliveries. Mid-over innings endings emit `End of Innings N` (with totals omitted if loaded history is partial).
  - Subtle `kb-ai-upgrade` highlight when commentary upgrades in place from `TEMPLATE` to `AI` (stable `${cycleNumber}-${seq}` key, zero duplicates).
  - Subtle amber row tint added for `WIDE` / `NO_BALL` alongside emerald (`FOUR`), sky (`SIX`), and red (`WICKET`).
- **Engagement Sidebar & Mobile Tabs:**
  - Single mounted instance of every stateful panel (no duplicate desktop/mobile DOM or extra WebSocket connections).
  - Violet accent on `Ask the Match` / `Ask AI` tab icon; arrow/Home/End keyboard navigation with `scrollIntoView` for mobile tab overflow.
  - `FanChatPanel` uses a bounded responsive scroll region (`min-h-[260px] max-h-[420px]`) with `tabIndex={0}` for keyboard scrolling.
- **Micro-Interactions (`index.css`):**
  - `kb-score-flash` (`220ms`) on batting team score change, `kb-ball-enter` (`180ms`) on latest delivery marker, `kb-ai-upgrade` (`240ms`) on AI commentary row — all disabled under `prefers-reduced-motion: reduce`.
- **Known Limitations / Notes:**
  - No separate Match Centre Stitch reference screenshots were attached in the UI3.3 prompt turn; visual direction follows the approved UI3.1 design system and UI3.2 Home aesthetic.
  - Full internal redesigns of `ScorecardPanel`, `AnalyticsPanel`, `InningsSummaryPanel`, `PlayerPerformancePanel`, and `AskMatchPanel` are intentionally deferred to subsequent phases (UI3.4+).


