# BrickVault — Inventaire LEGO & Scan IA

Application web privée (Next.js + Tailwind + Gemini Vision) pour gérer vos sets LEGO, suivre vos pièces manquantes et les retrouver au sol en filmant votre vrac.

## Fonctionnalités
- **Authentification sécurisée + Anti-bruteforce** : connexion obligatoire (`Azer`), hash `scrypt` salé, comparaison en temps constant, cookies `HttpOnly; SameSite=Strict`, délai progressif et blocage 15 min après 5 échecs.
- **Mes Sets LEGO** : recherche avec propositions en direct sur **tout le catalogue LEGO (25 000+ sets, recherche en français ou par numéro)**, liste complète des pièces avec images (minifigs incluses), et lien direct vers le **manuel officiel LEGO**.
  - **Fonctionne sans aucune clé API** : l'app utilise les exports CSV publics et gratuits de Rebrickable (téléchargés et mis en cache côté serveur dans `/tmp`, rafraîchis tous les 7 jours). La clé `REBRICKABLE_API_KEY` reste optionnelle (données live).
  - Ajout d'une pièce par référence (ex: `3023` + `rouge`, ou numéro d'élément `4211398`) : nom, couleur et image retrouvés automatiquement.
  - Les sets/pièces enregistrés par une ancienne version sans image sont réparés automatiquement au chargement.
- **3 façons de déclarer une pièce manquante** :
  1. En cochant / ajustant directement sur la pièce avec son image.
  2. Par sa référence (`partNum` + couleur).
  3. En la prenant en photo (identification par Gemini Vision).
- **Méga Inventaire** : vue consolidée de toutes les pièces manquantes tous sets confondus, avec export/import JSON.
- **Scan Sol IA (Caméra)** : filmez votre sol de LEGO en direct (ou importez une photo), l'IA encadre les pièces manquantes repérées et permet de les marquer trouvées en 1 clic.

## Tester sur téléphone (réseau Wi-Fi local)

```bash
npm install
npm run lan
```
Le serveur écoute sur le port `3100` de toutes les interfaces. Ouvrez http://localhost:3100 sur le PC puis cliquez sur l'icône **QR code** en haut à droite : scannez-le avec le téléphone (connecté au même Wi-Fi). Pour le développement avec rechargement à chaud : `npm run dev:lan`.

> La caméra en direct (Scan Sol IA) exige HTTPS sur téléphone : en HTTP local, utilisez l'import de photo.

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
