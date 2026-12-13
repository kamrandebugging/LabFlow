# Veyla Design Tokens & System Specification

> Single source of truth for the Veyla look-and-feel across LabFlow.
> Established in Batch 0 (Owner Dashboard & Tenant Shell pilot).

---

## 1. Design Principles

- **Soft Elevation over Hard Borders**: Containers and cards rely on subtle background contrast (`#FFFFFF` on `#EDEDEF`) and soft ambient diffusion shadows rather than heavy border outlines.
- **Geometric Sans Typography**: Urbanist throughout. Page titles are prominent and bold with a one-line muted subtitle.
- **Ink Primary Action**: The primary button is ink `#151112` with white text, never mint. In dark mode it flips to `#E9EFEE` with ink text. Buttons have an 11px radius; status badges and chips stay pills.
- **Cards & Containers**: 22px card radius, 26px modals and drawers, 12px inputs.
- **Semantic Risk Flip in Dark Mode**: Dark mode is not a naive color inversion. In light mode, the highest-risk/worst-status convention uses ink (`#151112`) with white text. In dark mode, this flips semantically to crisp white (`#FFFFFF`) with ink text (`#151112`).
- **Flat Loading States**: Strictly flat gray skeleton blocks. No shimmer animations (banned per LabFlow core quality rules).

---

## 2. Core Palette

### 2.1 Light Mode (Primary)

| Token | CSS Variable | Hex / Value | Usage | WebAIM Contrast |
|---|---|---|---|---|
| Page Background | `--color-bg` / `--veyla-page` | `#EDEDEF` | Page canvas & body surface | 16.0:1 with text |
| Card Surface | `--color-surface` / `--veyla-card` | `#FFFFFF` | Cards, panels, modals | 18.7:1 with text |
| Card Well / Elevated | `--color-well` / `--veyla-well` | `#EDEEF0` | Inner card sections, table headers, stat wells | 16.1:1 with text |
| Ink (Primary/Worst) | `--color-text` / `--veyla-black` | `#151112` | Primary headings, worst-state chip fill | 18.7:1 on card |
| Primary Button | `--color-brand-fill` / `--color-on-brand-fill` | `#151112` / `#FFFFFF` | The one primary action; never mint | 18.7:1 |
| Secondary Text | `--color-body` / `--veyla-body` | `#2F2B2C` | Normal body copy, table cells | 14.0:1 on card |
| Muted Text | `--color-text-muted` / `--veyla-muted` | `#5F6468` | Subtitles, labels, secondary metadata | 6.0:1 on card (≥ 4.5:1) |
| Subtle Border | `--color-border` / `--veyla-border` | `rgba(18, 16, 17, 0.08)` | Hairline dividers, soft card outline | Non-text boundary |
| Mint Accent | `--color-accent` / `--veyla-teal` | `#CCE5E2` | Active nav indicator, secondary pills, brand accents | 14.2:1 with ink text |
| Accent Text | `--color-accent-text` | `#2B6159` | Text placed on mint accent tint | 5.4:1 on `#CCE5E2` |

### 2.2 Dark Mode

Applied via `data-theme="dark"` on `<html>`. Activated via circular-reveal view transition.

