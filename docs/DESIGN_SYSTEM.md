# SYSTEMOPTIMA Design System

## Identity & Aesthetic Direction

SYSTEMOPTIMA uses a precision developer-platform aesthetic designed for high-density engineering evidence without visual clutter:

- **Typography**: `Plus Jakarta Sans` for headings, navigation, and prose paired with `IBM Plex Mono` (`tabular-nums`) for identifiers, scores, metrics, timestamps, routes, and code snippets.
- **Dual-Theme Tokens** (defined in `/src/index.css` via Tailwind v4 `@custom-variant dark` and semantic CSS custom properties):
  - **Light theme**: Canvas `#f5f7fb`, Surface `#ffffff`, Well `#f8fafc`, Border `#e2e8f0` / `#cbd5e1`, Text `#0f172a` / `#334155` / `#64748b`.
  - **Dark theme**: Deep navy/charcoal Canvas `#060b14`, Surface `#0c1424`, Elevated `#101a2e`, Subtle `#111c30`, Well `#080f1c`, Border `#1b2840` / `#2a3c5c`, Text `#f1f5f9` / `#cbd5e1` / `#8ea1bf`.
  - **Primary Accent (Electric Blue)**: `--so-accent` (`#2563eb` light / `#3b82f6` dark) for primary CTAs, active selections, focus rings, and key indicators.
  - **Secondary Accent (Subtle Cyan)**: `--so-cyan` (`#0891b2` light / `#22d3ee` dark) used sparingly for secondary capability accents, brand gradient, and workflow progression.
- **Elevation & Shadow Tokens**:
  - `--so-shadow-card`, `--so-shadow-card-hover`, `--so-shadow-overlay` plus reusable `.so-card` and `.so-card-interactive` utilities for consistent restrained depth across both themes.
- **Chart Theme Tokens**:
  - `--so-chart-axis`, `--so-tooltip-bg`, `--so-tooltip-border`, `--so-tooltip-text`, consumed through `CHART_TOOLTIP_STYLE` so Recharts tooltips and axes adapt automatically in light and dark themes.
- **Semantic Status Colors** (always paired with text labels or icons):
  - Critical: Red (`#dc2626` / `#ef4444`)
  - High: Orange (`#ea580c` / `#f97316`)
  - Medium: Amber (`#d97706` / `#f59e0b`)
  - Low / Info: Sky (`#0284c7` / `#38bdf8`)
  - Verified / Valid / Ready: Emerald (`#059669` / `#10b981`)
  - Unassessed / Null: Slate (`#64748b` / `#8ea1bf`)

## Core Component Primitives (`/src/components/ui/`)

- `BrandMark` (single-source geometric logo mark shared across homepage, authentication screens, and workspace sidebar)
- `Button` (`primary`, `secondary`, `ghost`, `danger`; `sm`, `md`)
- `Badge` (`neutral`, `accent`, `cyan`, `success`, `warning`, `danger`)
- `Panel` (single-elevation `.so-card` surface with optional header, subtitle, action slot, and `noPadding` mode for flush tables)
- `PageHeader` (consistent page title, description, and right-aligned action bar)
- `MetricTile` (tabular numeric readout with `.so-card` / `.so-card-interactive` styling and semantic tone)
- `ReadinessVerdictCard` (honest executive verdict strip derived strictly from real findings and assessment coverage)
- `SegmentedTabs` (interactive filter tabs and view switchers with optional mono counts)
- `ProgressBar` (clean proportional bar for dimension scores and language shares)
- `CodeSnippet` (safe React-only code/evidence viewer with line numbers and clipboard copy; never uses raw HTML injection)
- `CHART_TOOLTIP_STYLE`, `SeverityText`, `NoticeBanner`, `Modal`, `ConfirmDialog`, `EmptyState`, `TableSkeleton`

## Public Homepage Structure (`/`)

Strictly five focused sections:
1. **Navigation**: BrandMark + `SYSTEMOPTIMA`, `Platform`, `How It Works`, `Sign In`, light/dark theme toggle, `Get Started`, responsive mobile menu.
2. **Hero**: `Understand Your Software. Engineer It Better.`, concise supporting text, prominent `Get Started` & `Explore Platform` actions (full-width stacked on narrow mobile, horizontal on `sm+`), ultra-subtle blue/cyan ambient light over architectural grid.
3. **Core Capabilities**: Equal-height 4-card responsive grid (`Code Intelligence`, `Architecture Intelligence`, `Security Intelligence`, `Performance Intelligence`).
4. **How It Works**: Connected 5-stage sequence (`01 Discover → 02 Analyze → 03 Diagnose → 04 Optimize → 05 Verify`).
5. **Footer**: Minimal 3-column layout (Brand, Platform, Account) with valid routes only and `© {currentYear} SYSTEMOPTIMA. All rights reserved. | Designed & Developed by Manyusi Technologies Limited`.

## Honesty & Accessibility Standards

- No embedded product preview, mock dashboards, fabricated scores, or testimonials appear on the public homepage.
- Unassessed dimensions remain marked `—` / `Unassessed` and are never replaced with synthetic benchmarks.
- Source files are analyzed in memory; the UI explicitly discloses this rather than rendering a fake file browser.
- Every view uses `min-h-[100dvh]`, `overflow-x-clip`, comfortable mobile touch targets (`>= 38–46px`), `scroll-padding-top: 4.5rem`, `prefers-reduced-motion`, and visible `focus-visible` rings.
