# NEURO — Build in Public Kit

A ready-to-use kit for publicly documenting the build of NEURO on LinkedIn and
X/Twitter: positioning, calendar, and fully written posts. Everything is in
English — the Solana/DeFi/crypto audience is overwhelmingly English-speaking,
and it's also the product's and the Dev3pack accelerator's working language.

Everything below is **grounded in real facts from the repo** (shipped
features, stack, commit milestones) — no invented metrics. Where there's no
number to announce yet (users, TVL...), the posts ask a question or show
technical proof instead of making one up.

---

## 1. Why build in public, and what story to tell

The narrative has a natural arc, already written in the Git history:

1. **Hackathon** → a working product (voice + on-chain vault + backend).
2. **Production pivot** → applying to the Dev3pack Bridge Accelerator, moving out of "demo" mode.
3. **Business model** → transparency about how NEURO will make money (LI.FI fees, freemium voice, on-chain Pro).
4. **On-chain payments** → a deliberate choice (no Stripe, non-custodial).
5. **Product polish** → i18n, accessibility, performance.

Each post below maps to one of these milestones. The thread to repeat
everywhere: **NEURO is a voice-controlled wealth OS, non-custodial, on
Solana.**

## 2. Tone & rules (from `src/assets/brand/BRAND.md`)

- Calm, never hype. "Your voice. Smart risk. Real yield." not "🚀 THE FUTURE OF DEFI!!!"
- Active and specific: "Move 300 USDC to Solana." not "Initiate a transfer."
- Honest about limits: say what doesn't work yet, never stay vague.
- Repeat that NEURO never custodies funds — that's a trust argument, not a footnote.
- Sparse emoji (0-1 per post), no shouty caps, never more than one exclamation mark.
- Hashtags: 3-5 max, always relevant (`#Solana #BuildInPublic #DeFi #AI`, plus one specific to the post).

## 3. Visual assets to use

| Use case | File |
|---|---|
| Post banner (LinkedIn/X image, 16:9 or 3:1) | `src/assets/brand/neuro-banner.png` or `submission-assets/neuro-banner-3x1.png` |
| Avatar / square thumbnail | `src/assets/brand/neuro-avatar-600.png` |
| Logo for slides/screenshots | `src/assets/brand/neuro-logo.png` (dark) / `neuro-logo-light.svg` (light) |
| OG / shared link preview | `public/og-banner.png` (already wired into `index.html`) |

For "demo" posts, prefer a short screen recording (10-20s) of a voice command
in action over a static screenshot — that's the product's signature moment.

## 4. Suggested calendar (2 posts/week)

| Week | LinkedIn | X/Twitter |
|---|---|---|
| W1 | Post #1 — Origin story | Thread #1 — What is NEURO |
| W2 | Post #2 — Production pivot | Short tweet — voice demo clip |
| W3 | Post #3 — Business model | Thread #2 — How the PDA vault works |
| W4 | Post #4 — On-chain payments, no Stripe | Short tweet — engagement poll |
| W5 | Post #5 — i18n / global-first | Short tweet — before/after UX screenshots |
| Ongoing | "Weekly build log" template | Short tweets alongside real commits |

---

## 5. LinkedIn — ready-to-publish posts

### Post #1 — Origin story

```
Six weeks ago, NEURO was a hackathon prototype: a voice interface bolted onto a Solana vault.

Today it's a product I'm taking into the Dev3pack Bridge Accelerator.

The idea is simple to say and hard to build: talk to your money like you'd talk to a smart, blunt financial advisor.

"Move 300 USDC from Base to Solana and optimize my yield."
NEURO parses that, finds the route via LI.FI, shows you the cost and ETA, and waits for your signature. It never touches your keys.

Under the hood:
→ ElevenLabs Conversational AI for real-time voice, full duplex
→ A Solana Anchor program with per-user PDA vaults (risk score + deposits, on-chain)
→ Live yield data from Kamino, Drift, MarginFi and Jito — not static APY tables
→ A FastAPI backend that never signs a transaction; you always do

I'm building this in public from here — the technical decisions, the business model, the mistakes. If you're building on Solana or into voice AI, I'd like to compare notes.

#Solana #BuildInPublic #DeFi #VoiceAI #AI
```

### Post #2 — Production pivot (Dev3pack Bridge Accelerator)

