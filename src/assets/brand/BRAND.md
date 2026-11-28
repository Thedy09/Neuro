# NEURO — Brand Guide

> **Your voice. Smart risk. Real yield.**
> Voice-first AI wealth OS on Solana.

NEURO is a calm, superhuman financial intelligence you *speak* to. The brand has
to feel premium, precise and a little uncanny — the confidence of a private bank
crossed with the responsiveness of a voice you trust. Never hype, never noisy.

---

## 1. The idea behind the mark

The mark is one copper stroke that speaks, stops, and leaves higher. The first
curve is the voice. The gap is the mandate, and it is also SubGuard: the
payment pauses until the page is audited, then leaves once, to one merchant.
The second stroke is what is allowed to leave the frame.

It is a silhouette, not an icon set. No ring, no bars, no node, no glow. At
16px the pause has to stay open.

| Asset | File | Use |
|---|---|---|
| Primary mark | [`neuro-mark.svg`](neuro-mark.svg) | App tile, header, loading |
| Profile portrait | [`neuro-avatar.svg`](neuro-avatar.svg) | Bone disc for social avatars |
| Horizontal lockup (dark) | [`neuro-logo.svg`](neuro-logo.svg) | Headers, docs, README on dark |
| Horizontal lockup (light) | [`neuro-logo-light.svg`](neuro-logo-light.svg) | Slides / print on light |
| App icon / favicon | [`neuro-favicon.svg`](neuro-favicon.svg) | Browser tab, PWA, dApp store |
| Social / OG banner | [`neuro-banner.svg`](neuro-banner.svg) | OG image, hackathon card |
| LinkedIn cover | [`neuro-linkedin-cover.svg`](neuro-linkedin-cover.svg) | Wide cover, type kept right of the portrait zone |

PNG renders sit next to each SVG. Files prefixed `_preview-` are background
mock-ups, not deliverables.

---

## 2. Color

Warm ink, bone type, one copper. Copper is the only accent. Success is a quiet
sage, never a neon mint. There is no second brand color.

| Token | Name | Hex | HSL | Role |
|---|---|---|---|---|
| `--ink` | **Ink** | `#100E0C` | `30 12% 6%` | Page background |
| `--seal` | **Seal** | `#1A1612` | `30 16% 9%` | Cards, mark tile |
| `--copper` | **Copper** | `#E07A3D` | `22 72% 56%` | Primary, the O, CTAs |
| `--copper-light` | **Copper light** | `#E8A06A` | `28 70% 68%` | Gradient partner |
| `--bone` | **Bone** | `#F4EDE4` | `34 42% 93%` | Primary text, the stroke |
| `--parchment` | **Parchment** | `#C9B8A6` | `30 24% 72%` | Taglines on banners |
| `--sage` | **Sage** | `#4D7A52` | `145 28% 42%` | Yield / success |

**Signature gradient** — `linear-gradient(135deg, #E07A3D 0%, #E8A06A 100%)`.
Used on display words only. Buttons stay flat copper.

On a light ground, copper text is `#C4622D`. The dark mark tile does not invert.

---

## 3. Typography

A characterful geometric display, a neutral workhorse body, a mono for the data
NEURO is built on. Three roles, no improvising a fourth.

| Role | Typeface | Usage |
|---|---|---|
| **Display** | Space Grotesk (700 / 500) | Wordmark, H1–H2, big moments. Tight tracking. |
| **Body** | Inter (400 / 600) | UI, paragraphs, labels. |
| **Data / mono** | JetBrains Mono (500) | Numbers, addresses, eyebrows, code. Letter-spaced when used as a label. |

Rules of thumb: display only above ~28px; never set body copy in Space Grotesk;
mono eyebrows are UPPERCASE with `3–4` letter-spacing. The wordmark is
**NEURO** in one color. Copper belongs to the mark, not to a single letter.

---

## 4. Voice & tone

NEURO speaks the way it asks you to speak to it: short, certain, useful.

- **Calm, not loud.** "Your voice. Smart risk. Real yield." not "🚀 The FUTURE of DeFi!!!"
- **Active and specific.** "Move 300 USDC to Solana." not "Initiate a transfer."
- **Honest at the edges.** Errors say what broke and the next move — they don't apologize or go vague. Empty states invite an action.
- **It never custodies, and it says so.** Trust is a feature; state plainly that the user signs.

**Taglines** — primary: *Your voice. Smart risk. Real yield.*
Product line on banners, in copper mono: *SUBGUARD · ONE PAYMENT.*
The three pillars map 1:1 to the product: **your voice** (ElevenLabs conversational
control) · **smart risk** (on-chain risk scoring, 0–100) · **real yield** (live,
risk-adjusted APY across Kamino, Drift, MarginFi, Jito).
Support lines: *Speak a command — NEURO scores risk, earns yield.* · *Talk to
your money. It earns, risk in check.*

---

## 5. Clear space & don't

- Keep clear space of **half the mark** around every lockup.
- Minimum mark size: 16px. Minimum lockup width: 120px.
- **Don't** join the two strokes. The pause is the mark.
- **Don't** add a glow, a shadow, a ring, or a third stroke.
- **Don't** set the dark lockup on a photograph. Use the light lockup, or the mark tile alone.
- The profile portrait is the bone disc. The app tile is ink. Don't swap them.

---

*Tokens mirror the live design system in [`src/index.css`](../../index.css) and
[`tailwind.config.js`](../../../tailwind.config.js). The mark, palette and type
here are the canonical source for anything outside the app (decks, social, store).*
