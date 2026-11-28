import React, { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Pressable, Alert } from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
} from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from "expo-av";
import { VoiceOrb } from "../src/components/VoiceOrb";
import { useI18n } from "../src/i18n";
import { createWalletProof } from "../src/lib/walletProof";
import { agentApi, voiceApi } from "../src/services/api";
import { useWalletStore } from "../src/store/walletStore";

type VoiceState =
  | "idle"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking";

export default function VoiceScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const { address, signMessage } = useWalletStore();
  const stateLabels: Record<VoiceState, string> = {
    idle: t("voicePage.states.idle"),
    recording: t("voicePage.states.listening"),
    transcribing: t("voicePage.states.processing"),
    thinking: t("chat.typing"),
    speaking: t("voicePage.states.speaking"),
  };
  const demoPrompts = [
    t("chat.suggestions.bridge"),
    t("chat.suggestions.risk"),
    t("chat.suggestions.yield"),
    t("chat.suggestions.subguard"),
  ];
  const [state, setState] = useState<VoiceState>("idle");
  const [lastPrompt, setLastPrompt] = useState<string>("");
  const [lastResponse, setLastResponse] = useState<string>("");
  const soundRef = useRef<Audio.Sound | null>(null);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const sessionRef = useRef<string | undefined>(undefined);
  const cyclePromptIdxRef = useRef(0);

  const setPlaybackMode = useCallback(async () => {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  }, []);

  const setRecordingMode = useCallback(async () => {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
      staysActiveInBackground: false,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
    });
  }, []);

  useEffect(() => {
    setPlaybackMode().catch(() => {});
    return () => {
      soundRef.current?.unloadAsync().catch(() => {});
      recordingRef.current?.stopAndUnloadAsync().catch(() => {});
    };
  }, [setPlaybackMode]);

  const speakResponse = useCallback(
    async (text: string) => {
      let dataUri: string;
      try {
        dataUri = await voiceApi.tts(text);
      } catch {
        setLastResponse(text);
        setState("idle");
        return;
      }

      if (soundRef.current) {
        try {
          await soundRef.current.unloadAsync();
        } catch {
          /* ignore */
        }
        soundRef.current = null;
      }

      const { sound } = await Audio.Sound.createAsync(
        { uri: dataUri },
        { shouldPlay: true, volume: 1.0 }
      );
      soundRef.current = sound;
      setState("speaking");

      sound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          setState("idle");
          sound.unloadAsync().catch(() => {});
          soundRef.current = null;
        }
      });
    },
    []
  );

  const runPrompt = useCallback(
    async (prompt: string) => {
      setLastPrompt(prompt);
      setState("thinking");
      try {
        let proof: { wallet_message?: string; wallet_signature?: string } = {};
        if (address) {
          try {
            proof = await createWalletProof(address, signMessage);
          } catch {
            proof = {};
          }
        }
        const chat = (await agentApi.chat({
          message: prompt,
          wallet_address: address ?? undefined,
          wallet_message: proof.wallet_message,
          wallet_signature: proof.wallet_signature,
          session_id: sessionRef.current,
          channel: "voice",
        })) as { session_id: string; response: string; spoken?: string | null };
        sessionRef.current = chat.session_id;
        const spoken = chat.spoken || chat.response;
        setLastResponse(spoken);
        await speakResponse(spoken);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        Alert.alert(t("voicePage.orbStart"), msg);
        setState("idle");
      }
    },
    [address, signMessage, speakResponse, t]
  );

  const startRecording = useCallback(async () => {
    if (state !== "idle") return;
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(t("voicePage.orbStart"), t("voicePage.poweredBy"));
        return;
      }
      await setRecordingMode();
      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      recordingRef.current = recording;
      setState("recording");
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(t("voicePage.orbStart"), msg);
      setState("idle");
    }
  }, [state, setRecordingMode]);

  const stopAndProcessRecording = useCallback(async () => {
    const recording = recordingRef.current;
    if (!recording) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setState("transcribing");
    recordingRef.current = null;

    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      await setPlaybackMode();
      if (!uri) throw new Error("No audio captured");

      const stt = await voiceApi.stt(uri);
      const text = stt.text.trim();
      if (!text) throw new Error("Empty transcript");
      await runPrompt(text);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(t("voicePage.orbStart"), msg);
      setState("idle");
    }
  }, [runPrompt, setPlaybackMode, t]);

  const handleOrbPress = useCallback(() => {
    if (state === "speaking") {
      soundRef.current?.stopAsync().catch(() => {});
      soundRef.current?.unloadAsync().catch(() => {});
      soundRef.current = null;
      setState("idle");
      return;
    }
    if (state !== "idle") return;
    const next = demoPrompts[cyclePromptIdxRef.current % demoPrompts.length];
    cyclePromptIdxRef.current += 1;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    runPrompt(next);
  }, [demoPrompts, state, runPrompt]);

  const micActive = state === "recording";
  const busy = state !== "idle" && state !== "recording";

  return (
    <View className="flex-1 bg-neuro-bg">
      <LinearGradient
        colors={["#100E0C", "#1A1612", "#100E0C"]}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />

      <View className="px-4 pt-14 pb-3 flex-row items-center justify-between">
        <Pressable onPress={() => router.back()}>
          <Text className="text-neuro-muted text-sm">← {t("voicePage.back")}</Text>
        </Pressable>
        <View className="flex-row items-center gap-2">
          <View
            className={`w-2 h-2 rounded-full ${
              state === "idle" ? "bg-neuro-muted" : "bg-neuro-success"
            }`}
          />
          <Text className="text-white text-sm font-semibold">{t("nav.voice")}</Text>
        </View>
        <Pressable onPress={() => router.push("/chat")}>
          <Text className="text-neuro-cyan text-sm">{t("voicePage.textChat")}</Text>
        </Pressable>
      </View>

      <View className="flex-1 items-center justify-center px-8">
        <Animated.View entering={FadeIn.duration(400)}>
          <Text className="text-neuro-muted text-xs font-mono uppercase tracking-widest mb-8 text-center">
            {stateLabels[state]}
          </Text>
        </Animated.View>

        <Animated.View entering={FadeInUp.duration(600)}>
          <VoiceOrb
            size="xl"
            isListening={state === "recording"}
            isSpeaking={state === "speaking"}
            isProcessing={state === "transcribing" || state === "thinking"}
            onPress={handleOrbPress}
          />
        </Animated.View>

        <Animated.View entering={FadeInDown.delay(300).duration(400)}>
          {lastPrompt ? (
            <Text className="text-neuro-cyan text-sm text-center mt-10 leading-6 px-4 font-mono">
              "{lastPrompt}"
            </Text>
          ) : (
            <Text className="text-neuro-muted text-xs text-center mt-10 leading-5 px-6 font-mono">
              {t("voicePage.hints.idle")}
            </Text>
          )}
          {lastResponse ? (
            <Text className="text-neuro-muted text-xs text-center mt-4 leading-5 px-4">
              {lastResponse}
            </Text>
          ) : null}
        </Animated.View>
      </View>

      <View className="px-8 pb-10 items-center">
        <Pressable
          onPressIn={startRecording}
          onPressOut={stopAndProcessRecording}
          disabled={busy}
          className={`w-20 h-20 rounded-full items-center justify-center ${
            micActive
              ? "bg-neuro-danger"
              : busy
              ? "bg-neuro-card border border-neuro-border opacity-60"
              : "bg-neuro-cyan"
          }`}
        >
          <Text className="text-2xl">{micActive ? "■" : "🎙"}</Text>
        </Pressable>
        <Text className="text-neuro-muted text-[10px] text-center mt-3">
          {micActive
            ? t("voicePage.states.listening")
            : busy
            ? t("voicePage.states.processing")
            : t("voicePage.poweredBy")}
        </Text>
      </View>
    </View>
  );
}
