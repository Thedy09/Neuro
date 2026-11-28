# NEURO — AI Wealth Operating System

![NEURO Banner](src/assets/readme-banner.png)

**NEURO** is a voice-first AI wealth operating system built on Solana. You speak to the same agent as the chat. A mandate caps what it can prepare, and a one-shot vault pays a merchant only after the page is audited.

---

## Live demo (hackathon submission)

| Resource | URL |
|---|---|
| Repository | https://github.com/Thedy09/Neuro |
| Backend API (FastAPI) | https://neuro-bii5.onrender.com — health: `/health`, docs: `/docs` |
| Solana program (devnet) | [`QnGoT9yvgVQkJ5DCQF55vVbJxDBM6i683vANbLcVicW`](https://explorer.solana.com/address/QnGoT9yvgVQkJ5DCQF55vVbJxDBM6i683vANbLcVicW?cluster=devnet) |
| Latest program upgrade (devnet) | [`49Dv44wLKrtZYqt4cM8NmVxfzWnew9DVK1GCJvcgQiStSAjKzJrFV5TAbru3hmBr4VcE8ZG84aMkDyHUav4L5oPf`](https://explorer.solana.com/tx/49Dv44wLKrtZYqt4cM8NmVxfzWnew9DVK1GCJvcgQiStSAjKzJrFV5TAbru3hmBr4VcE8ZG84aMkDyHUav4L5oPf?cluster=devnet) |
| Frontend | https://neuro-gilt.vercel.app |

> Free Render plan can cold-start (~30 s on first request). Hit `/health` once before opening the front for the judges.

---

## Features

### Voice-First AI Interface

NEURO's core interaction model is voice. The browser microphone and speech synthesis talk to the same agent as the text chat. ElevenLabs stays available on the server for mobile speech when `ELEVENLABS_API_KEY` is set. It is not required for the web demo.

- **Same agent as chat** — voice posts to `/api/v1/agent/chat` and speaks the short receipt
- **Wallet proof** — a connected wallet signs `NEURO-WALLET:<address>:<time>` before the agent reads that wallet's mandate
- **Inline + fullscreen modes** — voice in the chat panel, or immersive at `/voice`

**Example commands:**
> "Move 300 USDC from Base to Solana and optimize my yield"
> "What's my portfolio risk score?"
> "Find the best stablecoin yield under 10% risk"

Scripted payment demo, exact hosts only, when `SUBGUARD_DEMO=true`:

> "buy 5 USDC at https://api-provider.example/pricing"
> "buy 5 USDC at https://trap.example/pricing"

The first page matches. The second is a hidden subscription and is refused before any vault is funded. Any other host is audited with Firecrawl when `FIRECRAWL_API_KEY` is set.

### On-Chain PDA Vaults (Solana)

Each user gets a Program Derived Address (PDA) vault on Solana Devnet. The vault stores risk preferences and deposit tracking entirely on-chain.

| Instruction | Description |
|---|---|
| `initialize_vault` | Creates a PDA vault with initial risk score (0-100) |
| `update_risk` | Updates the on-chain risk tolerance score |
| `deposit_tracking` | Records deposit amounts in the vault ledger |

- **Program ID:** `QnGoT9yvgVQkJ5DCQF55vVbJxDBM6i683vANbLcVicW`
- **Framework:** Anchor 0.30
- **Network:** Solana Devnet
- **PDA Seeds:** `[user_pubkey, "vault"]`

### Portfolio Dashboard

Real-time portfolio overview pulling live data from the Solana blockchain:

- **SOL Balance** — Live wallet balance from Devnet RPC
- **Vault Deposited** — Total tracked deposits read from PDA account data
- **Risk Score** — On-chain risk tolerance from vault PDA
- **Active Positions** — DeFi protocol allocations across Kamino, Drift, MarginFi, Jito
- **Chain Allocation** — Cross-chain exposure breakdown with animated progress bars

### Text Chat — Hybrid LLM + Deterministic Tools

The chat agent ([`backend/services/agent_service.py`](backend/services/agent_service.py))
is **LLM-first with a deterministic fallback**. When an LLM key is configured
(`ANTHROPIC_API_KEY`, or any OpenAI-compatible endpoint via `LLM_API_KEY`), the
model classifies intent, extracts parameters, and writes the natural-language
reply — while DeFi actions still run through verified tools. With no key set, it
falls back to the keyword router + templates, so there is **zero hard dependency**
on an external LLM. See [`backend/services/llm_service.py`](backend/services/llm_service.py).

| Intent | Trigger Words | Response |
|---|---|---|
| Bridge | "bridge", "move", "transfer", "send" | Optimal route via LI.FI + ready-to-sign tx |
| Yield | "yield", "apy", "optimize", "earn" | Live, risk-adjusted protocol recommendations |
| Risk | "risk", "portfolio", "analyze", "score" | Full portfolio risk breakdown |

**Live DeFi data.** Yield recommendations pull live APY/TVL for Jito, Kamino,
Drift, and MarginFi from each protocol's public API
([`backend/services/defi_data_service.py`](backend/services/defi_data_service.py)),
cached with a short TTL and a per-protocol static fallback so the agent is never
blocked by an upstream outage. Each protocol is tagged `live` or `fallback`.

**Executable bridges.** Because custody is on-device, the backend never signs.
`POST /api/v1/bridge/execute` returns an unsigned LI.FI `transaction_request`
that the wallet (MWA on mobile, wallet-standard on web) signs and broadcasts;
`GET /api/v1/bridge/status/{tx_hash}` tracks it to completion.

Each response includes an actionable card with structured data and (for bridges) a transaction execution button.

---

## Architecture

```
src/
├── components/
│   ├── Header.tsx              # Top nav with wallet button
│   ├── HeroSection.tsx         # Landing page hero with voice orb
│   ├── ChatInterface.tsx       # Unified text + voice chat panel
│   ├── VoiceOrb.tsx            # Animated orb (idle/listening/speaking/processing)
│   ├── VoiceSessionPanel.tsx   # Inline voice mode with waveform + transcripts
│   ├── VoiceConfigModal.tsx    # ElevenLabs Agent ID configuration
│   ├── VaultAnalytics.tsx      # On-chain vault management (init/deposit/risk)
│   ├── PortfolioDashboard.tsx  # Live portfolio stats from chain
│   └── ui/                     # shadcn/radix primitives
├── hooks/
│   ├── useElevenLabsVoice.ts   # ElevenLabs WebSocket streaming hook
│   └── useNeuroVault.ts        # Anchor provider + vault SDK hook
├── lib/
│   ├── neuroVault.ts           # Production SDK (PDA derivation, instructions, fetching)
│   ├── configAddress.ts        # Program ID export
│   └── utils.ts                # Tailwind merge utility
├── idl/
│   └── neuroVaultIDL.json      # Anchor IDL for neuro_vault program
├── pages/
│   ├── Index.tsx               # Landing page
│   ├── Dashboard.tsx           # Main dashboard with tabs
│   ├── Voice.tsx               # Fullscreen immersive voice mode
│   └── NotFound.tsx            # 404 page
├── App.tsx                     # Route definitions
├── main.tsx                    # Entry point with providers
└── index.css                   # Design system tokens + animations
```

### Data Flow

```
┌──────────────┐     WebSocket (PCM16)     ┌────────────────────┐
│   Browser     │ ◄──────────────────────► │  ElevenLabs Conv.  │
│   Microphone  │    audio + transcripts    │  AI WebSocket API  │
└──────┬───────┘                           └────────────────────┘
       │
       ▼
┌──────────────┐     Anchor RPC (confirmed)  ┌──────────────────┐
│  React App   │ ◄──────────────────────────►│  Solana Devnet    │
│  (Vite + TS) │   initialize / update /     │  neuro_vault      │
└──────────────┘   deposit_tracking          │  PDA Accounts     │
                                             └──────────────────┘
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite |
| Styling | Tailwind CSS, shadcn/ui, Framer Motion |
| Blockchain | Solana, Anchor 0.30, @solana/web3.js |
| Wallet | Solana Wallet Adapter (Phantom, Solflare, etc.) |
| Voice AI | ElevenLabs Conversational AI (WebSocket) |
| Audio | Web Audio API, ScriptProcessor, AnalyserNode |
| State | React hooks, localStorage for config persistence |

---

## Démo en ligne (hackathon)

Repo : **[Thedy09/Neuro](https://github.com/Thedy09/Neuro)**.

### Front sur [Vercel](https://vercel.com) — **API ailleurs** (ex. [Render](https://render.com))

Le **`vercel.json`** ne déclare que le service **frontend** (Vite). L’API n’est **pas** buildée sur Vercel.

1. **New Project** → **`Thedy09/Neuro`**, branche **`main`**.
2. **Preset** : **Services** si proposé, ou framework **Vite**. **Root Directory** : vide. Clique **Refresh** si Vercel demandait un `vercel.json`.
3. **Environment (Build)** : **`VITE_API_URL`** = URL **HTTPS de ton API** (**sans** `/` final), ex. `https://neuro-bii5.onrender.com`.
4. **Deploy**. Ouvre ton `.vercel.app`, teste chat / voix (l’API doit avoir les bonnes variables et CORS).

**CORS** (sur l’hébergeur API) : inclure l’origine Vercel exacte + le dev local, ex.  
`["https://ton-site.vercel.app","http://localhost:5173","http://localhost:5174"]`  
(voir `backend/.env.example`.)

### API sur Render (rappel)

Web Service Docker, root vide, **`backend/Dockerfile`**, health **`/health`**, variables depuis **`backend/.env.example`**.

---

**Docker prod tout-en-un (VPS)** : `Dockerfile.web.prod`, `docker-compose.prod.yml`.

---

## Getting Started

### Prerequisites

- Node.js 18+
- A Solana wallet (Phantom recommended)
- Devnet SOL for transactions ([faucet](https://faucet.solana.com))
- ElevenLabs account with a Conversational AI agent ([create one](https://elevenlabs.io/conversational-ai))

### Installation

```bash
# Install dependencies
npm install

# Start development server
npm run dev
```

### Configuration

**Wallet:** Connect any Solana wallet via the top-right button. Switch to Devnet in your wallet settings.

**Voice:** Click the microphone button in the chat or navigate to `/voice`. On first use, you'll be prompted to enter your ElevenLabs Agent ID. This is stored in `localStorage` and persists across sessions.

**Vault:** Navigate to Dashboard > Vault tab. If no vault exists, you'll see the initialization form. Set your risk tolerance (0-100) and sign the transaction to create your PDA vault on-chain.

---

## On-Chain Interaction

### Initialize Vault

```typescript
import { NeuroVaultSDK } from '@/lib/neuroVault';

const sdk = new NeuroVaultSDK(anchorProvider);
const result = await sdk.initializeVault({ riskScore: 34 });
// result.data.signature — transaction hash
// result.data.vaultAddress — PDA address
```

### Update Risk Score

```typescript
const result = await sdk.updateRisk({ newScore: 65 });
```

### Track Deposit

```typescript
const result = await sdk.depositTracking({ amount: 1_000_000_000 }); // 1 SOL in lamports
```

### Fetch Vault Data

```typescript
const result = await sdk.fetchVault(userPublicKey);
// result.data.riskToleranceScore — 0-100
// result.data.totalDeposited — BN (lamports)
// result.data.owner — PublicKey
// result.data.bump — PDA bump seed
```

---

## Voice Integration

### Hook Usage

```typescript
import { useElevenLabsVoice } from '@/hooks/useElevenLabsVoice';

const voice = useElevenLabsVoice({
  agentId: 'your-agent-id',
  onTranscript: (t) => console.log(t.role, t.text),
  onToolCall: async (tool) => {
    // Handle agent tool calls
    return JSON.stringify({ result: 'data' });
  },
});

// Start voice session
await voice.start();

// voice.state — 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking'
// voice.volume — 0-1 (for waveform visualization)
// voice.transcripts — VoiceTranscript[]

// End session
voice.stop();
```

### Supported Tool Calls

The ElevenLabs agent can invoke these client-side tools during conversation:

| Tool | Description |
|---|---|
| `get_yield_analysis` | Returns current DeFi yield opportunities |
| `execute_cross_chain_move` | Finds optimal bridge route |
| `get_portfolio_risk` | Returns portfolio risk assessment |

---

## Design System

The app uses a centralized design system defined in `index.css` and `tailwind.config.ts`:

- **Theme:** Warm ink (`#100E0C`) with copper (`#E07A3D`, `hsl(22, 72%, 56%)`) as the single accent
- **Typography:** Space Grotesk for the wordmark and display, Inter for UI, JetBrains Mono for data
- **Animations:** Custom keyframes for orb glow, waveform bars, voice pulse, shimmer, and breathing effects
- **Tokens:** All colors, gradients, shadows, and transitions defined as CSS custom properties — no inline color values

---

## Routes

| Path | Component | Description |
|---|---|---|
| `/` | Index | Landing page: hero, one-line pillars, wallet and voice |
| `/docs` | Docs | Architecture, transaction flow, and stack |
| `/dashboard` | Dashboard | Tabbed dashboard (Chat, Portfolio, Vault, History) |
| `/voice` | Voice | Fullscreen immersive voice mode |

---

## Scripts

```bash
npm run dev       # Start dev server with HMR
npm run build     # Production build
npm run preview   # Preview production build
npm run lint      # Run ESLint
```

### Backend tests & lint

```bash
pip install -r backend/requirements-dev.txt
make test         # pytest (backend/tests) — services + routers, fully mocked, no network
make lint         # eslint (web) + ruff (backend)
```

---

## CI/CD

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push/PR:

- **Backend** — `ruff check` + `pytest` (49 tests, no live network).
- **Web** — `tsc` type-check + ESLint + production build.
- **Solana program** — `anchor build` (Anchor 0.31.1 via avm).

## Solana dApp Store

Publishing config and a step-by-step guide are included:
[`mobile/dapp-store/config.yaml`](mobile/dapp-store/config.yaml) ·
[`docs/SOLANA_DAPP_STORE.md`](docs/SOLANA_DAPP_STORE.md) (`make dapp-store-init`).

---

## License

MIT

---

<p align="center">
  <sub>Built with React, Solana, ElevenLabs, and Framer Motion</sub>
</p>
