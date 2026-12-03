# Slopboy Design Language & Aesthetic Constitution

**Authoritative UI/UX standard for all modern Slopboy routes.** Every human contributor and AI coding agent (ChatGPT, Claude, Gemini, Copilot) must follow this document and inspect `/labs/design-system` before creating or modifying any interface.

## 1. Aesthetic Persona — *Playful yet Architectural*
Slopboy balances two qualities at once:
- **Architectural / Enterprise Restraint:** calm hierarchy, generous breathing room, refined typography, crisp contrast, zero visual noise.
- **Tactile Pocket-Handheld Warmth:** subtle hardware cues (`SLOPBOY 1000`, indexed 4-shade LCD palettes, warm cream Light surfaces, midnight petrol Dark surfaces, occasional coral A/B accents).

Never turn Slopboy into a generic heavy-shadow SaaS template or an over-decorated toy UI.

## 2. Border-First & Shadow-Free Surfaces
- **Cards, Buttons, Inputs, and Sections:** border-first (`1px solid var(--border)` or `var(--separator)`) with **no drop shadows** (`box-shadow: none`).
- **Header:** sticky, **shadow-free** (`box-shadow: none`), and **semi-glassy** (`color-mix(in srgb, var(--sb-top) 86%, transparent)` + `backdrop-filter: blur(12px)`) with a fine `1px` bottom border.
- **Overlays only:** portaled `Drawer`, `Modal`, `Popover`, and in-player overlays may use `--overlay-shadow` to separate from active gameplay.
- **No hover drop shadows** on cards, buttons, or decorative stages; use subtle border/brightness/color shifts instead.

## 3. Typography & Weight Discipline
- **UI & Display Font:** `Outfit` (bundled via `next/font` for offline PWA support).
- **Display Headings (`h1`, `h2`):** keep a **calm, lighter weight (`400`)** with tight letter-spacing (`-0.03em` to `-0.045em`). Do **not** make hero or section headings heavy `700`/`800` bold — lighter display weight is central to Slopboy's refined character.
- **Interactive Controls (`Button`, `Chip`, `Tabs`):** `600` semi-bold for instant scannability.
- **Technical Metadata & Kickers:** `ui-monospace` (`9px–11px`, uppercase, tracked `0.08em–0.14em`) for eyebrows, hardware specs, serials, and timestamps (`font-variant-numeric: tabular-nums`).

## 4. Geometry Contrast — Semi-Rounded vs. Playful Pill
Slopboy intentionally mixes two corner radii rather than rounding everything to a pill:
- **Semi-rounded (`6px–24px`):** structural containers, device frames (`24px`), functional `Card` (`24px`), `Alert` (`18px`), `TextArea` (`17px`), version badges (`6px`), and swatches (`9px`).
- **Playful Pill (`9999px`):** interactive controls (`Button`, `V2ActionLink`, `Input`, `Select`, `Tabs`, `Chip`).
- **Avoid over-rounding:** do not wrap plain status lines, editorial lists, or navigation wrappers in pill containers when open typography or hairline dividers are cleaner.

## 5. Open Editorial Sections vs. Functional Cards
- **Open Editorial Layout:** landing sections, discovery intros, engine notes, and spec lists stay open on the page canvas (`--background` / `--background-secondary`) separated by fine hairlines (`var(--separator)` / `var(--border)`).
- **Functional Cards (`Card`):** reserve HeroUI `Card` for cohesive interactive or repeatable units (such as `SlopboyAuthPanel`, library cartridges, save snapshots, and form panels). Never box every page section into a card.

## 6. Single Source of Truth (Unified HeroUI v3)
- **Semantic Tokens:** `apps/web/app/v2/slopboy-theme.css` owns all Light and Dark palette tokens (`#16282d` petrol / `#d1e99d` LCD lime in Dark; `#f4f0e5` warm cream / `#28442e` deep sage in Light).
- **Shared Component Rules:** `apps/web/app/v2/slopboy-components.css` owns all HeroUI v3 BEM customizations and the unlayered `a.button.link` contrast bridge for `V2ActionLink`.
- **No one-off control classes:** never invent duplicate page-local button, input, or card styles. Page CSS controls layout grids and decorative non-interactive artwork only.
- **Both Themes Required:** every change must maintain crisp contrast in both Dark and Light modes.

## 7. Motion & Procedural Audio
- **Motion:** keep transitions brief (`150ms–220ms`) and purposeful (`cubic-bezier(0.22, 1, 0.36, 1)`). Always honor `@media (prefers-reduced-motion: reduce)`.
- **Procedural UI SFX:** optional Web Audio API sound effects (as in `apps/web/components/v2/save-ui-sfx.ts` and `/labs/procedural`) must remain zero-asset, offline-safe, subtle in gain, and **always muteable** with persisted user preference.

## Reference Pages
- Component & Foundations Lab: `/labs/design-system`
- Reference Functional Composition: `/auth/sign-in` (`SlopboyAuthPanel`)
- Procedural Audio Lab: `/labs/procedural`
