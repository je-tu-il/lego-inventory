# Privacy Policy & Terms of Use — StudShelf (BrickVault)

**Last updated:** December 2026  
**Publisher:** je-tu-il  
**Contact:** privacy@studshelf.app

---

## Trademark & Non-Affiliation Disclaimer

- **EN:** Compatible with building brick sets. Not affiliated with or endorsed by the LEGO® Group. All trademarks belong to their respective owners.
- **FR:** Compatible avec les sets de briques de construction. Non affilié au groupe LEGO®. Les marques citées appartiennent à leurs propriétaires respectifs.

---

## English

### 1. Local-First Privacy
StudShelf runs **100% locally on your device**. No user account is required. Your brick sets, missing piece lists, profiles, cached images, and building manuals are stored directly on your device (`IndexedDB` / `localStorage`). We do not operate a user database and we never sell or rent personal data.

### 2. Local-Only Camera & Optional AI Piece Lookup
- **Camera (`NSCameraUsageDescription`) & Photo Library (`NSPhotoLibraryUsageDescription`):** Used locally to scan a family pairing QR code or photograph a pile of bricks.
- **Optional AI Piece Lookup:** Off by default. If you explicitly opt in inside **Settings → AI Piece Lookup** and trigger a pile scan, the captured photo crop is sent over HTTPS to Google Gemini strictly to identify candidate missing pieces and is not retained by StudShelf. All core catalog, manual, and missing-piece features work offline without AI.

### 3. Direct P2P WebRTC Family Sync
If you enable **Family Sync**, your paired household devices exchange set inventories directly peer-to-peer using WebRTC with end-to-end encryption derived from your private family code. No central account or cloud profile is created. Local Network permission (`NSLocalNetworkUsageDescription`) is also used if you choose to import sets from a desktop instance on your home Wi-Fi.

### 4. Catalog & External Downloads
The brick catalog metadata (sourced from Rebrickable) is bundled directly inside the app. Internet access is only used when you choose to refresh the catalog or fetch a set's official building manual/image on demand.

### 5. In-App Purchases (StudShelf Pro)
StudShelf Pro is offered as an optional auto-renewable subscription (€2.99/month or €24.99/year) or a one-time Lifetime Unlock (€19.99), processed securely through Apple App Store or Google Play. Subscriptions automatically renew unless canceled at least 24 hours before the end of the current period in your App Store / Google Play Account Settings. You can restore purchases anytime in **Settings → Restore Purchases**.

### 6. Tracking & Privacy Manifest
StudShelf sets `NSPrivacyTracking = false` and declares `NSPrivacyAccessedAPICategoryUserDefaults` (`CA92.1`) in `PrivacyInfo.xcprivacy`. We do not track you across apps or websites.

---

## Français

### 1. Confidentialité 100 % locale
StudShelf fonctionne **entièrement sur votre appareil**, sans création de compte. Vos sets, pièces manquantes, profils, images et livrets en cache restent sur votre téléphone (`IndexedDB` / `localStorage`). Nous ne collectons ni ne revendons aucune donnée personnelle.

### 2. Caméra locale & reconnaissance IA facultative
- **Caméra & Photothèque :** utilisées localement pour scanner un QR code famille ou photographier vos briques.
- **Recherche IA facultative :** désactivée par défaut. Si vous l'activez dans **Réglages → Recherche IA**, seule la photo prise pour la recherche est transmise en HTTPS à Google Gemini pour repérer les pièces manquantes. Tout le reste fonctionne 100 % hors ligne.

### 3. Synchronisation famille P2P WebRTC
La synchronisation famille relie directement vos téléphones en pair-à-pair chiffré (WebRTC) via votre code privé, sans compte ni base centrale. L'autorisation réseau local (`NSLocalNetworkUsageDescription`) sert aussi pour l'import optionnel depuis votre ordinateur sur le même Wi-Fi.

### 4. Catalogue & téléchargements
Le catalogue de briques (Rebrickable) est embarqué dans l'application. Internet sert uniquement à mettre à jour le catalogue ou télécharger un livret/image à la demande.

### 5. Achats intégrés (StudShelf Pro)
StudShelf Pro est proposé en abonnement à renouvellement automatique (2,99 €/mois ou 24,99 €/an) ou en déblocage unique à vie (19,99 €), facturé via Apple App Store ou Google Play. L'abonnement se renouvelle automatiquement sauf résiliation au moins 24 h avant la fin de la période dans les réglages de votre compte Store. Vous pouvez restaurer vos achats à tout moment.

### 6. Suivi & Manifeste de confidentialité
`NSPrivacyTracking = false` et `PrivacyInfo.xcprivacy` (`CA92.1`) sont inclus. Aucun suivi publicitaire inter-apps.