```
Shipping a hackathon demo and shipping a product are two different jobs. This week NEURO did the second one.

What "production-ready" actually meant, concretely:
→ Every cluster reference (RPC, explorer links, wallet network) is now environment-driven — one variable flips the whole stack from Devnet to Mainnet, web + mobile + backend.
→ Removed every hackathon artifact from the UI — no more "demo" copy, no more hardcoded Devnet badges.
→ CI runs the full test suite (backend + frontend + Anchor build) on every push.
→ Rotated every credential that had been exposed during the sprint, and locked down the .env files that shouldn't have been committed in the first place.

None of this is glamorous. All of it is the difference between a project judges can appreciate for a weekend and a product someone can actually rely on with their funds.

This is also the sprint that got NEURO into the Dev3pack Bridge Accelerator — more on what that unlocks soon.

#Solana #BuildInPublic #ProductionReady #Web3
```

### Post #3 — Business model reveal

```
"How does NEURO make money?" is a fair question for anything touching people's funds, so here's the honest answer.

Three revenue lines, each tied to a real cost or a real value delivered:

1. Bridge fees. NEURO is a LI.FI integrator — a small basis-point fee on every cross-chain route, paid by the swap itself, not by a separate charge.

2. Freemium voice. Real-time conversational AI isn't free to run. Every wallet gets a daily quota of voice interactions at no cost; NEURO Pro removes the limit.

3. Pro subscription, paid on-chain. No Stripe, no custody of a card number — you send SOL directly to the treasury wallet, the backend verifies the transaction on-chain, and Pro activates. Non-custodial start to finish.

No AUM-skimming on idle balances, no dark patterns. If a line item doesn't map to a cost we carry or a feature you use, it doesn't belong in the model.

Curious what part of this you'd push back on — genuinely asking.

#Solana #BuildInPublic #Web3Business #DeFi
```

### Post #4 — On-chain payments, not Stripe

```
When it came time to add a paid tier, the obvious move was: bolt on Stripe, done in an afternoon.

We didn't. Here's why.

NEURO's entire pitch is "we never custody your funds — you always sign." Routing the one thing you'd pay real money for through a centralized card processor would have quietly broken that promise for the most important transaction in the product.

So Pro subscriptions are a plain SOL transfer to a treasury wallet, signed in your own wallet. The backend does one job: verify the transaction on-chain (right destination, right amount, right recency, signature not reused) and activate Pro. No card data ever touches our servers because there isn't any.

Slower to build than a Stripe checkout. Consistent with everything else the product claims about itself. That trade-off was easy.

#Solana #BuildInPublic #Web3Payments #NonCustodial
```

### Post #5 — i18n / global-first

```
Solana's biggest communities are not English-only, and voice products live or die on whether the words feel natural — so this week NEURO shipped full French support alongside English, with the UI auto-detecting your browser language and a one-click switch in the header.

Small technical note for other builders: internationalizing an app that was written English-first afterward is a different job than building it multilingual from day one. Every hardcoded string — including the ones inside dynamic template literals like error messages — has to be found and re-keyed without breaking the interpolation. Tedious, worth it.

More languages are coming as the user base tells us which ones matter most.

#Solana #BuildInPublic #i18n #ProductDevelopment
```

---

## 6. X / Twitter — threads and short tweets

### Thread #1 — What is NEURO (launch / pinned post)

```
1/
NEURO: talk to your money like you'd talk to a sharp, blunt financial advisor.

"Move 300 USDC from Base to Solana and optimize my yield."

That's a real command. Here's what happens when you say it. 🧵

2/
Voice in, voice out — real-time, full duplex, powered by ElevenLabs Conversational AI. Not a chatbot with a TTS bolted on. You interrupt it, it interrupts back, like a call.

3/
NEURO never holds your funds. Every wallet gets its own PDA vault on Solana — an Anchor program that stores your risk score (0-100) and deposit ledger fully on-chain. We can't move what's in your wallet. You always sign.

4/
Ask for yield and you get live numbers, not a static table: current APY from Kamino, Drift, MarginFi and Jito, pulled from each protocol's own API and matched to your risk tolerance.

5/
Ask to move assets cross-chain and NEURO quotes a route via LI.FI, shows you the cost and ETA, and hands you an unsigned transaction. You approve it in your own wallet. We're a router, not a custodian.

6/
Built on: Solana + Anchor, ElevenLabs Conversational AI, FastAPI, React + React Native.

Going through the Dev3pack Bridge Accelerator now, building the rest in public here.

7/
If you're deep in Solana, voice AI, or DeFi UX — reply or DM, I'm comparing notes with anyone shipping in this space.
```

