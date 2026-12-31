/** Optional AI lookup helper on mobile: never blocks core offline inventory features. */
const KEY = "brickvault-ai-key";
export const aiKey = () => localStorage.getItem(KEY) || "";
export const setAiKey = (k: string) => (k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY));
export const NO_KEY_HELP =
  "Reconnaissance IA facultative non activée. Ouvrez Réglages → Recherche IA pour activer votre quota inclus ou ajouter une clé avancée. Tout le reste fonctionne 100 % hors ligne. / Optional AI recognition is not enabled yet. Open Settings → AI Piece Lookup to enable it; all catalog, manual & inventory features work offline.";
