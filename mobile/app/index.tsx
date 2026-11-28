import React from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  FadeInDown,
  FadeInUp,
} from "react-native-reanimated";
import { VoiceOrb } from "../src/components/VoiceOrb";
import { useI18n } from "../src/i18n";
import { useWalletStore, CLUSTER_LABEL } from "../src/store/walletStore";

export default function OnboardingScreen() {
  const router = useRouter();
  const { connected } = useWalletStore();
  const { t, language, setLanguage } = useI18n();
  const pillars = [
    ["ai", t("hero.features.ai.label"), t("hero.features.ai.desc")],
    ["crossChain", t("hero.features.crossChain.label"), t("hero.features.crossChain.desc")],
    ["risk", t("hero.features.risk.label"), t("hero.features.risk.desc")],
    ["subguard", t("hero.features.subguard.label"), t("hero.features.subguard.desc")],
  ] as const;

  return (
    <View className="flex-1 bg-neuro-bg">
      {/* Background gradient */}
      <LinearGradient
        colors={["#100E0C", "#1A1612", "#100E0C"]}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />

      {/* Grid pattern overlay */}
      <View
        className="absolute inset-0 opacity-10"
        style={{
          borderWidth: 0.5,
          borderColor: "#3A312820",
        }}
      />

      <View className="flex-1 items-center justify-center px-6">
        {/* Badge */}
        <Animated.View entering={FadeInDown.delay(100).duration(600)}>
          <View className="flex-row items-center bg-neuro-surface border border-neuro-border rounded-full px-4 py-2 mb-8">
            <View className="w-2 h-2 rounded-full bg-neuro-success mr-2" />
            <Text className="text-neuro-muted text-xs font-mono uppercase tracking-widest">
              {t("hero.badge", { cluster: CLUSTER_LABEL })}
            </Text>
          </View>
        </Animated.View>

        <Pressable
          onPress={() => setLanguage(language === "fr" ? "en" : "fr")}
          className="absolute top-14 right-6"
        >
          <Text className="text-neuro-cyan text-xs font-semibold">
            {language === "fr" ? "EN" : "FR"}
          </Text>
        </Pressable>

        {/* Heading */}
        <Animated.View entering={FadeInDown.delay(200).duration(800)}>
          <Text className="text-white text-4xl font-bold text-center mb-2 tracking-tight">
            {t("hero.titleLine1")}
            <Text className="text-neuro-cyan">{t("hero.titleGradient")}</Text>
          </Text>
          <Text className="text-white text-4xl font-bold text-center mb-4 tracking-tight">
            {t("hero.titleLine2")}
          </Text>
        </Animated.View>

        {/* Subtitle */}
        <Animated.View entering={FadeInDown.delay(400).duration(600)}>
          <Text className="text-neuro-muted text-base text-center leading-6 mb-10 px-4">
            {t("hero.subtitle")}
          </Text>
        </Animated.View>

        {/* Voice Orb */}
        <Animated.View entering={FadeInUp.delay(600).duration(800)}>
          <VoiceOrb size="lg" />
          <Text className="text-neuro-muted text-xs text-center mt-4 font-mono px-8">
            {t("hero.orbHint")}
          </Text>
        </Animated.View>

        {/* CTAs */}
        <Animated.View
          entering={FadeInUp.delay(800).duration(600)}
          className="w-full mt-12 gap-3"
        >
          <Pressable
            onPress={() =>
              router.push(connected ? "/dashboard" : "/connect")
            }
            className="bg-neuro-cyan rounded-xl py-4 items-center active:opacity-80"
          >
            <Text className="text-neuro-bg text-base font-semibold">
              {connected ? t("hero.ctaConnected") : t("hero.ctaDisconnected")}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push("/voice")}
            className="border border-neuro-border rounded-xl py-4 items-center active:opacity-80"
          >
            <Text className="text-white text-base font-medium">
              {t("hero.ctaVoice")}
            </Text>
          </Pressable>
        </Animated.View>

        <Animated.View
          entering={FadeInUp.delay(1000).duration(600)}
          className="mt-8 gap-2 px-2"
        >
          {pillars.map(([key, label, desc]) => (
            <Text key={key} className="text-center text-xs text-neuro-muted">
              <Text className="text-white font-medium">{label}</Text>
              <Text className="text-neuro-cyan">{"  ·  "}</Text>
              {desc}
            </Text>
          ))}
        </Animated.View>
        <Pressable onPress={() => router.push("/docs")} className="mt-6">
          <Text className="text-neuro-muted text-xs">{t("nav.docs")}</Text>
        </Pressable>
      </View>
    </View>
  );
}