| Token | CSS Variable | Hex / Value | Usage | WebAIM Contrast |
|---|---|---|---|---|
| Page Background | `--color-bg` | `#111314` | Dark body background | 16.4:1 with text |
| Card Surface | `--color-surface` | `#1A1D1E` | Cards, panels, sidebar | 14.9:1 with text |
| Raised Surface | `--color-surface-raised` | `#212526` | Menus, popovers | 13.6:1 with text |
| Card Well / Elevated | `--color-well` | `#262A2B` | Inner sections, chip backgrounds | 12.8:1 with text |
| Semantic Worst Flip | `--color-veyla-worst-bg` | `#FFFFFF` | Worst-state chip fill (flips ink to white) | 18.7:1 with ink text |
| Semantic Worst Text | `--color-veyla-worst-text` | `#151112` | Text on worst-state chip in dark | 18.7:1 |
| Primary Button | `--color-brand-fill` / `--color-on-brand-fill` | `#E9EFEE` / `#151112` | The one primary action; never mint | 16.1:1 |
| Text Primary | `--color-text` | `#EEF1F0` | Headings, primary values | 14.9:1 on card |
| Text Body | `--color-body` | `#E1E4E4` | Standard copy | 13.3:1 on card |
| Text Muted | `--color-text-muted` | `#9BA3A4` | Subtitles, labels | 6.6:1 on card (≥ 4.5:1) |
| Subtle Border | `--color-border` | `rgba(255, 255, 255, 0.08)` | Hairlines, card borders | Non-text boundary |
| Mint Accent Surface | `--color-accent` | `#2A4542` | Dark mint container | 9.1:1 with text |
| Accent Text | `--color-accent-text` | `#9FD3CB` | Accent label / icon in dark | 10.2:1 on card |

### 2.3 Status Colors (LabFlow Specific)

| Status Category | Light Fill | Light Text | Dark Fill | Dark Text | Semantic Purpose |
|---|---|---|---|---|---|
| **Ready / Approved** | `#E6F4EA` | `#0E6B3A` | `rgba(82, 183, 136, 0.16)` | `#7CD3A2` | Ready for dispatch / approved |
| **In Process / Review** | `#FEF3D6` | `#8C5800` | `rgba(232, 163, 61, 0.16)` | `#F6C776` | Bench testing / pending approval |
| **Received / Transit** | `#E0F2FE` | `#0369A1` | `rgba(56, 189, 248, 0.16)` | `#7DD3FC` | Received at central accessioning |
| **Collected / Draft** | `#EDEEF0` | `#374151` | `rgba(156, 163, 175, 0.18)` | `#D1D5DB` | Sample drawn / draft status |
| **Critical / Rejected** | `#FEE2E2` | `#B91C1C` | `rgba(239, 68, 68, 0.18)` | `#FCA5A5` | Critical value / sample rejected |
| **Worst State / Immediate** | `#151112` | `#FFFFFF` | `#FFFFFF` | `#151112` | Veyla signature semantic flip |

---

## 3. Typography

- **Font Family**: Urbanist (400–700), system-ui, sans-serif. Urdu fonts are separate and unaffected.
- **Font Mono**: `--font-mono` is `"JetBrains Mono", ui-monospace, monospace` (weights 500 and 600, from Google Fonts). Courier New must never render.
- **Money and result figures**: Urbanist as served by Google Fonts has no tabular figures, so money amounts and totals and result values use `var(--font-mono)`. On money and result screens nothing else does: dates, invoice and MRN ids, waiting times, counts and percentages stay in Urbanist, as does the currency label of the Daily Total KPI. OTP code cells keep the mono font.
- **Amount columns**: header and cells are right-aligned in invoice, ledger, settlement and Day Close tables, so decimal points line up.
- **Page Titles**: `font-bold` (700), `clamp(24px, 2.5vw, 32px)`, `tracking-tight`
- **Section Headings**: `font-bold` (700), `18px–20px`
- **Card Subtitles**: `font-medium` (500), `14px`, `color: var(--color-text-muted)`
- **Data Figures (KPI)**: `font-bold` (700), `32px–40px`, tabular lining figures

---

## 4. Radiuses & Geometry

```css
--radius-card: 22px;       /* cards */
--radius-modal: 26px;      /* modals */
--radius-drawer: 26px;     /* drawers */
--radius-panel: 14px;      /* 0.875rem */
--radius-input: 12px;      /* text inputs and selects */
--radius-button: 11px;     /* buttons */
--radius-pill: 99px;       /* status chips and pills */
--radius-sm: 8px;          /* inner tiles, waffle squares */
```

---

## 5. Shadows & Elevation

