"use client";

import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { TRADEMARK_DISCLAIMER, useLang } from "@/lib/i18n";

export function LegalModal({ onClose }: { onClose: () => void }) {
  const [lang] = useLang();
  const isEn = lang === "en";

  const sections = isEn
    ? [
        [
          "1. Local-Only Storage & Offline Catalog",
          "StudShelf stores your building brick sets, missing piece lists, profiles, and cached instruction manuals locally on your device. No account creation is required and we do not operate a cloud database that collects or sells your personal data.",
        ],
        [
          "2. Local-Only Camera & Optional AI Piece Lookup",
          "Your camera is used locally on-device for QR family pairing and photographing brick piles. Photos remain on your device unless you explicitly opt into optional AI Piece Lookup in Settings, in which case only the captured photo crop is transmitted to Google Gemini to match candidate pieces and is not stored by us.",
        ],
        [
          "3. Direct P2P WebRTC Family Sync",
          "Optional Family Sync connects your family's devices directly peer-to-peer (WebRTC) with end-to-end encryption using a private family code. Set inventories are exchanged directly between your paired devices without a central user account.",
        ],
        [
          "4. StudShelf Pro & Billing",
          "StudShelf Pro is available as an optional auto-renewable subscription (€2.99/month or €24.99/year) or a one-time Lifetime Unlock (€19.99) handled exclusively by Apple App Store or Google Play. Subscriptions renew automatically unless canceled at least 24 hours before the end of the current period in your Store Account Settings. Use Restore Purchases anytime.",
        ],
        [
          "5. Trademark & Non-Affiliation Notice",
          TRADEMARK_DISCLAIMER.en,
        ],
        [
          "6. Contact & Data Control",
          "Contact: privacy@studshelf.app. You can export your JSON backup anytime in Settings or delete all local app data by uninstalling the app.",
        ],
      ]
    : [
        [
          "1. Stockage 100 % local & catalogue hors ligne",
          "StudShelf enregistre vos sets de briques, pièces manquantes, profils et livrets localement sur votre appareil. Aucun compte n'est requis et nous ne collectons ni ne vendons aucune donnée personnelle.",
        ],
        [
          "2. Caméra locale & reconnaissance IA facultative",
          "L'appareil photo fonctionne localement pour scanner le QR code famille ou photographier vos briques. Aucune photo ne quitte votre téléphone sauf si vous activez explicitement la reconnaissance IA facultative dans Réglages : la photo est alors envoyée ponctuellement à Google Gemini pour identifier les pièces.",
        ],
        [
          "3. Synchronisation famille P2P WebRTC",
          "La synchronisation famille facultative relie directement vos téléphones en pair-à-pair chiffré (WebRTC) grâce à votre code privé, sans compte ni serveur central stockant votre collection.",
        ],
        [
          "4. StudShelf Pro & Facturation",
          "StudShelf Pro est proposé en abonnement à renouvellement automatique (2,99 €/mois ou 24,99 €/an) ou en déblocage unique à vie (19,99 €), facturé exclusivement via Apple App Store ou Google Play. L'abonnement se renouvelle automatiquement sauf résiliation au moins 24 h avant la fin de la période dans les réglages de votre compte Store.",
        ],
        [
          "5. Marques & Non-affiliation",
          TRADEMARK_DISCLAIMER.fr,
        ],
        [
          "6. Contact & Contrôle des données",
          "Contact : privacy@studshelf.app. Vous pouvez exporter une copie JSON de votre collection à tout moment depuis Réglages ou supprimer vos données en désinstallant l'application.",
        ],
      ];

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-zinc-950/95 overflow-y-auto"
      role="dialog"
      aria-label={isEn ? "Privacy Policy & Terms" : "Confidentialité & Conditions"}
    >
      <header className="sticky top-0 z-10 bg-zinc-950 border-b border-zinc-800 pt-[env(safe-area-inset-top)]">
        <div className="max-w-xl mx-auto h-14 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-bold">{isEn ? "Privacy Policy & Terms" : "Confidentialité & Conditions"}</h2>
          </div>
          <button
            onClick={onClose}
            aria-label={isEn ? "Close" : "Fermer"}
            className="w-11 h-11 -mr-2 grid place-items-center rounded-xl cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>
      <div className="max-w-xl mx-auto px-4 py-5 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-5 text-sm text-zinc-300 leading-relaxed">
        <div className="p-3.5 rounded-xl bg-amber-400/10 border border-amber-400/30 text-amber-100 text-xs">
          {TRADEMARK_DISCLAIMER[lang]}
        </div>
        {sections.map(([title, body]) => (
          <section key={title} className="space-y-1.5">
            <h3 className="font-bold text-zinc-100 text-base">{title}</h3>
            <p>{body}</p>
          </section>
        ))}
        <button
          onClick={onClose}
          className="w-full min-h-12 rounded-xl bg-amber-400 text-zinc-950 font-bold cursor-pointer"
        >
          {isEn ? "Got it" : "Fermer"}
        </button>
      </div>
    </div>,
    document.body
  );
}
