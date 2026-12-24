/** L'IA est facultative sur le téléphone : chacun peut mettre sa propre clé gratuite */
const KEY = "brickvault-ai-key";
export const aiKey = () => localStorage.getItem(KEY) || "";
export const setAiKey = (k: string) => (k.trim() ? localStorage.setItem(KEY, k.trim()) : localStorage.removeItem(KEY));
export const NO_KEY_HELP =
  "Cette recherche a besoin d'une clé d'IA gratuite : touchez les réglages en haut à droite. Tout le reste marche sans.";
