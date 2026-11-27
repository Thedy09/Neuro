/**
 * Browser voice for the same NEURO agent the text chat uses.
 *
 * SpeechRecognition turns speech into text. speechSynthesis reads the
 * agent's short receipt. No ElevenLabs key, no second brain.
 */

import { useCallback, useRef, useState } from "react";
import { getVoiceUsage, isNeuroApiConfigured, postAgentChat } from "@/lib/neuroApi";

export type VoiceState = "idle" | "connecting" | "listening" | "processing" | "speaking";

export interface VoiceTranscript {
  role: "user" | "agent";
  text: string;
  isFinal: boolean;
  timestamp: Date;
}

interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface BrowserRecognizer {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface UseSpeechVoiceOptions {
  walletAddress?: string;
  getWalletProof?: () => Promise<{ wallet_message: string; wallet_signature: string } | null>;
  onTranscript?: (transcript: VoiceTranscript) => void;
  onError?: (error: string) => void;
  onStateChange?: (state: VoiceState) => void;
  onQuotaExceeded?: () => void;
}

function recognitionCtor(): (new () => BrowserRecognizer) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => BrowserRecognizer;
    webkitSpeechRecognition?: new () => BrowserRecognizer;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function toSpeech(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/[#*`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 480);
}

export function useSpeechVoice(options: UseSpeechVoiceOptions) {
  const { walletAddress, getWalletProof, onTranscript, onError, onStateChange, onQuotaExceeded } = options;
  const [state, setState] = useState<VoiceState>("idle");
  const [transcripts, setTranscripts] = useState<VoiceTranscript[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [volume, setVolume] = useState(0);

  const activeRef = useRef(false);
  const sessionRef = useRef<string | undefined>(undefined);
  const recognizerRef = useRef<BrowserRecognizer | null>(null);
  const stateRef = useRef<VoiceState>("idle");
  const listenRef = useRef<() => void>(() => {});
  const handleUtteranceRef = useRef<(text: string) => void>(() => {});

  const setVoiceState = useCallback(
    (next: VoiceState) => {
      stateRef.current = next;
      setState(next);
      onStateChange?.(next);
      setVolume(next === "listening" || next === "speaking" ? 0.65 : 0);
    },
    [onStateChange],
  );

  const pushTranscript = useCallback(
    (role: VoiceTranscript["role"], text: string) => {
      const entry: VoiceTranscript = { role, text, isFinal: true, timestamp: new Date() };
      setTranscripts((prev) => [...prev, entry]);
      onTranscript?.(entry);
    },
    [onTranscript],
  );

  const speak = useCallback(
    (text: string) =>
      new Promise<void>((resolve) => {
        if (typeof window === "undefined" || !window.speechSynthesis) {
          resolve();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(toSpeech(text));
        utterance.lang = navigator.language || "en-US";
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      }),
    [],
  );

  const stop = useCallback(() => {
    activeRef.current = false;
    recognizerRef.current?.stop();
    recognizerRef.current = null;
    window.speechSynthesis?.cancel();
    setVoiceState("idle");
  }, [setVoiceState]);

  const listen = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || !activeRef.current) return;
    const recognizer = new Ctor();
    recognizer.lang = navigator.language || "en-US";
    recognizer.interimResults = false;
    recognizer.continuous = false;
    recognizerRef.current = recognizer;
    setVoiceState("listening");

    recognizer.onresult = (event) => {
      const result = event.results[event.resultIndex];
      const text = result?.[0]?.transcript?.trim();
      if (!text || !activeRef.current) return;
      recognizer.stop();
      handleUtteranceRef.current(text);
    };
    recognizer.onerror = (event) => {
      if (!activeRef.current) return;
      if (event.error === "no-speech" || event.error === "aborted") return;
      onError?.(event.error);
      stop();
    };
    recognizer.onend = () => {
      if (activeRef.current && stateRef.current === "listening") {
        listenRef.current();
      }
    };
    try {
      recognizer.start();
    } catch {
      onError?.("Microphone is already in use");
    }
  }, [onError, setVoiceState, stop]);

  const handleUtterance = useCallback(
    async (text: string) => {
      pushTranscript("user", text);
      setVoiceState("processing");
      try {
        const proof = (await getWalletProof?.()) ?? null;
        const result = await postAgentChat({
          message: text,
          wallet_address: walletAddress,
          wallet_message: proof?.wallet_message,
          wallet_signature: proof?.wallet_signature,
          session_id: sessionRef.current,
          channel: "voice",
        });
        sessionRef.current = result.session_id;
        setConversationId(result.session_id);
        const reply = result.spoken || result.response;
        pushTranscript("agent", reply);
        if (!activeRef.current) return;
        setVoiceState("speaking");
        await speak(reply);
        if (activeRef.current) listenRef.current();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Voice request failed";
        if (message.includes("429") || message.toLowerCase().includes("voice limit")) {
          onQuotaExceeded?.();
          stop();
          return;
        }
        onError?.(message);
        stop();
      }
    },
    [getWalletProof, onError, onQuotaExceeded, pushTranscript, setVoiceState, speak, stop, walletAddress],
  );

  listenRef.current = listen;
  handleUtteranceRef.current = handleUtterance;

  const start = useCallback(async () => {
    if (activeRef.current) return;
    if (!recognitionCtor()) {
      onError?.("This browser has no speech recognition. Chrome or Edge can run the voice mandate.");
      return;
    }
    if (!isNeuroApiConfigured()) {
      onError?.("VITE_API_URL is not set");
      return;
    }
    setVoiceState("connecting");
    try {
      const usage = await getVoiceUsage(walletAddress);
      if (!usage.is_pro && usage.limit > 0 && usage.remaining === 0) {
        onQuotaExceeded?.();
        setVoiceState("idle");
        return;
      }
    } catch {
      // Quota lookup failing should not block a local microphone.
    }
    activeRef.current = true;
    listen();
  }, [listen, onError, onQuotaExceeded, setVoiceState, walletAddress]);

  return {
    state,
    isActive: state !== "idle",
    transcripts,
    conversationId,
    volume,
    start,
    stop,
  };
}
