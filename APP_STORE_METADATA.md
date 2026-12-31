# StudShelf — App Store & Google Play Launch Metadata & Compliance Checklist

> **Brand Name Recommendation:** Publish on the Apple App Store and Google Play as **StudShelf** (instead of *BrickVault*) to avoid trademark / brand conflict with the existing *BrickVault* media & custom instructions brand. Recommended production bundle ID for App Store Connect: `com.jetuil.studshelf` (or `fr.jules.studshelf`).

- **Recommended App Name:** `StudShelf — Brick Set Tracker`
- **Current Dev Bundle ID:** `fr.jules.brickvault` (migrate to `fr.jules.studshelf` prior to first App Store Connect creation)
- **Version:** `1.1.0` (Build `2`)
- **Primary Category:** Lifestyle / Utilities / Reference
- **Age Rating:** 4+ (Everyone)

---

## App Store Compliance Checklist (Status)

| Requirement | Status | Details |
|---|---|---|
| **Trademark & Non-Affiliation Disclaimer** | Done | Prominently shown on onboarding (`ProfilePicker`), main Sets footer, Settings/About, and Privacy Policy modal in FR & EN. Never uses "LEGO" in app title or icon! |
| **Network Security (ATS / HTTPS)** | Done | `mobile/capacitor.config.json` uses `androidScheme: "https"` (no `cleartext: true`). iOS `Info.plist` uses `NSAllowsLocalNetworking = true` (replaced `NSAllowsArbitraryLoads = true`). |
| **Apple Privacy Manifest (`PrivacyInfo.xcprivacy`)** | Done | Included at repo root (`NSPrivacyTracking = false`, `CA92.1`) and embedded into `Payload/App.app/PrivacyInfo.xcprivacy` during CI iOS build. |
| **Export Compliance** | Done | `ITSAppUsesNonExemptEncryption = false` set in `Info.plist`. |
| **Opt-In AI Quota UX (No Mandatory External API Key)** | Done | AI Piece Lookup is cleanly opt-in with monthly scan quota (Free: 5/mo, Pro: 100/mo); custom BYOK key is tucked under an optional "Advanced" toggle so App Review is never blocked. |
| **Monetization & Restore Purchases (Guideline 3.1.1 / 3.1.2)** | Done | StudShelf Pro (`€2.99/mo`, `€24.99/yr`, or `€19.99` Lifetime Unlock) + Restore Purchases button + explicit Apple 3.1.2 auto-renewal disclosure. |
| **Bilingual FR / EN Support** | Done | Instant in-app 🇫🇷 / 🇬🇧 switcher across onboarding, main tabs, Settings, Pro paywall, and Privacy modal. |
| **AGPL-3.0 (`mupdf`) License Migration** | Action Required Before App Store Connect Upload | See detailed migration checklist below! |

---

## CRITICAL Pre-Submission Checklist: `mupdf` (AGPL-3.0) → `pdfjs-dist` (Apache-2.0)

Apple's App Store Standard EULA and DRM distribution terms are legally incompatible with **GPL / AGPL-3.0** libraries (`mupdf` is currently listed in `package.json` and compiled to WASM inside `src/phone/manual-worker.ts`). **Before submitting the signed IPA to App Store Connect**, complete this zero-regression migration:

1. **Install Apache-2.0 PDF engine:**
   ```bash
   npm uninstall mupdf
   npm install pdfjs-dist
   ```
2. **Update `src/phone/manual-worker.ts` & `src/lib/manual.ts`:**
   - Replace `mupdf.Document.openDocument(bytes, "application/pdf")` with `pdfjsLib.getDocument({ data: bytes, useWorkerFetch: false }).promise`.
   - Render instruction pages to `OffscreenCanvas` (or canvas) via `page.render({ canvasContext, viewport })` and encode to JPEG/PNG Blob.
   - Replace MuPDF text/element box extraction with `page.getTextContent()` (mapping `item.str` and `item.transform` to the same normalized coordinate boxes expected by `src/lib/manual-core.mjs`).
3. **Update `vite.phone.config.ts`:**
   - Remove `optimizeDeps: { exclude: ["mupdf"] }`.
   - Ensure `pdfjs-dist/build/pdf.worker.min.mjs` is bundled cleanly by Vite.
4. **Update `.github/workflows/mobile.yml`:**
   - Replace `ls www/assets/*.wasm` build check with a check verifying the `pdf.worker` bundle exists in `www/assets/`.
5. **Update `package.json` license & About copy:**
   - Change `"license": "AGPL-3.0-or-later"` to `"MIT"` or `"UNLICENSED"` (proprietary App Store distribution) and remove the "MuPDF / AGPL" reference in `PhoneMenu.tsx` / `PRIVACY_POLICY.md`.