### Thread #2 — How the PDA vault works (technical)

```
1/
Every NEURO user gets a Solana vault with zero deployment step on their side. Here's how a PDA-based vault actually works, for the Solana builders following along. 🧵

2/
PDA = Program Derived Address. It's an account address derived deterministically from seeds — in our case [user_pubkey, "vault"] — with no private key. Only the program that owns it can write to it.

3/
That means: your vault address is 100% predictable from your wallet address, and only the NEURO program's instructions can touch it. Not us, not a multisig, not an admin key. The program logic is the only door.

4/
Three instructions, that's the whole surface area:
→ initialize_vault(risk_score) — creates your PDA, sets an initial 0-100 risk tolerance
→ update_risk(new_score) — you change your own risk profile, on-chain
→ deposit_tracking(amount) — records a deposit in your ledger

5/
Nothing here moves your SOL or SPL tokens. This vault tracks state (risk + deposits), it doesn't custody assets — a deliberate scope limit while the product proves out the voice + routing layer first.

6/
Built with Anchor 0.30. Program ID and IDL are public in the repo if you want to read the account structs yourself: github.com/Thedy09/Neuro
```

### Short tweets — post as you go

```
Demo clip caption:
"Move 300 USDC from Base to Solana and optimize my yield."

One sentence. NEURO finds the LI.FI route, shows cost + ETA, waits for your signature.

No custody. No dashboard clicking. Just say it. 🎥

#Solana #BuildInPublic
```

```
Shipped this week:
→ EN/FR support, auto-detected from your browser
→ Focus rings + reduced-motion support (accessibility, not an afterthought)
→ Route-level code splitting — the landing page ships less JS

Small stuff. It's most of the job.

#BuildInPublic #Solana
```

```
Question for the Solana builders here:

Would you rather a DeFi agent default to the *safest* route every time, or the *cheapest*, and let you override?

NEURO defaults to safest. Trying to figure out if that's the right call for most people.
```

```
No Stripe in NEURO's payment stack. On purpose.

Pro subscriptions are a plain SOL transfer, verified on-chain by the backend. Slower to build. Consistent with "we never custody your funds." Worth it.

#Solana #NonCustodial #BuildInPublic
```

```
NEURO is a LI.FI integrator now — small fee on cross-chain routes, paid inside the swap.

That, a freemium voice quota, and an on-chain Pro tier are the entire business model. No AUM skim on idle balances. Full breakdown here: [LinkedIn link]
```

```
Milestone: NEURO is now in the Dev3pack Bridge Accelerator.

Hackathon demo → production pivot in progress. Env-driven mainnet/devnet switch, CI on every push, credentials rotated, hackathon copy stripped from the UI.

Building the next part in public. #Solana #BuildInPublic
```

---

## 7. Recurring template — "weekly build log"

Reuse every week (LinkedIn or X thread) to keep the rhythm going even without
a big milestone:

```
NEURO — build log, week of [DATE]

Shipped:
→ [feature/fix 1]
→ [feature/fix 2]

Learned:
→ [one honest technical or product lesson]

Next:
→ [what's coming]

#Solana #BuildInPublic
```

## 8. Practical tips

- **CTA**: always end with a question or an invitation ("reply/DM"), never a
  bare link — LinkedIn's and X's algorithms both penalize outbound links in
  the first line; put the link in a comment instead if you need one.
- **Frequency**: 2 LinkedIn posts/week and 3-4 tweets/week is a sustainable
  pace without burning through the narrative — better than 10 posts in week
  one and silence after.
- **Repurposing**: any X thread can be condensed into a LinkedIn post (and
  vice versa) — change the format, not the substance.
- **Proof over claims**: whenever possible, swap a sentence for a screenshot,
  a link to the commit/PR, or a Solana Explorer link (`explorerTxUrl` in the
  codebase already generates these for any transaction).
- Never post a private key, a wallet seed, or a screenshot of `.env` — not
  even blurred. A public Explorer link is proof enough of on-chain activity.