```css
/* Ambient, multi-stop diffusion shadows */
--shadow-veyla-card: 0 1px 3px rgba(18, 16, 17, 0.04), 0 6px 16px rgba(18, 16, 17, 0.04);
--shadow-veyla-hover: 0 4px 12px rgba(18, 16, 17, 0.08), 0 12px 28px rgba(18, 16, 17, 0.06);
--shadow-veyla-dropdown: 0 8px 24px rgba(18, 16, 17, 0.12), 0 2px 6px rgba(18, 16, 17, 0.06);
--shadow-veyla-pill: 0 1px 2px rgba(18, 16, 17, 0.08);

/* Dark theme elevations */
[data-theme="dark"] {
  --shadow-veyla-card: 0 1px 3px rgba(0, 0, 0, 0.35), 0 6px 20px rgba(0, 0, 0, 0.25);
  --shadow-veyla-hover: 0 4px 16px rgba(0, 0, 0, 0.45);
  --shadow-veyla-dropdown: 0 8px 32px rgba(0, 0, 0, 0.55);
}
```

---

## 6. Icons & Stroke

- Outlined stroke icons only (`material-symbols-outlined` or crisp SVG strokes).
- Standard sizing: 16px–20px (`text-[18px]` to `text-[20px]`).
- Bounded inside circular or rounded-lg soft containers when standalone.

---

## 7. Skeleton / Loading States

- Plain solid flat gray blocks:
  - Light: `bg-[#E2E5E5]`
  - Dark: `bg-[#282B2C]`
- **Strictly NO shimmer or moving gradient**.
- `animation: none;` per LabFlow core performance and motion guidelines.

---

## 8. Motion

Motion is CSS + the View Transitions API only. No motion library is used.

### 8.1 Tokens

```css
--motion-fast: 150ms;      /* value cross-fades, row hover */
--motion-base: 200ms;      /* modals, backdrops, drawer exit, toasts */
--motion-drawer: 280ms;    /* drawer entry */
--motion-theme: 450ms;     /* circular theme reveal */
--ease-out: cubic-bezier(0.22, 1, 0.36, 1);
--ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
```

Component CSS must not hard-code a duration or curve; it resolves these
tokens. Tokens are durations and easings only — never colour.

### 8.2 Shared implementations

- Theme reveal: `src/lib/motion.ts` → `revealThemeChange`. One helper for
  every trigger. Falls back to an instant swap when
  `document.startViewTransition` is unavailable.
- Drawer, modal and backdrop transitions: the `.veyla-drawer-*`,
  `.veyla-modal-*` utilities in `index.css`. No component module duplicates
  the keyframes.
- Value cross-fade: `src/components/ui/FadeValue.tsx` (150ms opacity).

### 8.3 Reduced motion

`@media (prefers-reduced-motion: reduce)` removes every animation and
transition globally, including the theme reveal. Nothing is shortened to a
near-zero duration: reveals, staggers and blurs do not run at all.

### 8.4 Page transition (tenant shell)

Every route change in the tenant shell plays one motion, implemented in
`src/features/layout/PageTransition.tsx` and the `.lf-page-*` utilities in
`index.css`:

- The leaving page fades out (opacity 1 → 0) and lifts 4px over
  `--motion-fast` (150ms), then unmounts.
- The arriving page fades in (opacity 0 → 1) and settles from 8px over
  `--motion-drawer` (280ms).
- Both pages are briefly on screen: that overlap is the cross-fade.
- The transition is keyed on `location.pathname`. A re-click on the same path
  does nothing; a filter that only changes the query string does not replay it.
- The sidebar and the top bar sit outside the animated container, so they
  never animate and never re-mount.
- `prefers-reduced-motion: reduce` makes the switch instant: one layer, no
  animation, no cross-fade.

### 8.5 Banned in this system

- Count-up numbers, bounce / elastic / back easings.
- Shimmer, blur-to-sharp transitions and whole-page cross-fades.
- Duplicate animation implementations per screen.
