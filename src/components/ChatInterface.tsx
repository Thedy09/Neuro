/**
 * ChatInterface — Unified text + voice AI chat
 *
 * Text and voice share one agent. Voice is the browser microphone.
 *
 * Voice transcripts are merged into the main message stream so the
 * conversation feels continuous regardless of input modality.
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send,
  Bot,
  User,
  Loader2,
  ArrowUpRight,
  Shield,
  TrendingUp,
  Globe,
  Mic,
  Expand,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Keypair, PublicKey, Transaction, VersionedTransaction } from '@solana/web3.js';
import VoiceSessionPanel from './VoiceSessionPanel';
import UpgradeProModal from './UpgradeProModal';
import { useSpeechVoice, type VoiceTranscript } from '@/hooks/useSpeechVoice';
import { isNeuroApiConfigured, postAgentChat } from '@/lib/neuroApi';
import { createWalletProof } from '@/lib/walletProof';
import {
  buildMandateInstruction,
  buildPauseInstruction,
  buildRecordSpendInstruction,
  mandatePda,
  wishFromAction,
} from '@/lib/mandateTx';
import {
  buildGuardedPayment,
  buildInitializeEphemeralVault,
  decodeTermsHash,
  randomSessionId,
} from '@/lib/subguardTx';

// ── Types ────────────────────────────────────────────────────────────────────

interface MessageAction {
  type: 'bridge' | 'yield' | 'risk' | 'mandate' | 'place' | 'pause' | 'denied' | 'subguard';
  data: Record<string, string>;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  action?: MessageAction;
  source?: 'text' | 'voice';
}

// ── Demo responses (used for text-mode) ──────────────────────────────────────

const sampleResponses: Record<string, { content: string; action?: MessageAction }> = {
  bridge: {
    content:
      'I found the optimal route via LI.FI. Bridging 300 USDC from Base to Solana through Stargate. Estimated arrival: ~45 seconds. Gas cost: $0.12. Shall I proceed?',
    action: {
      type: 'bridge',
      data: { from: 'Base', to: 'Solana', amount: '300 USDC', route: 'Stargate', gas: '$0.12', eta: '~45s' },
    },
  },
  yield: {
    content:
      'Based on your medium risk profile, I recommend:\n\n1. **Kamino USDC Vault** - 8.2% APY, low risk\n2. **Drift USDC-SOL** - 12.4% APY, medium risk\n3. **MarginFi Lending** - 6.8% APY, lowest risk\n\nKamino offers the best risk-adjusted return for your profile.',
    action: {
      type: 'yield',
      data: { recommended: 'Kamino USDC Vault', apy: '8.2%', risk: 'Low', liquidity: 'High' },
    },
  },
  risk: {
    content:
      'Your portfolio risk analysis:\n\n- **Stablecoin exposure**: 72% (healthy)\n- **Chain concentration**: 85% Solana (moderate)\n- **Protocol diversification**: 3 protocols (good)\n- **Estimated volatility**: Low-Medium\n\nOverall risk score: **34/100** - Conservative profile.',
    action: {
      type: 'risk',
      data: { score: '34/100', stablecoin: '72%', volatility: 'Low-Medium', status: 'Healthy' },
    },
  },
};

function detectIntent(msg: string): string {
  const l = msg.toLowerCase();
  if (['bridge', 'move', 'transfer', 'send'].some((w) => l.includes(w))) return 'bridge';
  if (['yield', 'apy', 'optimize', 'earn'].some((w) => l.includes(w))) return 'yield';
  if (['risk', 'portfolio', 'analyze', 'score'].some((w) => l.includes(w))) return 'risk';
  return 'yield';
}

// ── ActionCard sub-component ─────────────────────────────────────────────────

const HIDDEN_FIELDS = new Set([
  'transaction',
  'amount_usd',
  'executable',
  'max_per_action_usd',
  'period_budget_usd',
  'expires_at',
  'stables_only',
  'allow_jito',
  'allow_kamino',
  'paused',
]);

const ActionCard: React.FC<{ action: MessageAction }> = ({ action }) => {
  const { t } = useTranslation();
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [funded, setFunded] = useState<{
    session: Keypair;
    sessionId: bigint;
    merchant: string;
    mint: string;
    amount: number;
  } | null>(null);
  const icons = {
    bridge: Globe,
    yield: TrendingUp,
    risk: Shield,
    mandate: Shield,
    place: TrendingUp,
    pause: Shield,
    denied: Shield,
    subguard: Shield,
  };
  const labels = {
    bridge: t('chat.actionLabels.bridge'),
    yield: t('chat.actionLabels.yield'),
    risk: t('chat.actionLabels.risk'),
    mandate: t('chat.actionLabels.mandate'),
    place: t('chat.actionLabels.place'),
    pause: t('chat.actionLabels.pause'),
    denied: t('chat.actionLabels.denied'),
    subguard: t('chat.actionLabels.subguard'),
  };
  const Icon = icons[action.type];
  const visible = Object.entries(action.data).filter(([key]) => !HIDDEN_FIELDS.has(key));

  const sign = async () => {
    if (!publicKey || !sendTransaction) {
      setStatus('Connect a wallet first.');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      if (action.type === 'mandate') {
        const existing = await connection.getAccountInfo(mandatePda(publicKey));
        const tx = new Transaction().add(
          buildMandateInstruction(publicKey, wishFromAction(action.data), existing != null),
        );
        const signature = await sendTransaction(tx, connection);
        await connection.confirmTransaction(signature, 'confirmed');
        setStatus(signature);
        return;
      }
      if (action.type === 'pause') {
        const tx = new Transaction().add(
          buildPauseInstruction(publicKey, action.data.paused !== 'false'),
        );
        const signature = await sendTransaction(tx, connection);
        await connection.confirmTransaction(signature, 'confirmed');
        setStatus(signature);
        return;
      }
      if (action.type === 'subguard' && action.data.approved === 'true' && action.data.merchant_wallet) {
        const amount = Number(action.data.amount_usd || '0');
        const mint = action.data.usdc_mint;
        const merchant = action.data.merchant_wallet;
        if (!mint) throw new Error('Missing USDC mint');
        const micro = BigInt(Math.round(amount * 1_000_000));

        if (!funded) {
          const session = Keypair.generate();
          const sessionId = randomSessionId();
          const instructions = await buildInitializeEphemeralVault({
            connection,
            owner: publicKey,
            sessionSigner: session.publicKey,
            merchant: new PublicKey(merchant),
            usdcMint: new PublicKey(mint),
            sessionId,
            maxAmount: micro,
            ttlSeconds: Number(action.data.ttl_seconds || '600'),
            termsHash: decodeTermsHash(action.data.terms_hash || ''),
          });
          const tx = new Transaction().add(...instructions);
          const signature = await sendTransaction(tx, connection);
          await connection.confirmTransaction(signature, 'confirmed');
          setFunded({ session, sessionId, merchant, mint, amount });
          try {
            const spend = new Transaction().add(buildRecordSpendInstruction(publicKey, amount));
            const spendSig = await sendTransaction(spend, connection);
            await connection.confirmTransaction(spendSig, 'confirmed');
            setStatus(`${signature} — vault funded. Pay the merchant next.`);
          } catch {
            setStatus(`${signature} — vault funded, mandate budget not updated. Pay the merchant next.`);
          }
          return;
        }

        const instructions = await buildGuardedPayment({
          connection,
          owner: publicKey,
          sessionSigner: funded.session.publicKey,
          merchant: new PublicKey(funded.merchant),
          usdcMint: new PublicKey(funded.mint),
          sessionId: funded.sessionId,
          amount: BigInt(Math.round(funded.amount * 1_000_000)),
        });
        const { blockhash } = await connection.getLatestBlockhash();
        const tx = new Transaction({ feePayer: publicKey, recentBlockhash: blockhash }).add(
          ...instructions,
        );
        tx.partialSign(funded.session);
        const signature = await sendTransaction(tx, connection);
        await connection.confirmTransaction(signature, 'confirmed');
        setFunded(null);
        setStatus(signature);
        return;
      }
      if (action.type === 'place' && action.data.transaction) {
        const raw = Uint8Array.from(atob(action.data.transaction), (char) => char.charCodeAt(0));
        const vtx = VersionedTransaction.deserialize(raw);
        const signature = await sendTransaction(vtx, connection);
        await connection.confirmTransaction(signature, 'confirmed');
        const amount = Number(action.data.amount_usd);
        if (Number.isFinite(amount) && amount > 0) {
          try {
            const spend = new Transaction().add(buildRecordSpendInstruction(publicKey, amount));
            const spendSig = await sendTransaction(spend, connection);
            await connection.confirmTransaction(spendSig, 'confirmed');
          } catch {
            setStatus(`${signature} — placement sent, on-chain budget not updated`);
            return;
          }
        }
        setStatus(signature);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Signature failed');
    } finally {
      setBusy(false);
    }
  };

  const canSign =
    action.type === 'mandate' ||
    action.type === 'pause' ||
    (action.type === 'place' && action.data.executable === 'true' && !!action.data.transaction) ||
    (action.type === 'subguard' && action.data.approved === 'true' && !!action.data.merchant_wallet);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-3 p-4 rounded-lg border border-primary/20 bg-primary/5"
    >
      <div className="flex items-center gap-2 mb-3">
        <Icon className="w-4 h-4 text-primary" />
        <span className="text-xs font-semibold text-primary uppercase tracking-wide">
          {labels[action.type]}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {visible.map(([key, value]) => (
          <div key={key} className="flex flex-col">
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{key}</span>
            <span className="text-sm font-medium text-foreground break-all">{value}</span>
          </div>
        ))}
      </div>
      {canSign && (
        <button
          onClick={() => void sign()}
          disabled={busy}
          className="mt-3 w-full py-2 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:opacity-90 transition-opacity flex items-center justify-center gap-1 disabled:opacity-40"
        >
          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
          {funded ? 'Pay the merchant' : t('chat.executeTransaction')} <ArrowUpRight className="w-3 h-3" />
        </button>
      )}
      {status && (
        <p className="mt-2 text-[10px] font-mono text-muted-foreground break-all">{status}</p>
      )}
    </motion.div>
  );
};

// ── Main ChatInterface ───────────────────────────────────────────────────────

const ChatInterface: React.FC = () => {
  const navigate = useNavigate();
  const { publicKey, signMessage } = useWallet();
  const { t } = useTranslation();

  // ── Text chat state ────────────────────────────────────────────────────
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: '1',
      role: 'assistant',
      content: t('chat.welcome'),
      timestamp: new Date(),
      source: 'text',
    },
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatSessionIdRef = useRef<string | undefined>(undefined);

  // ── Voice state ────────────────────────────────────────────────────────
  const [voiceMode, setVoiceMode] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  const processedTranscriptsRef = useRef<Set<string>>(new Set());

  const handleTranscript = useCallback((transcript: VoiceTranscript) => {
    if (!transcript.isFinal) return;
    const key = `${transcript.role}-${transcript.text}-${transcript.timestamp.getTime()}`;
    if (processedTranscriptsRef.current.has(key)) return;
    processedTranscriptsRef.current.add(key);
    setMessages((prev) => [
      ...prev,
      {
        id: `voice-${Date.now()}-${Math.random()}`,
        role: transcript.role === 'agent' ? 'assistant' : 'user',
        content: transcript.text,
        timestamp: transcript.timestamp,
        source: 'voice',
      },
    ]);
  }, []);

  const voice = useSpeechVoice({
    walletAddress: publicKey?.toBase58(),
    getWalletProof: async () => {
      const wallet = publicKey?.toBase58();
      if (!wallet || !signMessage) return null;
      return createWalletProof(wallet, signMessage);
    },
    onTranscript: handleTranscript,
    onQuotaExceeded: () => {
      setVoiceMode(false);
      setShowUpgradeModal(true);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content: t('chat.voiceError', { error: err }),
          timestamp: new Date(),
          source: 'voice',
        },
      ]);
      setVoiceMode(false);
    },
  });

  // ── Scroll to bottom ──────────────────────────────────────────────────
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(scrollToBottom, [messages, scrollToBottom]);

  // ── Text send handler ─────────────────────────────────────���───────────
  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || isTyping) return;

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: trimmed,
      timestamp: new Date(),
      source: 'text',
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsTyping(true);

    try {
      if (isNeuroApiConfigured()) {
        const wallet = publicKey?.toBase58();
        const proof = wallet && signMessage ? await createWalletProof(wallet, signMessage) : null;
        const result = await postAgentChat({
          message: trimmed,
          session_id: chatSessionIdRef.current,
          wallet_address: wallet,
          wallet_message: proof?.wallet_message,
          wallet_signature: proof?.wallet_signature,
        });
        chatSessionIdRef.current = result.session_id;

        let action: MessageAction | undefined;
        const rawAction = result.action;
        const known = ['bridge', 'yield', 'risk', 'mandate', 'place', 'pause', 'denied', 'subguard'] as const;
        if (rawAction && (known as readonly string[]).includes(rawAction.type)) {
          const data: Record<string, string> = {};
          for (const [k, v] of Object.entries(rawAction.data ?? {})) {
            data[k] = typeof v === 'string' ? v : String(v);
          }
          action = { type: rawAction.type as MessageAction['type'], data };
        }

        const aiMsg: Message = {
          id: `${Date.now()}-api`,
          role: 'assistant',
          content: result.response,
          timestamp: new Date(),
          action,
          source: 'text',
        };
        setMessages((prev) => [...prev, aiMsg]);
      } else {
        const intent = detectIntent(trimmed);
        const response = sampleResponses[intent] || sampleResponses.yield;
        await new Promise((r) => setTimeout(r, 600 + Math.random() * 400));
        const aiMsg: Message = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: response.content,
          timestamp: new Date(),
          action: response.action,
          source: 'text',
        };
        setMessages((prev) => [...prev, aiMsg]);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: t('chat.apiError', { error: msg }),
          timestamp: new Date(),
          source: 'text',
        },
      ]);
    } finally {
      setIsTyping(false);
    }
  }, [input, isTyping, publicKey, signMessage, t]);

  // ── Voice toggle handler ──────────────────────────────────────────────
  const handleVoiceToggle = useCallback(() => {
    if (voice.isActive) {
      voice.stop();
      setVoiceMode(false);
      return;
    }
    setVoiceMode(true);
  }, [voice]);

  useEffect(() => {
    if (voiceMode && !voice.isActive) {
      void voice.start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceMode]);

  // ── Render: Voice mode ─────────────────────────────────────────────────

  if (voiceMode) {
    return (
      <>
        <VoiceSessionPanel
          state={voice.state}
          transcripts={voice.transcripts}
          volume={voice.volume}
          conversationId={voice.conversationId}
          onStop={() => {
            voice.stop();
            setVoiceMode(false);
          }}
        />
        <UpgradeProModal
          open={showUpgradeModal}
          onClose={() => setShowUpgradeModal(false)}
        />
      </>
    );
  }

  // ── Render: Text mode ──────────────────────────────────────────────────

  return (
    <>
      <div className="flex flex-col h-full">
        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <AnimatePresence>
            {messages.map((msg) => (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${
                    msg.role === 'assistant' ? 'bg-primary/20' : 'bg-secondary'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <Bot className="w-3.5 h-3.5 text-primary" />
                  ) : (
                    <User className="w-3.5 h-3.5 text-muted-foreground" />
                  )}
                </div>
                <div
                  className={`max-w-[80%] ${
                    msg.role === 'user'
                      ? 'bg-primary/10 border border-primary/20 rounded-2xl rounded-tr-sm px-4 py-2.5'
                      : 'bg-secondary/50 border border-border rounded-2xl rounded-tl-sm px-4 py-2.5'
                  }`}
                >
                  <div className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                    {msg.content.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
                      part.startsWith('**') && part.endsWith('**') ? (
                        <strong key={i} className="font-semibold text-primary">
                          {part.slice(2, -2)}
                        </strong>
                      ) : (
                        <span key={i}>{part}</span>
                      ),
                    )}
                  </div>
                  {msg.action && <ActionCard action={msg.action} />}
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {msg.source === 'voice' && (
                      <span className="px-1.5 py-0.5 text-[8px] font-medium rounded-full bg-primary/10 text-primary border border-primary/20">
                        {t('chat.voiceBadge')}
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>

          {isTyping && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3">
              <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center">
                <Bot className="w-3.5 h-3.5 text-primary" />
              </div>
              <div className="bg-secondary/50 border border-border rounded-2xl rounded-tl-sm px-4 py-3 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                <span className="text-xs text-muted-foreground">{t('chat.typing')}</span>
              </div>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Input area */}
        <div className="p-4 border-t border-border">
          <div className="flex items-center gap-3">
            {/* Voice buttons */}
            <div className="flex flex-shrink-0 gap-1.5">
              <button
                onClick={handleVoiceToggle}
                aria-label={t('chat.startVoice')}
                className="relative w-12 h-12 rounded-full flex items-center justify-center border-2 border-border bg-secondary hover:border-primary/40 hover:bg-primary/10 active:scale-95 transition-all group"
                title={t('chat.inlineVoiceTitle')}
              >
                <Mic className="w-5 h-5 text-muted-foreground group-hover:text-primary transition-colors" />
                <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-success border-2 border-card animate-pulse" />
              </button>
              <button
                onClick={() => navigate('/voice')}
                aria-label={t('chat.fullscreenVoice')}
                className="w-12 h-12 rounded-full flex items-center justify-center border-2 border-border bg-secondary hover:border-primary/40 hover:bg-primary/10 active:scale-95 transition-all group"
                title={t('chat.fullscreenVoiceTitle')}
              >
                <Expand className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </button>
            </div>

            <div className="flex-1 flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-secondary/30 focus-within:border-primary/40 transition-colors">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder={t('chat.placeholder')}
                aria-label={t('chat.messageNeuro')}
                className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none"
              />
              <button
                onClick={handleSend}
                disabled={!input.trim() || isTyping}
                aria-label={t('chat.sendMessage')}
                className="p-2 rounded-lg bg-primary text-primary-foreground disabled:opacity-30 hover:opacity-90 active:scale-95 transition-all"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-2 ml-[4.25rem]">
            {[t('chat.suggestions.bridge'), t('chat.suggestions.yield'), t('chat.suggestions.risk')].map((q) => (
              <button
                key={q}
                onClick={() => setInput(q)}
                className="px-2.5 py-1 text-[10px] font-medium text-muted-foreground border border-border rounded-full hover:border-primary/30 hover:text-foreground transition-all"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </div>

      <UpgradeProModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
      />
    </>
  );
};

export default ChatInterface;