# NetTopo Maps — Changelog

## v1.0.1 — 2026-12-28

### Security Maintenance Update (`vite` `6.4.6`)
- [SECURITY] **Upgrade `vite` to `6.4.6` (`package.json`, `package-lock.json`)**: Updated `vite` in `devDependencies` from `^6.2.3` to `^6.4.6` (locked at `6.4.6`) to resolve the critical dev-server remote code execution (RCE) advisory affecting `vite < 6.4.6` when the development server is exposed to the network. Production Docker runtime deployments are unaffected because `devDependencies` are pruned (`npm prune --omit=dev`) during the multi-stage build.
- [IMPROVEMENT] **Patch Release `v1.0.1` (`src/version.ts`, `package.json`, `package-lock.json`, `README.md`, `README_UK.md`)**: Bumped version from `v1.0.0` to `v1.0.1` across application metadata, lockfile, badges, and documentation.

## v1.0.0 — 2026-12-22

### Stable v1.0.0 Release & Ticket-Ready Device Popover Copy (`Hostname (IP)`)
- [IMPROVEMENT] **Single-Line Ticket-Ready Copy Format in Device Popover (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Replaced the verbose multi-line copy output (`Host: ...\nIP: ...\nPing: ...`) in the device popover header with a compact single-line `${hostname} (${ip})` format (falling back to `${hostname}` when no IP address is assigned), making it immediately ready to paste into incident tickets and chat messages while preserving the full customer details copy action in Customer popovers.
- [IMPROVEMENT] **Self-Explanatory `Host (IP)` Copy Pill & All-Locale Tooltips (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Restyled the top-right device popover copy button as a compact pill showing the copy icon alongside a concise `Host (IP)` label on desktop (`>= 640px`, `hidden sm:inline`) and icon-only on mobile (`< 640px`), added localized `copyHostAndIp` tooltips explaining the exact format across all six locales (`EN`, `UA`, `RU`, `PL`, `DE`, `ES`), and kept the brief emerald checkmark / `"Copied!"` confirmation state on click.
- [IMPROVEMENT] **Stable Release `v1.0.0` (`src/version.ts`, `package.json`, `package-lock.json`, `README.md`, `README_UK.md`)**: Promoted NetTopo Maps from `v1.0.0-rc.3` to the first stable **`v1.0.0`** release across application version metadata, lockfile, badges, and documentation.

## v1.0.0-rc.3 — 2026-12-16

### Map Notes Auto-Sizing, Resizing, Size Locking, Overflow Tooltip, Mobile Read-Only View & Note Edit Modal Polish
- [FIX] **Responsive Mobile Layout Across All Modals (`src/components/modals/*.tsx`, `src/components/NetworkMapCanvas.tsx`)**: Audited and updated all 27 modal components plus the 4 inline catalog pickers on the canvas for `< 768px` mobile viewports while preserving desktop layouts: switched modal height caps to dynamic viewport units (`max-h-[92dvh]`, `dvh`), pinned headers and footers (`shrink-0`, `min-w-0 truncate` titles) so primary actions and close buttons are never clipped, added `overscroll-contain` internal body scrolling, converted fixed 2/3/4-column form and option grids (`grid-cols-2`, `grid-cols-3`, `grid-cols-4`) to stack cleanly on mobile (`grid-cols-1 sm:grid-cols-*`), stacked modal toolbars (`flex-col sm:flex-row`), made modal tab strips horizontally scrollable (`overflow-x-auto whitespace-nowrap`), and wrapped modal data tables in `overflow-x-auto` containers.
- [FIX] **Locked `100dvh` Mobile Viewport & Isolated Internal Scrolling (`src/index.css`, `src/App.tsx`, `src/components/LoginPage.tsx`, `src/components/Header.tsx`, `src/components/Sidebar.tsx`, `src/components/NetworkMapCanvas.tsx`, `NoteViewerModal.tsx`, `NoteModal.tsx`, `SettingsModal.tsx`)**: Locked `html, body, #root` to `height: 100%; overflow: hidden; overscroll-behavior: none;` and switched the app shell to `h-[100dvh] w-full overflow-hidden flex flex-col` with `min-h-0` containment so mobile browsers never scroll or rubber-band the top header or map toolbar off-screen, while keeping Sidebar lists, Ports/Ping popovers, and modals smoothly scrollable via `overflow-y-auto overscroll-contain`.
- [NEW] **Mobile Read-Only Canvas (`< 768px`) (`NetworkMapCanvas.tsx`, `src/utils/useIsMobile.ts`)**: Enforced read-only canvas mode on mobile viewports below `768px` (`isNarrowMobile`), disabling node/note dragging, zone/note resizing, marquee selection, link creation, and desktop edit modals so touch gestures stay strictly dedicated to panning, pinch-to-zoom, and tapping hosts/notes without altering saved desktop edit preferences.
- [IMPROVEMENT] **Responsive Mobile Bottom-Sheet Device Popover & Sticky Ports Table (`SmartNodePopover.tsx`, `NetworkMapCanvas.tsx`)**: On screens `< 768px`, rendered host details (Ports / Ping Log, UPS telemetry, and Customer info) as a fixed bottom sheet (`inset-x-2 bottom-2 max-h-[82dvh]`) with tap-to-close backdrop and truncated header titles so long hostnames never push the `X` close button off-screen. Added dedicated 2D scrolling (`flex-1 min-h-0 overflow-auto`) on the Ports table with compact mobile padding, `whitespace-nowrap` badges/speeds, a sticky left `#` port column during horizontal scroll, and scrollable Ping Log containment while preserving desktop (`>= 768px`) floating popover placement untouched.
- [IMPROVEMENT] **Single-Row Mobile Canvas Toolbar & Mobile Menu Elements Theme (`NetworkMapCanvas.tsx`, `Header.tsx`, `App.tsx`, `src/utils/canvasTheme.ts`, `src/locales/*`)**: Eliminated horizontal scrolling on `< 768px` by hiding desktop-only controls (`Editing`, `Guides`, `+ Place`, `Map Background`, `Zoom +/-`), moving the per-map **Map Elements** theme switcher (`Auto / Light / Dark`) into the top-right `⋮` mobile menu, and fitting `Search on map...` (`flex-1 min-w-0`), `Fit to view`, and icon-only `Download map` into one clean row.
- [NEW] **Mobile Note Viewer Modal & Quick Text-Only Edit (`NoteViewerModal.tsx`, `MapNote.tsx`, `NetworkMapCanvas.tsx`, `src/locales/*`)**: Tapping any note on mobile (`< 768px`) opens a responsive **Note Viewer Modal** displaying the full untruncated text with clickable URLs/phone numbers, a one-tap **Copy** button with visual confirmation, and—for users with edit permissions on the active map—a compact **Edit** toggle for quick text-only editing (`textarea` + `Cancel` / `Save`) without exposing styling, lock, or resize controls.
- [FIX] **Tight Content Auto-Sizing & Legacy Migration (`MapNote.tsx`, `NetworkMapCanvas.tsx`, `NoteModal.tsx`, `src/utils/noteUtils.ts`, `server.ts`, `src/utils/demoSeed.ts`)**: Removed hardcoded oversized default `width`/`height`/`min-height` values on map notes so unresized notes (`width == null && height == null`) fit their text tightly (`w-fit h-fit max-w-[360px]`, `px-3.5 py-2.5`) in both world-scale and `Dynamic size` modes. Added explicit `customSize?: boolean` tracking and normalized legacy notes without `customSize: true` so existing oversized notes automatically migrate to content auto-fit.
- [NEW] **Interactive Corner Resize Handles, `Dynamic size` 1:1 Tracking & Size Lock (`MapNote.tsx`, `NetworkMapCanvas.tsx`, `src/types.ts`)**: Added 4 corner resize handles (`nw`, `ne`, `sw`, `se`, `minWidth: 80px`, `minHeight: 36px`) in Edit mode when `!note.sizeLocked`, supporting double-click on any handle to reset to auto-fit. Implemented zoom-aware world-space vs. screen-space resize deltas with center-origin compensation so `Dynamic size` notes track the cursor 1:1 at any zoom, plus a quick `Lock`/`Unlock` size toggle on the note card (`sizeLocked?: boolean`) to prevent accidental resizing while dragging.
- [NEW] **Truncated Overflow Fade & Full-Text Hover Tooltip (`MapNote.tsx`)**: When a manually resized note is smaller than its text, clipped content renders cleanly (`overflow-hidden`) with a subtle bottom fade (`•••`) indicator and opens a portaled floating tooltip on hover showing the complete untruncated note text.
- [IMPROVEMENT] **Note Edit Modal Restyle & All-Locale i18n (`NoteModal.tsx`, `src/locales/*`)**: Updated the modal header from `"Edit"` to localized `"Edit Note"`, replaced hardcoded Cyrillic `"Авто"` and alignment labels with proper i18n keys across all six locales (`de.ts`, `en.ts`, `es.ts`, `pl.ts`, `ru.ts`, `ua.ts`), added 7 quick color preset swatches, grouped `Dynamic size`, `Lock size`, and `"Reset to auto-size"` controls cleanly, and centered the **Preview** note on a dark canvas backdrop without unnecessary scrollbars.
- [IMPROVEMENT] **Release Candidate Update (`src/version.ts`, `package.json`, `package-lock.json`, `README.md`, `README_UK.md`)**: Bumped version from `v1.0.0-rc.2` to `v1.0.0-rc.3`.

## v1.0.0-rc.2 — 2026-12-14

### Per-User Overlap Highlight Toggle & Canvas Info Bar Settings Hint
- [NEW] **Per-User "Highlight overlapping elements" Toggle (`Header.tsx`, `AuthContext.tsx`, `NetworkMapCanvas.tsx`, `server.ts`, `src/types.ts`, `src/locales/*`)**: Added a **Highlight overlapping elements** switch to the user profile dropdown menu alongside **Show green status indicator** and **Auto-fit map on open** (enabled by default). The preference is scoped per logged-in user (`trifle_maps_highlight_overlaps_${userKey}` in `localStorage`) and synced with `/api/auth/preferences` so it persists across sessions without leaking across accounts; when disabled, overlap warning borders/glow on overlapping hosts and notes are suppressed for that user.
- [IMPROVEMENT] **Canvas Info Bar User Settings Hint (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Appended a localized note to the bottom canvas info bar across all six locales (`UA`, `EN`, `RU`, `PL`, `DE`, `ES`) explaining that personal view settings (overlap highlighting, auto-fit) can be changed in the top-right user menu.
- [IMPROVEMENT] **Release Candidate Update (`src/version.ts`, `package.json`, `package-lock.json`, `README.md`, `README_UK.md`)**: Bumped version from `v1.0.0-rc.1` to `v1.0.0-rc.2`.

## v1.0.0-rc.1 — 2026-12-09

### Map Placement vs. Global Database Creation UX Clarity & Release Candidate Milestone
- [IMPROVEMENT] **Canvas Toolbar "Place" Button & Two-Section Dropdown (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Renamed the top canvas toolbar button from `+ Add Element` to `+ Place` (localized across `EN`, `UA`, `RU`, `PL`, `DE`, `ES`) with an explanatory tooltip, removed repetitive verb prefixes from menu items, and grouped the dropdown into two subtly divided sections: **From Database** (`Device`, `UPS`, `GPON / Optic`, `Customer`) and **Diagram Elements** (`Connection`, `Note`, `Zone / Frame`).
- [IMPROVEMENT] **Sidebar Global Equipment Database Clarity & "New / Create" Menu (`Sidebar.tsx`, `src/locales/*`)**: Updated the **Devices** tab tooltip across all six locales to clarify that it represents the global equipment database and supports drag-and-drop placement onto maps; renamed the sidebar `+ Add` button to `+ New` (`Створити` / `Создать` / `Utwórz` / `Erstellen` / `Crear`) with a tooltip explaining that new records are created in the global database without being placed on the active map automatically, and updated all four dropdown items to explicit "Create …" wording.
- [IMPROVEMENT] **Release Candidate Milestone (`src/version.ts`, `package.json`, `package-lock.json`, `README.md`, `README_UK.md`)**: Promoted version from `v0.18.3-beta` to `v1.0.0-rc.1` across application metadata, lockfile, and documentation.
- [IMPROVEMENT] **NetTopo Style Demo Mode Banner (`DemoBanner.tsx`, `LoginPage.tsx`, `App.tsx`)**: Restyled the top Demo Mode banner across both the Login screen and main app header with a `min-h-[38px]` dark amber-brown bar (`bg-[#3a220a]`), `AlertTriangle` icon, centered readable text, and a compact bordered right-side `GitHub` button with an inline Octocat icon.
- [NEW] **Enforced Demo Mode Auto-Logout on Inactivity & Tab Close (`AuthContext.tsx`, `server.ts`, `.env.example`)**: Added configurable `DEMO_IDLE_TIMEOUT_MINUTES` (default `10`) and `DEMO_TAB_CLOSE_TIMEOUT_MINUTES` (default `3`) exposed via `/api/public-config` when `DEMO_MODE=true`. Implemented client-side throttled user interaction tracking (`demo_last_activity_at`), a 15s tab-close heartbeat (`demo_last_seen_at`) checked before restoring saved sessions on boot, and backend idle session expiration excluding silent background polling requests (`/api/maps/:id`, `/api/status`, `/api/ping-status`, `/api/ports-status/*`).

## v0.18.3-beta — 2026-12-04

### Security (DOMPurify), Canvas Fit-to-View UX & Auto-Fit on Open
- [SECURITY] **Pin Transitive `dompurify` to Patched `3.5.1` (`package.json`, `package-lock.json`)**: Identified `jspdf` (`^4.2.1`) as the direct dependency pulling in transitive optional dependency `dompurify` (`^3.3.1`, previously locked at `3.4.17`). Added `"overrides": { "dompurify": "^3.5.1" }` in `package.json` and regenerated `package-lock.json` so `dompurify` resolves to `3.5.1`, resolving GitHub Dependabot alert #1 (`DOMPurify: SAFE_FOR_TEMPLATES bypass`, Moderate, `GHSA-qm7q-q8h9-jg8q` / `CVE-2026-140391`).
- [NEW] **Browser-Local "Auto-fit map on open" Toggle (`Header.tsx`, `AuthContext.tsx`, `NetworkMapCanvas.tsx`, `src/locales/*`)**: Added an **Auto-fit map on open** switch directly below **Show green status indicator** in the User Profile menu, persisted per browser in `localStorage` (`nettopo_auto_fit_map_on_open`, enabled by default). When enabled, opening or switching to a map automatically runs `fitToView` once nodes and canvas dimensions settle without overwriting saved per-map zoom/pan or re-triggering during background polling; when disabled, previously saved per-map zoom/pan is restored as before.
- [IMPROVEMENT] **Fit-to-View Toolbar Icon & Shortcut Tooltips (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Replaced the magnifying glass icon on the fit-all toolbar button with `Maximize`, renamed the button tooltip and bottom shortcut bar label to **Fit to view (F)** / **Вмістити все (F)** across all six UI languages (`EN`, `UA`, `RU`, `PL`, `ES`, `DE`), and added keyboard shortcut hints (`Shift + +`, `Shift + -`) to the adjacent zoom buttons.
- [IMPROVEMENT] **Compatibility & Build Verification (`DownloadMapModal.tsx`)**: Verified `npm ci`, `npm audit` (0 vulnerabilities), TypeScript compilation (`tsc --noEmit`), and Vite/esbuild production bundling (`npm run build`), confirming full compatibility with PDF map export (`jspdf`).

## v0.18.2-beta — 2026-12-03

### Multi-Stage Docker Build (~250–300 MB), Non-Root `su-exec` Entrypoint & Changelog Moved to `docs/`
- [IMPROVEMENT] **Multi-Stage `Dockerfile` (`AS builder` → `AS runtime` on `node:20-alpine`)**: Moved native build dependencies (`build-base`, `python3`, `py3-setuptools`) to the `builder` stage, pruned `devDependencies` (`npm prune --omit=dev`), and removed heavy optional Python/OCR packages (`py3-opencv`, `tesseract-ocr*`, `librsvg`, `py3-*`) from the runtime image, shrinking the final image from ~1.96 GB down to ~250–300 MB. The `runtime` stage installs only minimal runtime `apk` packages (`iputils-ping`, `su-exec`, `ssmtp`) and copies `dist/`, pruned `node_modules/`, `package.json`, `docs/`, `README*.md`, and `ignore_rules.json`. Zabbix port metrics collection automatically uses the built-in native Node.js collector, while optional backend The Dude OCR image recognition is omitted from the slim image.
- [IMPROVEMENT] **Non-Root `node` Runtime & Direct Signal Handling (`docker-entrypoint.sh`, `Dockerfile`)**: Added `docker-entrypoint.sh` to ensure `/app/data` (including `uploads/` and `backups/`) and `/app/logs` exist and have `node` (UID `1000`) ownership without touching read-only bind mounts such as `/app/data/hosts`, then drop privileges via `exec su-exec node`. Replaced `CMD ["npm", "start"]` with `CMD ["node", "dist/server.cjs"]` for clean `SIGTERM`/`SIGINT` graceful shutdown of sessions and SQLite, and added `iputils-ping` so ICMP `ping` works under non-root UID `1000`.
- [FIX] **Move Changelogs to `docs/` to Prevent `./data:/app/data` Volume Shadowing (`docs/changelog_*.md`, `server.ts`, `Dockerfile`, `.dockerignore`)**: Moved `changelog_en.md` and `changelog_uk.md` from `data/` to `docs/`, updated `/api/changelog` to read from `DOCS_DIR`, ensured `docs/` (excluding `docs/src/`) is copied into the runtime image, and kept `data/` strictly for runtime user data (SQLite DB, backups, uploads)—fixing stale changelogs in production and `"Failed to load changelog"` on fresh deployments.
- [FIX] **Lazy `vite` Import for Pruned Production Builds & `.dockerignore` Hardening (`server.ts`, `.dockerignore`)**: Moved the `vite` import inside the `NODE_ENV !== 'production'` branch (`await import('vite')`) so `node dist/server.cjs` starts cleanly after `npm prune --omit=dev` without `devDependencies`, and excluded `data/` alongside global `*.sqlite`, `*.sqlite3`, `*.sqlite-*`, `*.db*`, and `compose*.yaml` / `docker-compose*.yaml` patterns in `.dockerignore`.

## v0.18.1-beta — 2026-12-03

### Smart Alignment Guides, Equal-Spacing Indicators & GHCR Pre-built Docker Deployment
- [NEW] **Smart Alignment Guides & Equal-Spacing Snap (`NetworkMapCanvas.tsx`, `src/utils/smartGuides.ts`, `src/locales/*`)**: Added Photoshop/Figma-style smart alignment guides while dragging nodes in Edit mode (`6px` screen/world-adjusted snap threshold). Snaps only the currently dragged node (never shifting neighboring nodes) to other visible nodes' `left`, `centerX`, `right`, `top`, `centerY`, `bottom` (solid magenta `#ec4899` 1px lines), to the background/canvas center axis when a background image is present (dashed cyan `#06b6d4` 1px lines), and to equal spacing between or next to aligned row/column neighbors with subtle pink spacing ticks.
- [NEW] **Toolbar Magnet Toggle & `Alt` Bypass (`NetworkMapCanvas.tsx`, `src/locales/*`)**: Added a compact Magnet toggle button in the canvas toolbar (visible when `Editing: On`, enabled by default, persisted in `localStorage`) and temporary `Alt`-key snap bypass during dragging; all guide lines clear immediately on `mouseup` / `pointerup` / `blur`.
- [IMPROVEMENT] **Pre-built GHCR Image Deployment & Documentation (`compose.yaml`, `README.md`, `README_UK.md`, `_commands.md`, `_commands_uk.md`)**: Configured `ghcr.io/andsyrovatko/s4k-nettopo-maps:latest` as the default image in `compose.yaml` (keeping local `build:` commented out for source builds), added a **Quick Start (Pre-built GHCR Image — No Git Clone Required)** section and optional `data/hosts` guidance in `README.md` / `README_UK.md`, and updated `_commands.md` / `_commands_uk.md` with `docker compose pull && docker compose up -d`.

## v0.18.0-beta — 2026-12-01

### Automated WAL-Safe SQLite Backups, One-Click Download & Safe GUI Restore
- [NEW] **Backup & Restore Service (`services/backupService.ts`, `services/db.ts`)**: Added non-blocking, WAL-safe SQLite online backups via `better-sqlite3`'s native `db.backup()` writing `.tmp` files to `data/backups/` before atomic rename, configurable automatic scheduler (`BACKUP_ENABLED`, `BACKUP_INTERVAL_HOURS`, `BACKUP_RETENTION_COUNT` in `.env` with GUI overrides in SQLite `settings`), and post-success retention rotation for regular `nettopo_*.db` snapshots.
- [NEW] **Safe Validated Database Restore & HTTP 503 Guard (`services/db.ts`, `services/backupService.ts`, `server.ts`)**: Added `getDb()`, `closeDb()`, `reopenDb()`, and `isDatabaseRestoring()` guard middleware (returning HTTP `503 ERR_DB_RESTORING` to incoming write requests during swap). Every restore validates SQLite magic header, `PRAGMA integrity_check`, and core tables (`maps`, `devices`, `users`) before touching the live database, automatically creates a `pre_restore_*.db` safety snapshot, performs an atomic WAL-safe file swap, and reloads in-memory state, sessions, IP lists, and scheduler timers.
- [NEW] **SuperAdmin Backup API & Settings GUI (`server.ts`, `DatabaseBackupSection.tsx`, `SettingsModal.tsx`, `src/locales/*`)**: Added `SUPER_ADMIN`-only REST endpoints (`GET /api/admin/backups`, `PUT /api/admin/backups/config`, `POST /api/admin/backups/now`, `GET/DELETE /api/admin/backups/:filename`, `POST /api/admin/backups/restore/upload`, `POST /api/admin/backups/restore/:filename` with path-traversal protection and `DEMO_MODE` blocks), a **Database Backups & Restore** section in Settings with **Backup Now**, **Backup & Download**, file upload/server restore confirmations, and full translations across `EN`, `UA`, `RU`, `PL`, `ES`, and `DE`.

## v0.17.0-beta — 2026-12-01

### SQLite Persistent Storage Engine (`better-sqlite3`) & Atomic JSON Migration
- [NEW] **SQLite Storage Layer (`services/db.ts`)**: Replaced flat JSON persistence with `better-sqlite3` (`data/nettopo.db`) configured with `WAL` journal mode, `synchronous = NORMAL`, and `foreign_keys = ON`. Dedicated tables now store `users`, `groups`, `categories`, `maps` (preserving optimistic locking `revision`), `devices`, `settings`, `sessions`, `ip_whitelist`, `ip_blacklist`, `ping_logs`, and `audit_logs` with timestamp indexes and synchronous transactional updates.
- [NEW] **Automatic One-Time JSON Migrator (`services/migrateFromJson.ts`)**: On first startup when `data/nettopo.db` is empty (excluding `DEMO_MODE`), automatically discovers `data/nettopo_maps.json` or `data/nettopo_maps.json.def`, plus `data/maps/**/*.json`, `sessions.json`, `ip_whitelist.json`, `ip_blacklist.json`, and `ping-logs.json`, imports everything inside a single atomic SQLite transaction, and safely preserves migrated legacy JSON files as `*.migrated.bak`.
- [IMPROVEMENT] **In-Memory Demo Isolation & SQL Log Pruning (`server.ts`, `build_index.py`, `services/dude_ocr_service.py`)**: `DEMO_MODE=true` now uses an isolated `:memory:` SQLite instance without touching disk, periodic TTL/cap cleanup for `ping_logs` and `audit_logs` runs via indexed SQL `DELETE` statements, and Python helpers read device catalogs directly from `data/nettopo.db` (with JSON fallback).

## v0.16.6-beta — 2026-12-01

### White-Label Customer Subcategories, Sidebar Map Sorting & Category Ordering
- [IMPROVEMENT] **White-Label Customer Subcategory Keys (`types.ts`, `server.ts`, `categorization.ts`, `CustomerModal.tsx`, `i18n.ts`)**: Replaced legacy provider-specific customer subcategory keys (`homenet_hi`, `studnet_sti`, `leased_line_ll`, `radio_line_rc`) with neutral keys (`residential`, `campus`, `leased_line`, `wireless`) and updated dropdowns, device categorization filters, and localized labels.
- [NEW] **Sidebar Map Sorting Toggle (`Sidebar.tsx`, `i18n.ts`)**: Added a persistent per-user sorting control on the **Maps** tab (**By Name** / **By Date**) that sorts maps strictly within each category and subcategory while keeping category order untouched.
- [NEW] **Custom Category Ordering (`CategoriesManagementModal.tsx`, `categorySort.ts`, `server.ts`)**: Added drag-and-drop handles and Up/Down reorder buttons in **Map Categories** for `ADMIN`/`SUPER_ADMIN`, persisted via the category `order` field and `PUT /api/map-categories/reorder`, and applied to the Sidebar tree with alphabetical fallback.

## v0.16.5-beta — 2026-11-27

### Per-Node UPS Charger Customization
- [NEW] **Per-Node Charger Override (`types.ts`, `NodeEditModal.tsx`, `i18n.ts`)**: Added optional `upsChargerOverride?: string` to `MapNode` (stored only inside `data/maps/*.json` without mutating the global UPS device template). Editing a device-linked UPS node in `NodeEditModal` now displays a localized **"Charger (for this location)"** section with quick-select preset chips (`Default`, `2A`, `3A`, `4A`, `5A`, `2×5A`, `4A + 3A`, `4A + 5A`, `None`) and a free-text input for custom charger setups.
- [NEW] **Active Charger Display on Map Card & Popover (`TopologyNode.tsx`, `NetworkMapCanvas.tsx`, `upsTelemetry.ts`)**: Added `resolveEffectiveUpsCharger` and `parseChargerString` to resolve the effective charger configuration (per-node override or global device default), rendering it as a compact badge on the UPS card when configured and in the UPS telemetry popover (including parsed wattage and estimated charge time).

## v0.16.4-beta — 2026-11-27

### Log Tabs Discovery, Localized Tab Labels & Modal Header Fix
- [FIX] **Predictable `.log` Discovery (`server.ts`)**: Updated `GET /api/logs/files` to always return all canonical log files (`action.log`, `audit.log`, `ping.log`, `sync.log`, `ip.log`, `auth.log`) in canonical order even before a file has entries on disk, followed alphabetically by any custom `*.log` files in `/logs`.
- [FIX] **Guaranteed Non-Empty Localized Log Tab Labels & Modal Header (`LogsModal.tsx` & `i18n.ts`)**: Added `actionLogs`, `auditLogs`, `syncLogs`, `authLogs`, updated `pingLogs` / `ipLogs`, and added `logsSubtitle` across `UA`, `EN`, and `RU` translations with non-empty fallbacks (and `<name>.log` fallback for custom logs) so tab buttons never render blank and the modal title and subtitle match the active language.

## v0.16.3-beta — 2026-11-27

### Dynamic Logs Discovery, 6-Month Log Retention & Persistent Idle-Based Sessions
- [NEW] **Dynamic Log File Discovery & Instant Tab Switching (`LogsModal` & `server.ts`)**: Added `GET /api/logs/files` and `GET /api/logs/:filename` to dynamically discover and parse all `*.log` files in `/logs` (including `action.log`, `ping.log`, `sync.log`, `audit.log`, `auth.log`, `ip.log`, and any custom `.log` files). Log tabs render in a single horizontally scrollable row with per-tab entry caching for instant switching and windowed DOM pagination (`250` rows + `"Load older entries"`).
- [NEW] **Configurable 6-Month Log Retention (`logRetentionMonths`)**: Replaced the fixed day presets in `SettingsModal` with a configurable `1–60` months setting (default `6` months). `pruneLogs()` now runs on server startup and every 24 hours, atomically pruning old entries across all `*.log` files in `/logs` as well as `ping-logs.json` and `db.logs`.
- [NEW] **Persistent Sessions & Idle-Based Expiration (`data/sessions.json`)**: Active user sessions are now persisted atomically to `data/sessions.json` and restored on server startup so container restarts no longer log users out. Session lifetime is evaluated against `lastActivityAt` (inactivity timeout), and silent background polling requests (`X-Background-Poll: 1`) no longer reset the idle timer.

## v0.16.2-beta — 2026-11-27

### Optimistic Concurrency (`409 Conflict`), 3-Way Delta Merge & Unified Save Pipeline
- [NEW] **Optimistic Concurrency & 3-Way Map Merge (`revision` / `baseRevision`)**: Added a monotonically increasing `revision` field to every map (`NetworkMap`), enforced `baseRevision` checks in `PUT /api/maps/:id` (returning `409 ERR_MAP_REVISION_CONFLICT` with `latestMap` instead of blindly overwriting concurrent edits), and added `mergeMapConflict` (`src/utils/mapMerge.ts`) to automatically merge local additions/edits/deletions onto `latestMap` and retry once.
- [NEW] **Unified Save Pipeline, Retry Toast & Audit Logging**: Routed every map mutation in `NetworkMapCanvas` through `persistMapToServer` with a visible `"Save failed — retrying..."` / error banner on transient failures, and logged every map save (`mapId`, `username`, `revision`, `nodesCount`, `linksCount`) to `logs/audit.log` alongside atomic `.tmp` + `fsync` + `renameSync` writes.

## v0.16.1-beta — 2026-11-27

### Canvas Drag Precision, Atomic Batch Add & Polling Race Fixes
- [FIX] **Exact Node Drag Placement Without Neighbor Repulsion**: Fixed double-fired `mouseup` commit in `NetworkMapCanvas` (which could revert `draggedNodeId` to stale coordinates) and removed the dynamic note collision-repulsion pass so manually dragged nodes stay at the exact release coordinates without pushing neighbors.
- [FIX] **Background Map Polling Race Condition**: Fixed `AuthContext.updateLocalMap` accidentally triggering a `GET /api/maps/:id` race on local edits, and guarded the 5-second background sync with `isDraggingRef`, `inFlightSavesRef`, `pollStartedAt`, a 4-second `lastLocalMutationAt` window, and atomic `persistMapToServer` `updatedAt` synchronization.
- [FIX] **Atomic Batch `"Add All to Map"` Grid Placement**: Wired an explicit `onBatchAddDevices` prop from `Sidebar` through `App` into `NetworkMapCanvas` with `mapRef.current`, unique node IDs, and clamped grid-origin coordinates (`col = i % 3`, `row = Math.floor(i / 3)`, `260px × 95px` spacing) so batch-added hosts never stack on top of each other.
- [FIX] **Centered Sidebar Drag-and-Drop Coordinates**: Updated `handleCanvasDrop` to compute exact world coordinates `(e.clientX - rect.left) / zoom - pan.x` and center the dropped node card (`- nw / 2`, `- nh / 2`) immediately without waiting for background polling.

## v0.16.0-beta — 2026-11-27

### Canvas UX, Live Multi-User Sync, Zoom Accuracy & White-Labeling
- [FIX] **Portaled `+ Add Element` Dropdown & 14" Laptop Responsiveness**: Moved the `+ Add Element` dropdown to a `createPortal(..., document.body)` overlay with fixed viewport coordinates so it is never clipped by toolbar overflow, and tuned `Header` and `NetworkMapCanvas` toolbar padding, gaps, and responsive labels so all controls fit cleanly on `1280px–1440px` laptop viewports without horizontal scrollbars.
- [FIX] **Single-Source-of-Truth Device Status & Anti-Cache Headers**: Stripped stale node status snapshots on `server.ts`, resolved `unknown` vs. `down` states strictly from global `devices`, added `Cache-Control: no-store` headers across `/api/*` endpoints with `etag` disabled, and added `cache: 'no-store'` + `visibilitychange` / `focus` device polling.
- [FIX] **Cursor-Centered Mouse-Wheel Zoom & Cross-Browser Normalization**: Rewrote `handleZoomChange` and `handleWheel` with `zoomRef`/`panRef`, sub-pixel `clampPan` precision, and `e.deltaMode` normalization (Firefox line-mode vs. Chrome/Edge pixel-mode) so zooming stays strictly pinned under the cursor across all browsers.
- [NEW] **Live Map Sync Without `F5`**: Added `GET /api/maps/:id` on `server.ts`, fresh map fetching when switching maps, and lightweight 5-second + tab-focus map revision syncing (`updatedAt`/element counts) in `NetworkMapCanvas` so concurrent edits and deletions appear automatically.
- [NEW] **Environment-Driven White-Labeling & Cleanup**: Added `.env` branding variables (`APP_NAME`, `APP_SHORT_NAME`, `APP_SUBTITLE`, `ALERT_PREFIX`), exposed `GET /api/branding`, wired `Header`, `LoginPage`, `WhatsNewModal`, `ReadmeModal`, and `document.title` to configured branding, and sanitized remaining hardcoded ISP/infrastructure placeholders across code, templates, and docs.

## v0.15.1-beta — 2026-11-26

### Mobile Portrait & Landscape Layout Fixes
- [FIX] **Mobile Portrait & Landscape Sidebar Overlay Drawer**: Added `useIsMobile` detection (`width < 768px` or `height <= 500px` with `pointer: coarse`) so phones in both portrait and landscape always render `Sidebar` as a fixed overlay drawer (`w-[84vw] max-w-[340px]` in portrait, `w-[320px]` in landscape) with a tap-to-close backdrop (`bg-black/50`) and completely disabled/hidden drag-resize handle.
- [FIX] **Viewport Height Lock & Orientation Scroll Reset**: Replaced `h-screen` with `h-[100dvh] max-h-[100dvh]` in `App.tsx`, made `Header` `sticky top-0 z-30`, added `orientationchange` / `resize` scroll resets (`window.scrollTo(0, 0)`), and enforced `overflow-x: hidden` on `html, body, #root` to prevent header shifting or horizontal overflow strips after rotating the device.
- [FIX] **README Cross-Links**: Fixed command reference links in `README.md`, `README_UK.md`, and `README_RU.md` to point to `_commands.md`.

## v0.15.0-beta — 2026-11-26

### Safe Batch Device Placement & Map Elements Toolbar Clarity
- [NEW] **Multi-Device Selection & Batch Add (`Add device to map` Modal)**: Added `"On map"` badges to devices already placed on the active map (automatically skipped by batch actions), per-row checkboxes (capped at 50) with an **`Add Selected (N)`** action, and Smart Grid Placement (3-column layout, `260px × 95px` spacing) centered in the current viewport.
- [NEW] **Guarded Filtered Batch Add (Modal & `Devices` Sidebar)**: Added **`Add All Filtered (N)`** / **`+ Add all to map (N)`** and per-category **`Add All (N)`** / **`+ Add all`** actions that appear **only** when the search query has `>= 2` characters and matches `1–50` unplaced devices (`MAX_BATCH_ADD = 50`). Queries matching `> 50` devices display a narrow-search hint instead, and adding `> 15` devices prompts for confirmation.
- [IMPROVEMENT] **Localized `Map Elements:` Toolbar Label**: Renamed `"Elements:"` before the `Auto / Light / Dark` segmented control on the canvas toolbar to localized **`Map Elements:`** / **`Елементи карти:`** / **`Элементы карты:`** with an explicit tooltip clarifying that the theme applies only to nodes and badges on the current map.

## v0.14.9-beta — 2026-11-25

### Authentication Security, Brute-Force Protection & Login Feedback
- [SECURITY] **Separated User Lockout vs. Unknown-Login IP Ban**: Wrong-password attempts for existing accounts now increment only that user's `failedLoginAttempts` counter and lock only the user account (`blockType: 'user'`), without incrementing the IP's unknown-login counter or banning the IP. Non-existent username attempts are tracked per IP (`ipFailedAttempts`) and trigger an IP ban (`blockType: 'ip'`) when the threshold is reached.
- [FIX] **Eliminated Duplicate Telegram Alerts**: Removed duplicate notification dispatch so each failed login attempt sends exactly one Telegram alert (`Attempt: X/Y`), and reaching the limit sends a single `User Blocked!` or `IP Address Blocked!` alert.
- [NEW] **Configurable Attempt Reset Window (`attemptResetMinutes`)**: Added a `Reset failed attempts counter after (minutes)` security setting (`1–1440`, default `15`) in `SettingsModal` and `server.ts` that automatically resets both user and per-IP failed attempt counters after inactivity, and resets user counters immediately upon successful login.
- [IMPROVEMENT] **Remaining Attempts & Lockout Feedback on Login Page**: `/api/auth/login` now returns `remainingAttempts`, `attemptsUsed`, `maxAttempts`, `blocked`, `blockType`, and `remainingMinutes`, displayed directly in the localized error banner on `LoginPage` (`EN`/`UK`/`RU`).

## v0.14.8-beta — 2026-11-20

### Map Canvas Catalog Pickers, Hint Bar & README Viewer
- [NEW] **`+ Add Element -> Add Customer` Picker**: Added `Add Customer` right before `Add Link` in the `+ Add Element` menu, opening a searchable catalog modal listing global `Customers` devices with subcategory badges (`Homenet (HI)`, `Studnet (STI)`, `Leased Line (LL)`, `Radio Line (RC)`, `Other`).
- [IMPROVEMENT] **Unified `Add GPON / Passive Optic` with Global Catalog**: Changed `+ Add Element -> Add GPON / Passive Optic` to open a searchable catalog picker referencing global `GPON / Passive Optic` devices (instead of creating detached map-only nodes), while preserving `Add Link` directly after `Add Customer`.
- [IMPROVEMENT] **Redesigned Canvas Info Bar**: Updated the bottom-left floating hint card with a `Drag & Drop` Devices tip and `<kbd>` shortcut chips (`Ctrl + Click`, `F`, `Shift + F`, `Shift + +/-`).
- [NEW] **Interactive `README.md` Documentation Modal**: Added `GET /api/readme` in `server.ts` and made the `TM` header logo clickable to open `ReadmeModal` with rendered Markdown, language jump buttons, and light/dark theme support.

## v0.14.7-beta — 2026-11-20

### Map Canvas Edit Mode
- [IMPROVEMENT] **Per-User Persistent Edit Mode (`Editing: Off` / `Editing: On`)**: Refactored the `Locked` / `Unlocked` toolbar button in `NetworkMapCanvas` into a clear **Edit Mode** toggle (`Lock` + `Editing: Off` when locked; `Pencil` + `Editing: On` with an amber active highlight when unlocked), with descriptive tooltips and automatic hiding for Read-Only (`RO`) users.
- [IMPROVEMENT] **Default Locked & Isolated `localStorage` Persistence**: Canvas editing now defaults to disabled (`Editing: Off`) for every user and persists strictly per user in `localStorage` (`nettopo_maps_edit_mode_${user.id}`), surviving `F5` reloads and map switches without affecting or broadcasting lock state to other connected users.

## v0.14.6-beta — 2026-11-20

### Map Canvas & Edit Modals UX
- [NEW] **Per-User, Per-Map Canvas Elements Theme (`Auto` / `Light` / `Dark`)**: Replaced the single-direction `Force Light Elements on Map Canvas` checkbox in `BackgroundModal` with a 3-state segmented control (`Auto` | `Light` | `Dark`) in the top-left map canvas toolbar, available to all roles (`RW` and `RO`) and persisted in `localStorage` per user and map (with fallback to legacy `bgForceLightElements`).
- [IMPROVEMENT] **Selectable & Copyable Modal Labels**: Removed `select-none` from labels, descriptions, and modal wrappers across edit modals (`BackgroundModal`, `NoteModal`, `ZoneModal`, `NodeEditModal`, `CustomerModal`, `UserModal`, `DownloadMapModal`, `PonOpticModal`) and applied `select-text` so text can be highlighted and copied with the mouse.

### Access Management (`USERS` List)
- [IMPROVEMENT] **Hierarchical Role Sorting & Tier Dividers**: Sorted users in `AccessManagementModal` strictly by privilege tier (`isRoot` pinned first, then `SUPER_ADMIN` through `NO_ACCESS`) and alphabetically by `username` within each tier, separated by compact tier header dividers with user counts and colored left row borders.
- [NEW] **Semantic Role & Group Badges**: Added color-coded role pills (including `ROOT`) and displayed each user's directly assigned group pills with a `+N inherited` indicator under their name.

## v0.14.5-beta — 2026-11-20

### Map Background Floor / Tile Repeater
- [NEW] **Configurable Grid Layout & Bottom-Row Alignment**: Added `Duplicate / Grid Layout` controls to `BackgroundModal` (`Copies to the Right` `0–10`, `Horizontal Gap`, `Rows Down` `0–5`, `Vertical Gap`, `Bottom Row Images Count`, `Left` / `Center` / `Right` / `Custom` alignment, and `X Offset`) with live mini-preview, composite canvas rendering, and PNG/JPG/PDF export support.
- [NEW] **Auto Corner-Color Backdrop Fill**: Automatically samples corner pixels of uploaded background images on an off-screen canvas to fill grid gaps and partial bottom-row empty space seamlessly, with a `Custom Color` picker override.

### GPON / Passive Optic & Customer Subcategories
- [NEW] **`GPON / Passive Optic` Category & Nodes**: Added a dedicated passive optical category directly below `UPS` in `Devices` and `+ Add Element`, supporting `Splitter` (`1:2`–`1:64`), `PON-BOX`, and `FOB` compact boxes with permanent `disablePing: true` and no false alarms.
- [NEW] **Directional `IN` / `OUT` Port Anchors (`PonOpticModal`)**: Added mutually exclusive 4-side `IN` and `OUT` anchor selectors (`Top`, `Bottom`, `Left`, `Right`) validated on both frontend and backend (`ERR_PON_SAME_SIDES`), routing incoming links strictly to `IN` and outgoing links strictly to `OUT`.
- [NEW] **`Customers` Subcategories & Manual Override**: Subdivided `Customers` in `Devices` into collapsible `Homenet (HI)`, `Studnet (STI)`, `Leased Line (LL)`, `Radio Line (RC)`, and fallback `Other` subcategories with automatic tag classification, persistent collapse states, and a `Customer Subcategory` manual override selector in `CustomerModal` preserved across sync.

### Per-Category RBAC, Sidebar Hierarchy & State Persistence
- [SECURITY] **Strict Per-Category RBAC (`RW` vs `RO`)**: Eliminated global `GROUP_MANAGER` write-access shortcuts so users with `RW` in one group and `RO` in a child group receive `RW` strictly on manager-assigned categories and `RO` strictly on viewer-assigned categories, enforced across API (`403 ERR_FORBIDDEN_MAP_WRITE`), `Sidebar`, `MapModal`, `NetworkMapCanvas` read-only mode, and scoped `GROUP_MANAGER` user management.
- [NEW] **Effective Category Access Preview**: Added a read-only `Effective Category Access` summary in `UserModal` displaying resolved `RW` (green) and `RO` (blue) category badges with source group attribution.
- [IMPROVEMENT] **Sidebar Tree Hierarchy & `F5` Persistence**: Separated Root Categories, Subcategories (`10px` indent + `2px` accent guide), and Maps (`10px` indent + thin tree line) visually, and persisted the active sidebar tab (`Maps` / `Devices`) and sidebar open/collapsed state per user in `localStorage`.

## v0.13.3-beta — 2026-11-19

### Topology Canvas, Zones & Host Shapes
- [NEW] **Lockable Zone / Frame Elements**: Added `Add Zone / Frame` under `+ Add Element` to outline and group clusters of hosts, buildings, or racks with customizable colors, dashed/solid borders, multiline titles, resize handles, and a lock/unlock toggle.
- [NEW] **`Cloud X3` Shape & Reordered Shape Grid**: Added the extra-large `Cloud X3` host shape with contour-accurate cable/badge anchoring and reordered the Host Parameters Shape grid (`Rectangle`, `Oval`, `Rhombus` / `Cloud`, `Cloud X2`, `Cloud X3` / `Trapezoid`, `Parallelogram`, `Hexagon`).
- [IMPROVEMENT] **Unmanaged Switches Ping Lock**: Enforced `disablePing: true` by default and hid the `"Disable ping on this map"` toggle in Host Parameters for devices in `"Unmanaged Switches"` (and devices without an IP).

### Sidebar Persistence, RBAC & Category Inheritance
- [NEW] **Persistent Sidebar Collapse State**: Saved `Maps` and `Devices` category collapse/expand states per user in `localStorage` so sidebar tree states persist across page reloads (`F5`) and sessions.
- [NEW] **Visual Group Inheritance in Child Categories**: In `MapCategoryModal`, groups inherited from ancestor categories now appear checked and locked with a localized `from <ParentCategory>` pill badge, while category-specific groups remain editable.
- [FIX] **Writable Category Filtering & Localized Move Errors**: Filtered Map Category selectors in Create/Edit Map modals to `RW`-accessible categories for non-admin users and localized map move errors.

## v0.13.1-beta — 2026-11-19

### Topology Canvas, Link Bridges & Smart Badges
- [NEW] **Crossing Link Jump Bridges**: Non-connected intersecting cables now render crisp semicircular bridge jump arcs (`6px`–`9px`) with theme-adaptive under-bridge separation halos, while connected node/waypoint junctions render flush.
- [NEW] **Strict Badge Layering & Collision-Free Placement**: Moved Link Port/Media Badges into a dedicated top overlay above links and resting nodes, with automatic `t`-sliding along each link's visible segment to avoid overlapping nodes, waypoints, and neighboring badges.
- [NEW] **Adaptive Compact Pill Badges**: Tight links automatically collapse into sleek status-bordered **Compact Pills** (e.g. `5 ↔ 25F` or `1G`) that expand into full detail cards on hover.
- [NEW] **Link Endpoint Swap (`⇄`) & `Cloud X2` Shape**: Added a Swap button between Source and Destination in `LinkModal` (swapping nodes, ports, transceivers, and reversing waypoints), plus a `Cloud X2` host shape (~2x larger) with contour-accurate cable/badge anchoring.
- [FIX] **Imported Map Backgrounds, Notes & Smart Popovers**: Fixed static background updates on imported maps so existing nodes/links are preserved and never clipped outside image bounds, fixed literal `\` backslash rendering in Map Notes, and added viewport auto-flip & edge clamping for host info popovers.

### Security, Root Hierarchy & Access Management
- [SECURITY] **Root SuperAdmin (`isRoot`) & Delegated Management**: Introduced `isRoot` protection (preventing deletion, blocking, or demotion of Root), `canManageSuperAdmins` delegation, non-root SuperAdmin role demotion, and unlocked `username` editing with immediate active session sync.
- [FIX] **Self-Service Password Verification**: Added the required **Current Password** field (with show/hide toggle and field error highlighting) to `PasswordModal` while keeping admin password resets working without the target user's old password.
- [NEW] **Granular Customer RBAC & Bidirectional Group Sync**: Enabled `GROUP_MANAGER` users to create, edit, and delete their own Customer records while protecting Admin/SuperAdmin-created Customers, and synchronized User ↔ Group memberships bidirectionally.

### Logs Persistence, Validation & Full Localization
- [NEW] **Persistent Ping Logs & Retention Policy**: Persisted ping status logs to `ping-logs.json` in `/app/data` with atomic flushes, configurable retention/TTL pruning, strict `deviceId` isolation, automatic cleanup on device deletion, and stable catalog device IDs across syncs.
- [NEW] **Customer Workflow & Global Policy Clarity**: Added `Add Customer` / `Edit Customer` fields (`contract`, `phone`, `vlan`, `mac`) and clarified global green-indicator policy headers in `SettingsModal`.
- [FIX] **Full API Error Localization & Field Highlighting**: Standardized backend error codes with full `EN` / `UK` / `RU` translations, red input highlighting, scroll-to-error across all modals, and aligned form/API contracts (`IP` attempts reset, `MapCategoryModal` subcategories, `NodeEditModal` notes, `LinkModal` LACP/UPS ports).
