# BrickVault — Inventaire LEGO & Scan IA

Application web privée (Next.js + Tailwind + Gemini Vision) pour gérer vos sets LEGO, suivre vos pièces manquantes et les retrouver au sol en filmant votre vrac.

## Fonctionnalités
- **Synchronisé entre tous les appareils de la maison** : les données sont stockées sur le PC qui fait tourner le serveur (`data/brickvault.json`). Chaque membre de la famille a son profil et ses propres sets ; bouton « Famille » pour tout voir.
- **Pensé pour le téléphone** : grilles d'images, une pièce = une image. Touchez une pièce pour la marquer manquante (−1 avec le petit bouton). Le texte n'apparaît que si la pièce n'a pas d'image (ou via le bouton ⓘ).
- **Catalogue LEGO complet sans clé API** (exports CSV publics Rebrickable, 25 000+ sets, minifigs incluses).
- **Numéros des magazines / notices** : tapez le n° à 7 chiffres (ex: `6170278`) dans la recherche d'un set. C'est le **numéro d'élément LEGO** (forme + couleur), différent de la **référence de forme** (ex: `28910`) utilisée par les catalogues — les deux marchent.
- **Photo IA d'une pièce** (bouton violet dans un set) : l'IA choisit parmi les pièces du set et propose 3 images → touchez la bonne.
- **Chercher dans un tas** : choisissez les pièces manquantes, prenez le tas en photo (ou filmez en https) → l'IA encadre les pièces trouvées. L'IA reçoit l'image de référence de chaque pièce cherchée.
- **IA économe** : Gemini Flash-Lite, réflexion au minimum, photos réduites (768 px pour une pièce, 1536 px pour un tas), réponse JSON minimale ; mode vidéo auto = 1 analyse max / 9 s, seulement si la vue a changé, arrêt auto après 20 analyses ou dès qu'une pièce est trouvée. Le nombre de tokens consommés est affiché.

## Lancer à la maison (Wi-Fi)

```bash
npm install
npm run lan
```
- `http://<ip-du-pc>:3100` : tout fonctionne (photo comprise) sauf « Filmer ».
- `https://<ip-du-pc>:3101` : avec la caméra en direct. Certificat auto-signé : le téléphone affiche un avertissement la première fois → « Paramètres avancés » → « Continuer ».
- Bouton **QR code** en haut de l'app pour ouvrir l'adresse sur un téléphone.
- IA : mettez votre clé dans `.env.local` (`GEMINI_API_KEY=...`, gratuite sur https://aistudio.google.com/apikey) puis relancez.

> Les données (`data/`) ne sont pas versionnées. Sur Vercel, le stockage fichier n'est pas persistant : l'usage prévu est le serveur local.

## Déploiement GitHub (privé) + Vercel

1. **Variables d'environnement à configurer dans Vercel** (Settings → Environment Variables) :
   - `GEMINI_API_KEY` : votre clé gratuite Google AI Studio (https://aistudio.google.com/apikey) pour l'identification photo & le scan sol vidéo.
   - `REBRICKABLE_API_KEY` (optionnelle) : clé gratuite Rebrickable (https://rebrickable.com/api/) pour des données live. Sans elle, le catalogue complet est chargé via les exports CSV publics.
   - `AUTH_SECRET` : une chaîne aléatoire longue (32+ caractères) pour signer les cookies de session.

2. **Push vers un dépôt GitHub privé** :
   ```bash
   git remote add origin https://github.com/<votre-user>/lego-inventory.git
   git push -u origin main
   ```

3. **Importer sur Vercel** :
   - Allez sur https://vercel.com/new → importez votre dépôt privé `lego-inventory` → ajoutez les 3 variables d'environnement → **Deploy**.
