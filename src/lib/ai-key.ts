/** Clé de l'IA : celle du serveur. (Téléphone : chacun peut mettre la sienne, src/phone/ai-key.ts) */
export const aiKey = () => process.env.GEMINI_API_KEY || "";

export const NO_KEY_HELP =
  "IA non configurée : ajoutez GEMINI_API_KEY dans le fichier .env.local du serveur (clé gratuite sur aistudio.google.com/apikey), puis relancez.";
