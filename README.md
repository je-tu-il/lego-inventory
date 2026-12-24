# BrickVault — Inventaire LEGO & Scan IA

Application web privée (Next.js + Tailwind + Gemini Vision) pour gérer vos sets LEGO, suivre vos pièces manquantes et les retrouver au sol en filmant votre vrac.

## Fonctionnalités
- **Synchronisé entre tous les appareils de la maison** : les données sont stockées sur le PC qui fait tourner le serveur (`data/brickvault.json`). Chaque membre de la famille a son profil et ses propres sets ; bouton « Famille » pour tout voir.
- **Pensé pour le téléphone** : grilles d'images, une pièce = une image. Touchez une pièce pour la marquer manquante (−1 avec le petit bouton). Le texte n'apparaît que si la pièce n'a pas d'image (ou via le bouton ⓘ).
- **Catalogue LEGO complet sans clé API** (exports CSV publics Rebrickable, 25 000+ sets, minifigs incluses).
- **Numéros des magazines / notices** : tapez le n° à 7 chiffres (ex: `6170278`) dans la recherche d'un set. C'est le **numéro d'élément LEGO** (forme + couleur), différent de la **référence de forme** (ex: `28910`) utilisée par les catalogues — les deux marchent.
- **Livret officiel cliquable, sans IA** : bouton « Ouvrir le livret » dans un set. Le livret s'ouvre en quelques secondes et se feuillette pendant que les pièces sont repérées, à partir de la page lue ; ensuite, touchez une pièce (sur la page ou en dessous) pour la marquer manquante.
- **Photo du livret papier, sans IA** : bouton violet → photo de la page entière → l'app ouvre la même page, prête à toucher.
- **Photo d'une pièce seule, IA en dernier recours** : la couleur élimine d'abord les pièces impossibles du set, puis l'IA compare la photo à une seule planche d'images (environ 1 700 tokens).
- **Chercher dans un tas** : choisissez les pièces manquantes, prenez le tas en photo (ou filmez en https) → l'IA encadre les pièces trouvées. L'IA reçoit l'image de référence de chaque pièce cherchée.
- **IA économe** : Gemini Flash-Lite, réflexion au minimum, photos réduites (640 px pour une pièce, 1536 px pour un tas), réponse JSON minimale ; mode vidéo auto = 1 analyse max / 9 s, seulement si la vue a changé, arrêt auto après 20 analyses ou dès qu'une pièce est trouvée. Le nombre de tokens consommés est affiché.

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

## Application iPhone et Android (sans ordinateur)

L'app du téléphone fait tout elle-même : elle ne cherche plus de PC. Elle contient les mêmes écrans et le même code que la version ordinateur, compilés par `npm run phone:build` ; seul ce qui dépend de la machine change (`src/phone/`).

- **Dans le téléphone** : sets, pièces manquantes, catalogue LEGO complet (18 Mo), lecture des livrets (MuPDF en WebAssembly), reconnaissance d'une page en photo.
- **Internet, une seule fois par élément** : le PDF d'un livret (lego.com) et les images des pièces (Rebrickable). Ensuite tout s'ouvre hors ligne.
- **Famille (facultatif)** : Réglages → « Créer une famille », puis l'autre téléphone photographie le QR code. L'échange est direct entre les téléphones et chiffré (WebRTC). Ils se trouvent par des relais publics Nostr, qui ne voient que des messages chiffrés. Il faut que l'app soit ouverte des deux côtés en même temps ; sur certains réseaux (4G à 4G, Wi-Fi d'entreprise) la liaison directe peut échouer, le même Wi-Fi est le plus sûr.
- **Copie** : « Envoyer » crée un fichier à garder ou à transmettre ; « Ouvrir » le relit et le fusionne, sans rien écraser de plus récent.
- **Reprendre les données du PC** : Réglages → adresse du PC (même Wi-Fi, BrickVault lancé).
- **IA facultative** : chercher dans un tas demande une clé Gemini personnelle, gardée dans le téléphone. Sans clé, la photo d'une pièce propose les pièces du set de la même couleur.

Pour l'essayer dans un navigateur : `npm run phone:catalogue` (une fois) puis `npm run phone:dev`. L'IPA et l'APK sont faits par GitHub (workflow *Mobile Build*). Réunion des données de deux téléphones : `src/lib/family.ts`, testée par `npm test`.

## Comment le livret est analysé (`src/lib/manual-core.mjs`)

1. Le PDF contient du vrai texte. Dans l'inventaire de fin de notice, chaque dessin est suivi de « 2x » et de son numéro d'élément.
2. Dans les étapes, il n'y a que « 2x » : le dessin au-dessus est comparé à ceux de l'inventaire (forme, couleur, taille), sans jamais dépasser la quantité de l'inventaire. Un dessin qui reste ambigu propose un choix.
3. Pour une photo (`src/lib/page-match.mjs`) : des repères visuels de la photo sont comparés à ceux de chaque page, puis la photo est redressée et superposée aux pages candidates ; la page n'est ouverte que si une seule colle vraiment.

Le résultat est gardé dans `data/manuals/<set>/` (environ 7 Mo pour 68 pages, 100 Mo pour 800 pages) ; les PDF sont supprimés après l'analyse. Lecture des PDF : [MuPDF](https://mupdf.com) (licence AGPL).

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

## Licence

[AGPL-3.0](LICENSE), imposée par MuPDF qui est inclus dans l'app : qui reçoit l'app doit pouvoir obtenir ce code source. Catalogue et images : Rebrickable. Livrets : LEGO. BrickVault n'est pas lié au groupe LEGO.
