import React from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useI18n } from "../src/i18n";

const LAYERS = ["frontend", "ai", "backend", "contracts"] as const;

export default function DocsScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const flow = [
    t("architecture.flow.0"),
    t("architecture.flow.1"),
    t("architecture.flow.2"),
    t("architecture.flow.3"),
    t("architecture.flow.4"),
    t("architecture.flow.5"),
    t("architecture.flow.6"),
    t("architecture.flow.7"),
  ];

  return (
    <View className="flex-1 bg-neuro-bg">
      <View className="px-4 pt-14 pb-3 flex-row items-center">
        <Pressable onPress={() => router.back()}>
          <Text className="text-neuro-muted text-sm">← {t("voicePage.back")}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }}>
        <Text className="text-neuro-cyan text-xs font-semibold uppercase tracking-widest mb-3">
          {t("architecture.badge")}
        </Text>
        <Text className="text-white text-3xl font-bold mb-3">
          {t("architecture.title")}
          <Text className="text-neuro-cyan">{t("architecture.titleGradient")}</Text>
        </Text>
        <Text className="text-neuro-muted text-sm leading-6 mb-6">
          {t("architecture.subtitle")}
        </Text>
        {LAYERS.map((layer) => (
          <View
            key={layer}
            className="bg-neuro-surface border border-neuro-border rounded-xl p-4 mb-3"
          >
            <Text className="text-white text-base font-semibold mb-1">
              {t(`architecture.layers.${layer}.title`)}
            </Text>
            <Text className="text-neuro-muted text-sm leading-5">
              {t(`architecture.layers.${layer}.desc`)}
            </Text>
          </View>
        ))}
        <Text className="text-white text-lg font-semibold mt-4 mb-3">
          {t("architecture.flowTitle")}
        </Text>
        {flow.map((step, index) => (
          <Text key={step} className="text-neuro-muted text-sm mb-2">
            {index + 1}. {step}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}
