import { useSyncExternalStore } from "react";
import en from "../../src/i18n/locales/en.json";
import fr from "../../src/i18n/locales/fr.json";

export type Language = "fr" | "en";

const dictionaries = { fr, en } as const;

let language: Language = "fr";
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return language;
}

export function setLanguage(next: Language) {
  if (next === language) return;
  language = next;
  listeners.forEach((listener) => listener());
}

function read(source: unknown, path: string): string | undefined {
  let current: unknown = source;
  for (const part of path.split(".")) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" ? current : undefined;
}

export function translate(
  key: string,
  vars?: Record<string, string | number>,
): string {
  let text = read(dictionaries[language], key) ?? read(dictionaries.en, key) ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{{${name}}}`, String(value));
    }
  }
  return text;
}

export function useI18n() {
  const current = useSyncExternalStore(
    (onStoreChange) => {
      listeners.add(onStoreChange);
      return () => listeners.delete(onStoreChange);
    },
    getLanguage,
    getLanguage,
  );

  return {
    language: current,
    setLanguage,
    t: (key: string, vars?: Record<string, string | number>) => {
      void current;
      return translate(key, vars);
    },
  };
}
