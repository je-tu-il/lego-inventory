"use client";

import { useEffect, useState } from "react";

export type Lang = "fr" | "en";

const LANG_KEY = "studshelf_lang";
const LANG_EVENT = "studshelf-lang-change";

export const TRADEMARK_DISCLAIMER: Record<Lang, string> = {
  fr: "Compatible avec les sets de briques de construction. Non affilié au groupe LEGO®. Les marques citées appartiennent à leurs propriétaires respectifs.",
  en: "Compatible with building brick sets. Not affiliated with or endorsed by the LEGO® Group. All trademarks belong to their respective owners.",
};

export function getLang(): Lang {
  if (typeof window === "undefined") return "fr";
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (saved === "fr" || saved === "en") return saved;
    return window.navigator.language?.toLowerCase().startsWith("en") ? "en" : "fr";
  } catch {
    return "fr";
  }
}

export function setLang(next: Lang): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LANG_KEY, next);
    document.documentElement.lang = next;
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: next }));
  } catch {
    // ignore storage errors
  }
}

export function toggleLang(): Lang {
  const next: Lang = getLang() === "fr" ? "en" : "fr";
  setLang(next);
  return next;
}

export function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setState] = useState<Lang>("fr");

  useEffect(() => {
    const initial = getLang();
    setState(initial);
    document.documentElement.lang = initial;
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<Lang>).detail;
      setState(detail === "en" ? "en" : "fr");
    };
    window.addEventListener(LANG_EVENT, onChange);
    return () => window.removeEventListener(LANG_EVENT, onChange);
  }, []);

  return [lang, setLang];
}