6. **Verify:** Run `npx tsc --noEmit && npm test && npm run phone:build` and test opening a multi-page instruction PDF on iOS Safari / Capacitor WebView.

---

## English Listing (EN-US / EN-GB)

### Title (30 chars max)
`StudShelf: Brick Set Tracker`

### Subtitle (30 chars max)
`Offline parts, manuals & piles`

### Promotional Text (170 chars max)
Organize your entire building brick collection offline. Track missing pieces across every set, browse instruction booklets, and sync with family devices privately via P2P.

### Description
**Every brick set, every missing piece, every instruction manual — organized offline on your phone.**

Tired of rebuilding a childhood brick set only to discover 14 missing pieces halfway through? **StudShelf** turns your phone into a lightning-fast offline inventory for all your building brick sets.

**Built for Brick Builders & Families**
- **Complete Offline Catalog:** Search thousands of sets by box number or name — no account or internet required.
- **Instant Missing-Piece Tracker:** Tap any missing brick inside a set, then view a consolidated shopping/hunting list across your entire collection or household.
- **Built-In Instruction Manuals:** Cache and browse PDF instruction booklets right inside each set and jump directly to steps.
- **Encrypted P2P Family Sync:** Pair household phones by scanning a QR code for direct encrypted WebRTC sync — zero accounts, zero cloud subscriptions.
- **Optional AI Pile Finder:** Opt in to photograph a pile of loose bricks and highlight candidate missing pieces right on your screen.
- **JSON Backup & Restore:** Own your collection data forever with one-tap export and import.

**StudShelf Pro (Optional)**
- 100 monthly AI pile scans (Free includes 5/month)
- Unlimited family synced devices & priority manual caching
- CSV & marketplace wanted-list exports
- Flexible options: €2.99/month, €24.99/year, or €19.99 Lifetime Unlock.

*Compatible with building brick sets. Not affiliated with or endorsed by the LEGO® Group. All trademarks belong to their respective owners.*

### Keywords (100 chars max)
`brick tracker,building bricks,missing parts,set inventory,instructions,manuals,collector,blocks`

---

## French Listing (FR-FR)

### Titre (30 car. max)
`StudShelf : Inventaire Briques`

### Sous-titre (30 car. max)
`Sets, pièces manquantes & PDF`

### Texte promotionnel (170 car. max)
Rangez toute votre collection de briques hors ligne. Suivez les pièces manquantes de chaque set, consultez les livrets et synchronisez en famille en P2P chiffré.

### Description
**Tous vos sets de briques, vos pièces manquantes et vos livrets — organisés 100 % hors ligne.**

Vous remontez un vieux set et il manque des pièces en plein milieu ? **StudShelf** transforme votre téléphone en inventaire complet et ultra-rapide pour toute la famille.

**Conçu pour les passionnés et les familles**
- **Catalogue hors ligne complet :** ajoutez un set par son numéro de boîte ou son nom, sans compte ni connexion.
- **Suivi des pièces manquantes :** notez chaque pièce absente dans un set et retrouvez la liste regroupée de tout ce qu'il vous faut.
- **Livrets d'instructions intégrés :** gardez les notices PDF dans chaque set pour reconstruire sans chercher.
- **Synchronisation famille P2P chiffrée :** reliez les téléphones du foyer par QR code en direct (WebRTC), sans serveur ni compte.
- **Recherche IA dans le vrac (facultative) :** photographiez un tas de briques pour repérer les pièces recherchées.
- **Sauvegarde JSON locale :** exportez et réimportez votre collection librement.

**StudShelf Pro (facultatif)**
- 100 scans IA par mois (5/mois inclus gratuitement)
- Appareils famille illimités & cache prioritaire des livrets
- Exports CSV et listes de pièces
- Au choix : 2,99 €/mois, 24,99 €/an, ou 19,99 € en achat unique à vie.

*Compatible avec les sets de briques de construction. Non affilié au groupe LEGO®. Les marques citées appartiennent à leurs propriétaires respectifs.*

### Mots-clés (100 car. max)
`briques,inventaire,sets,pieces manquantes,notices,livrets,collection,tri,famille,construction`

---

## Monetization Strategy

- **Free Tier:** Full offline catalog, set tracking, missing pieces list, local manuals, JSON backup, 5 monthly AI pile scans.
- **StudShelf Pro:**
  - Monthly: **€2.99/mo** (`fr.jules.studshelf.pro.monthly`)
  - Annual: **€24.99/yr** (`fr.jules.studshelf.pro.yearly`)
  - Lifetime Unlock: **€19.99** one-time (`fr.jules.studshelf.pro.lifetime`) — high-converting option for AFOL / family collectors who prefer one-time purchases over recurring subscriptions!
