import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import jsQR from "jsqr";
import { Camera, Check, Copy, Crown, Download, Globe, Loader2, RefreshCw, Settings, Share2, ShieldCheck, Sparkles, Upload, X } from "lucide-react";
import QRCode from "qrcode";
import { LegalModal } from "@/components/LegalModal";
import { fileToCanvas } from "@/lib/client";
import { pack, type FamilyPack } from "@/lib/family";
import { TRADEMARK_DISCLAIMER, useLang } from "@/lib/i18n";
import {
  FREE_AI_SCANS_PER_MONTH,
  PRO_AI_SCANS_PER_MONTH,
  getAiQuota,
  purchasePlan,
  restorePurchases,
  setAiOptIn,
  useMonetization,
  type PlanKey,
} from "@/lib/monetization";
import { readStore, type StoredSet } from "@/lib/store";
import { aiKey, setAiKey } from "./ai-key";
import { catalogue, updateCatalogue } from "./dump-rows";
import { joinFamily, newCode, quitFamily, readCode, receive, showCode, watchFamily, type FamilyStatus } from "./family-sync";
import { download } from "./net";

/** Mobile settings: StudShelf Pro, FR/EN language, Family P2P sync, Backups, Opt-in AI quota, Catalog & Legal */
export default function PhoneMenu() {
  const [open, setOpen] = useState(false);
  const [family, setFamily] = useState<FamilyStatus | null>(null);
  const [lang] = useLang();
  const mon = useMonetization();
  useEffect(() => watchFamily(setFamily), []);
  const isEn = lang === "en";

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={
          family?.phones
            ? isEn
              ? `Settings, ${family.phones} linked phone`
              : `Réglages, ${family.phones} téléphone relié`
            : isEn
              ? "Settings, Pro & Family"
              : "Réglages, Pro et famille"
        }
        className="relative h-9 px-2.5 flex items-center gap-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 cursor-pointer"
      >
        {mon.pro ? (
          <span className="text-[11px] font-bold text-emerald-400">PRO</span>
        ) : (
          <Crown className="w-4 h-4 text-amber-400" />
        )}
        <Settings className="w-4 h-4 text-zinc-300" />
        {!!family?.phones && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-zinc-950" />}
      </button>
      {open && family && createPortal(<Panel family={family} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

const main = "min-h-12 px-4 rounded-xl bg-amber-400 text-zinc-950 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50";
const plain = "min-h-12 px-4 rounded-xl bg-zinc-800 text-zinc-100 font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50";
const field = "min-h-12 w-full min-w-0 px-3 rounded-xl bg-zinc-950 border border-zinc-700 text-base focus:outline-none focus:border-amber-400";

function Panel({ family, onClose }: { family: FamilyStatus; onClose: () => void }) {
  const [lang, setLang] = useLang();
  const isEn = lang === "en";
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [showLegal, setShowLegal] = useState(false);

  async function doing(label: string, fn: (say: (t: string) => void) => Promise<string | void>) {
    setBusy(label);
    setMessage(null);
    try {
      const text = await fn(setBusy);
      if (text) setMessage({ text });
    } catch (e) {
      setMessage({ text: (e as Error).message || (isEn ? "Something went wrong. Please retry." : "Ça n'a pas marché. Réessayez."), bad: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-zinc-950 overflow-y-auto" role="dialog" aria-label={isEn ? "Settings" : "Réglages"}>
      <header className="sticky top-0 z-10 bg-zinc-950 border-b border-zinc-800 pt-[env(safe-area-inset-top)]">
        <div className="max-w-xl mx-auto h-14 px-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{isEn ? "Settings" : "Réglages"}</h2>
          <button onClick={onClose} aria-label={isEn ? "Close" : "Fermer"} className="w-11 h-11 -mr-2 grid place-items-center rounded-xl cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>
      <div className="max-w-xl mx-auto px-4 pt-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] space-y-8">
        <ProSection busy={!!busy} doing={doing} onOpenLegal={() => setShowLegal(true)} />
        <section>
          <h3 className="font-bold text-lg flex items-center gap-2">
            <Globe className="w-4 h-4 text-amber-400" /> {isEn ? "Language" : "Langue"}
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              onClick={() => setLang("fr")}
              className={lang === "fr" ? main : plain}
            >
              🇫🇷 Français
            </button>
            <button
              onClick={() => setLang("en")}
              className={lang === "en" ? main : plain}
            >
              🇬🇧 English
            </button>
          </div>
        </section>
        <Family family={family} busy={!!busy} doing={doing} />
        <Copies busy={!!busy} doing={doing} />
        <AiSection />
        <Catalogue busy={!!busy} doing={doing} onOpenLegal={() => setShowLegal(true)} />
      </div>
      {(busy || message) && (
        <p
          role="status"
          onClick={() => setMessage(null)}
          className={`fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-w-xl mx-auto px-4 py-3 rounded-xl border shadow-lg flex items-center gap-2 ${message?.bad ? "bg-red-950 border-red-800 text-red-100" : "bg-zinc-800 border-zinc-700"}`}
        >
          {busy && <Loader2 className="w-4 h-4 shrink-0 animate-spin" />}
          {busy ?? message?.text}
        </p>
      )}
      {showLegal && <LegalModal onClose={() => setShowLegal(false)} />}
    </div>
  );
}

type Doing = (label: string, fn: (say: (t: string) => void) => Promise<string | void>) => Promise<void>;

function ProSection({ busy, doing, onOpenLegal }: { busy: boolean; doing: Doing; onOpenLegal: () => void }) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const mon = useMonetization();
  const [selected, setSelected] = useState<PlanKey>("lifetime");

  const plans: Array<{ key: PlanKey; label: string; price: string; sub: string; badge?: string }> = [
    {
      key: "monthly",
      label: isEn ? "Monthly" : "Mensuel",
      price: isEn ? "€2.99/mo" : "2,99 €/mois",
      sub: isEn ? "Flexible subscription" : "Abonnement flexible",
    },
    {
      key: "yearly",
      label: isEn ? "Annual" : "Annuel",
      price: isEn ? "€24.99/yr" : "24,99 €/an",
      sub: isEn ? "€2.08/mo · Save 30%" : "2,08 €/mois · −30 %",
    },
    {
      key: "lifetime",
      label: isEn ? "Lifetime" : "À vie",
      price: isEn ? "€19.99" : "19,99 €",
      sub: isEn ? "One-time unlock" : "Achat unique",
      badge: isEn ? "BEST DEAL" : "MEILLEURE OFFRE",
    },
  ];

  return (
    <section className="p-4 rounded-2xl bg-zinc-900 border border-amber-400/30 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-lg flex items-center gap-2 text-amber-300">
          <Crown className="w-5 h-5" /> StudShelf Pro
        </h3>
        {mon.pro && (
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> {isEn ? "Active" : "Actif"}
          </span>
        )}
      </div>
      <p className="text-sm text-zinc-300">
        {isEn
          ? `Unlock ${PRO_AI_SCANS_PER_MONTH} monthly AI brick scans, priority manual caching, unlimited family devices & CSV/BrickLink exports.`
          : `Débloquez ${PRO_AI_SCANS_PER_MONTH} scans IA par mois, le cache prioritaire des livrets, la famille illimitée et les exports CSV/BrickLink.`}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {plans.map((p) => (
          <button
            key={p.key}
            onClick={() => setSelected(p.key)}
            className={`relative p-2.5 rounded-xl border text-left transition cursor-pointer ${
              selected === p.key ? "border-amber-400 bg-amber-400/10" : "border-zinc-700 bg-zinc-950"
            }`}
          >
            {p.badge && (
              <span className="absolute -top-2 right-1.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-zinc-950 text-[9px] font-extrabold">
                {p.badge}
              </span>
            )}
            <div className="text-xs font-semibold text-zinc-300">{p.label}</div>
            <div className="text-sm font-extrabold text-zinc-100 mt-0.5">{p.price}</div>
            <div className="text-[10px] text-zinc-400 mt-0.5 leading-tight">{p.sub}</div>
          </button>
        ))}
      </div>
      {!mon.pro && (
        <button
          className={`${main} w-full`}
          disabled={busy}
          onClick={() =>
            doing(isEn ? "Processing purchase…" : "Activation…", async () => {
              const r = await purchasePlan(selected);
              if (!r.ok) throw new Error(r.reason || (isEn ? "Purchase cancelled." : "Achat annulé."));
              return isEn ? "StudShelf Pro unlocked! Thank you." : "StudShelf Pro activé ! Merci pour votre soutien.";
            })
          }
        >
          <Sparkles className="w-4 h-4" />
          {selected === "lifetime"
            ? isEn
              ? "Unlock Lifetime (€19.99)"
              : "Débloquer à vie (19,99 €)"
            : isEn
              ? "Continue with StudShelf Pro"
              : "Activer StudShelf Pro"}
        </button>
      )}
      <button
        className={`${plain} w-full text-sm`}
        disabled={busy}
        onClick={() =>
          doing(isEn ? "Restoring purchases…" : "Restauration…", async () => {
            const r = await restorePurchases();
            return r.restored
              ? isEn
                ? "StudShelf Pro restored!"
                : "StudShelf Pro restauré !"
              : isEn
                ? "No active purchase found on this account."
                : "Aucun achat actif trouvé sur ce compte.";
          })
        }
      >
        {isEn ? "Restore Purchases" : "Restaurer les achats"}
      </button>
      <p className="text-[11px] text-zinc-400 leading-relaxed">
        {isEn
          ? "Monthly (€2.99/mo) and Annual (€24.99/yr) subscriptions automatically renew via Apple App Store / Google Play unless canceled at least 24 hours before the end of the current period. Lifetime (€19.99) is a single one-time purchase. Manage anytime in Store Account Settings."
          : "Les abonnements Mensuel (2,99 €/mois) et Annuel (24,99 €/an) se renouvellent automatiquement via Apple App Store / Google Play sauf résiliation au moins 24 h avant la fin de la période. L'offre À vie (19,99 €) est un paiement unique. Gestion dans les réglages de votre compte Store."}
      </p>
      <button onClick={onOpenLegal} className="text-xs text-amber-400 underline cursor-pointer">
        {isEn ? "Privacy Policy & Terms of Use" : "Politique de confidentialité & Conditions"}
      </button>
    </section>
  );
}

function Family({ family, busy, doing }: { family: FamilyStatus; busy: boolean; doing: Doing }) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const photo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!family.code) return setQr("");
    QRCode.toString(`brickvault:${family.code}`, { type: "svg", margin: 3, errorCorrectionLevel: "M" }).then((s) =>
      setQr(`data:image/svg+xml;utf8,${encodeURIComponent(s)}`)
    );
  }, [family.code]);

  const join = (text: string) =>
    doing(isEn ? "Connecting…" : "Connexion…", async () => {
      const c = readCode(text);
      if (!c) throw new Error(isEn ? "This is not a valid StudShelf family code." : "Ce code n'est pas celui d'une famille StudShelf.");
      await joinFamily(c);
      setCode("");
      return isEn
        ? "Linked! Keep the app open on both phones for the first sync."
        : "C'est relié. Gardez l'app ouverte sur les deux téléphones pour le premier échange.";
    });

  async function scan(file: File) {
    await doing(isEn ? "Reading QR code…" : "Lecture du QR code…", async () => {
      for (const size of [1000, 1800, 600]) {
        const c = await fileToCanvas(file, size);
        const found = jsQR(c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (found) return void join(found.data);
      }
      throw new Error(isEn ? "Unreadable QR code. Move closer and hold steady." : "QR code illisible. Rapprochez-vous et tenez le téléphone bien droit.");
    });
  }

  return (
    <section>
      <h3 className="font-bold text-lg">{isEn ? "Family P2P Sync" : "Famille (P2P)"}</h3>
      {family.code ? (
        <>
          <p className="mt-1 text-zinc-300">
            {family.phones
              ? isEn
                ? `${family.phones} other phone${family.phones > 1 ? "s" : ""} online — everything is synced.`
                : `${family.phones} autre${family.phones > 1 ? "s" : ""} téléphone${family.phones > 1 ? "s" : ""} en ligne, tout est à jour.`
              : isEn
                ? "No other phone online right now. Sync happens automatically when both phones are open."
                : "Aucun autre téléphone en ligne. L'échange se fait quand l'app est ouverte des deux côtés."}
          </p>
          {family.last && (
            <p className="mt-1 text-sm text-zinc-400">
              {isEn ? "Last sync: " : "Dernier échange : "}
              {new Date(family.last).toLocaleString(isEn ? "en-GB" : "fr-FR", { dateStyle: "medium", timeStyle: "short" })}
            </p>
          )}
          {family.error && <p className="mt-1 text-sm text-red-300">{family.error}</p>}
          <div className="mt-4 flex flex-col items-center gap-3">
            {qr && <img src={qr} alt={isEn ? "Family QR code" : "QR code de la famille"} className="w-56 h-56 rounded-2xl bg-white" />}
            <p className="font-mono text-amber-300 text-center">{showCode(family.code)}</p>
          </div>
          <p className="mt-3 text-sm text-zinc-400">
            {isEn
              ? "On the other phone: open Settings → Scan family QR code. Only share this code with your household."
              : "Sur l'autre téléphone : Réglages, puis « Photographier le code ». Ne montrez ce code qu'à votre famille, il donne accès à vos sets."}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button className={plain} onClick={() => navigator.clipboard.writeText(showCode(family.code)).catch(() => undefined)}>
              <Copy className="w-4 h-4" /> {isEn ? "Copy" : "Copier"}
            </button>
            <button
              className={plain}
              onClick={() =>
                confirm(
                  isEn
                    ? "Leave this family? Sets already synced remain on this phone."
                    : "Quitter la famille ? Les sets déjà reçus restent sur ce téléphone."
                ) && doing(isEn ? "Leaving…" : "Départ…", async () => { await quitFamily(); })
              }
            >
              {isEn ? "Leave" : "Quitter"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-zinc-300">
            {isEn
              ? "StudShelf works standalone on this phone. Link other family phones with direct encrypted WebRTC sync — no account needed."
              : "StudShelf marche seul sur ce téléphone. Reliez-en d'autres pour partager vos sets : l'échange WebRTC est direct et chiffré, sans compte."}
          </p>
          <button className={`${main} mt-4 w-full`} disabled={busy} onClick={() => doing(isEn ? "Creating…" : "Création…", async () => { await joinFamily(newCode()); })}>
            {isEn ? "Create a family group" : "Créer une famille"}
          </button>
          <input
            ref={photo}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void scan(f);
            }}
          />
          <button className={`${plain} mt-2 w-full`} disabled={busy} onClick={() => photo.current?.click()}>
            <Camera className="w-4 h-4" /> {isEn ? "Scan a family QR code" : "Photographier le code d'une famille"}
          </button>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void join(code);
            }}
          >
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={isEn ? "or enter code" : "ou taper le code"}
              aria-label={isEn ? "Family code" : "Code de la famille"}
              autoCapitalize="characters"
              autoCorrect="off"
              className={field}
            />
            <button className={plain} disabled={busy || !code.trim()}>
              {isEn ? "Join" : "Rejoindre"}
            </button>
          </form>
        </>
      )}
    </section>
  );
}

function Copies({ busy, doing }: { busy: boolean; doing: Doing }) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const file = useRef<HTMLInputElement>(null);
  const [pc, setPc] = useState("");

  const added = (n: number) =>
    n
      ? isEn
        ? `${n} set${n > 1 ? "s" : ""} added.`
        : `${n} set${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""}.`
      : isEn
        ? "Nothing new: everything was already up to date."
        : "Rien de nouveau : tout y était déjà.";

  const send = () =>
    doing(isEn ? "Preparing backup…" : "Préparation…", async () => {
      const name = `studshelf-${new Date().toISOString().slice(0, 10)}.json`;
      const text = JSON.stringify(pack(await readStore()));
      if (Capacitor.isNativePlatform()) {
        const { uri } = await Filesystem.writeFile({ path: name, directory: Directory.Cache, encoding: Encoding.UTF8, data: text });
        await Share.share({ title: "StudShelf", files: [uri] }).catch(() => undefined);
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  const read = (f: File) =>
    doing(isEn ? "Importing…" : "Lecture…", async () => {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        throw new Error(isEn ? "This file is not a valid StudShelf backup." : "Ce fichier n'est pas une copie StudShelf.");
      }
      return added(await receive(data));
    });
  const fromPc = () =>
    doing(isEn ? "Connecting to PC…" : "Connexion au PC…", async (say) => {
      const m = /^(?:https?:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::(\d{2,5}))?/.exec(pc.trim());
      if (!m) throw new Error(isEn ? "Enter the local IP shown on your PC, e.g. 192.168.1.20" : "Tapez l'adresse affichée sur le PC, par exemple 192.168.1.20");
      const base = `http://${m[1]}:${!m[2] || m[2] === "3101" ? 3100 : m[2]}`;
      const ask = async <T,>(p: string): Promise<T> => {
        const r = await download(base + p, { timeout: 8000 }).catch(() => null);
        if (!r?.ok) throw new Error(isEn ? "PC did not respond. Make sure both are on the same Wi-Fi." : "Le PC ne répond pas. Restez sur le même Wi-Fi.");
        return r.json();
      };
      const all = await ask<Pick<FamilyPack, "profiles"> & { sets: Array<{ id: string }> }>("/api/store");
      const sets: FamilyPack["sets"] = [];
      for (const [i, s] of all.sets.entries()) {
        say(isEn ? `Set ${i + 1} of ${all.sets.length}…` : `Set ${i + 1} sur ${all.sets.length}…`);
        sets.push({ ...(await ask<{ set: StoredSet }>(`/api/store/sets/${s.id}`)).set, full: true });
      }
      return added(await receive({ v: 1, profiles: all.profiles, deleted: {}, sets } satisfies FamilyPack));
    });

  return (
    <section>
      <h3 className="font-bold text-lg">{isEn ? "Backup & Transfer" : "Copie et transfert"}</h3>
      <p className="mt-1 text-zinc-300">
        {isEn
          ? "Your sets are saved locally on this device only. Export a backup copy occasionally."
          : "Vos sets sont enregistrés dans ce téléphone seulement. Gardez-en une copie de temps en temps."}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className={plain} disabled={busy} onClick={send}>
          {Capacitor.isNativePlatform() ? <Share2 className="w-4 h-4" /> : <Download className="w-4 h-4" />} {isEn ? "Export" : "Envoyer"}
        </button>
        <button className={plain} disabled={busy} onClick={() => file.current?.click()}>
          <Upload className="w-4 h-4" /> {isEn ? "Import" : "Ouvrir"}
        </button>
      </div>
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void read(f);
        }}
      />
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void fromPc();
        }}
      >
        <input
          value={pc}
          onChange={(e) => setPc(e.target.value)}
          inputMode="decimal"
          placeholder={isEn ? "Local PC IP address" : "Adresse du PC"}
          aria-label={isEn ? "Local PC IP address" : "Adresse du PC"}
          className={field}
        />
        <button className={`${plain} shrink-0`} disabled={busy || !pc.trim()}>
          {isEn ? "Import PC" : "Reprendre du PC"}
        </button>
      </form>
    </section>
  );
}

function AiSection() {
  const [lang] = useLang();
  const isEn = lang === "en";
  const mon = useMonetization();
  const quota = getAiQuota(mon);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [key, setKey] = useState(aiKey());
  const [saved, setSaved] = useState(false);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-lg">{isEn ? "AI Piece Lookup (Optional)" : "Recherche IA (facultatif)"}</h3>
          <p className="text-xs text-zinc-400 mt-0.5">
            {isEn
              ? "100% optional. All catalog, inventory & manual features work offline."
              : "100 % facultatif. Catalogue, inventaire et livrets marchent hors ligne."}
          </p>
        </div>
        <button
          role="switch"
          aria-checked={mon.aiOptIn}
          onClick={() => setAiOptIn(!mon.aiOptIn)}
          className={`shrink-0 w-12 h-7 rounded-full transition p-0.5 cursor-pointer ${mon.aiOptIn ? "bg-amber-400" : "bg-zinc-700"}`}
        >
          <span
            className={`block w-6 h-6 rounded-full bg-zinc-950 transition-transform ${mon.aiOptIn ? "translate-x-5" : "translate-x-0"}`}
          />
        </button>
      </div>

      <p className="text-sm text-zinc-300">
        {isEn
          ? "When opted in, snapshots you take in the Find tab are sent to Google Gemini solely to spot missing pieces in a brick pile."
          : "Lorsque activée, la photo prise dans l'onglet Chercher est envoyée ponctuellement à Google Gemini pour repérer vos pièces manquantes dans le vrac."}
      </p>

      <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 space-y-1.5">
        <div className="flex justify-between text-xs font-semibold">
          <span>{isEn ? "Monthly AI Scan Quota" : "Quota mensuel de scans IA"}</span>
          <span className="text-amber-300">
            {quota.remaining} / {quota.limit} {isEn ? "left" : "restants"}
          </span>
        </div>
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-amber-400 rounded-full"
            style={{ width: `${Math.min(100, Math.round((quota.remaining / quota.limit) * 100))}%` }}
          />
        </div>
        <p className="text-[11px] text-zinc-400">
          {mon.pro
            ? isEn
              ? `StudShelf Pro: ${PRO_AI_SCANS_PER_MONTH} scans / month.`
              : `StudShelf Pro : ${PRO_AI_SCANS_PER_MONTH} scans / mois.`
            : isEn
              ? `Free tier includes ${FREE_AI_SCANS_PER_MONTH} scans / month. Upgrade to Pro for ${PRO_AI_SCANS_PER_MONTH}/mo.`
              : `Gratuit : ${FREE_AI_SCANS_PER_MONTH} scans / mois inclus. Pro : ${PRO_AI_SCANS_PER_MONTH}/mois.`}
        </p>
      </div>

      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="text-xs text-zinc-400 underline cursor-pointer"
      >
        {showAdvanced
          ? isEn
            ? "Hide advanced custom key"
            : "Masquer l'option clé avancée"
          : isEn
            ? "Advanced: Use your own Gemini key (BYOK)"
            : "Avancé : utiliser votre propre clé Gemini"}
      </button>

      {showAdvanced && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setAiKey(key);
            if (key.trim()) setAiOptIn(true);
            setSaved(true);
          }}
        >
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setSaved(false);
            }}
            placeholder={isEn ? "Optional custom key" : "Clé Gemini facultative"}
            aria-label={isEn ? "Optional custom Gemini key" : "Clé Gemini facultative"}
            className={field}
          />
          <button className={plain}>{saved ? (isEn ? "Saved" : "Enregistré") : isEn ? "Save" : "Enregistrer"}</button>
        </form>
      )}
    </section>
  );
}

function Catalogue({ busy, doing, onOpenLegal }: { busy: boolean; doing: Doing; onOpenLegal: () => void }) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const [date, setDate] = useState("");
  useEffect(() => {
    catalogue().then(
      (c) => c.date && setDate(new Date(c.date).toLocaleDateString(isEn ? "en-GB" : "fr-FR", { dateStyle: "long" })),
      () => undefined
    );
  }, [isEn]);

  return (
    <section className="space-y-4">
      <div>
        <h3 className="font-bold text-lg">{isEn ? "Offline Brick Catalog" : "Catalogue de briques hors ligne"}</h3>
        <p className="mt-1 text-zinc-300">
          {isEn
            ? `Bundled directly in the app${date ? `, updated ${date}` : ""}. Refresh to add recently released sets (~18 MB).`
            : `Il est dans l'app${date ? `, à jour au ${date}` : ""}. Mettez-le à jour pour ajouter un set sorti depuis (18 Mo).`}
        </p>
        <button
          className={`${plain} mt-4 w-full`}
          disabled={busy}
          onClick={() =>
            doing(isEn ? "Downloading…" : "Téléchargement…", async (say) => {
              await updateCatalogue(say);
              setTimeout(() => location.reload(), 1200);
              return isEn ? "Catalog updated." : "Catalogue à jour.";
            })
          }
        >
          <RefreshCw className="w-4 h-4" /> {isEn ? "Update Catalog" : "Mettre à jour"}
        </button>
      </div>

      <div className="p-3.5 rounded-xl bg-zinc-900 border border-zinc-800 space-y-2.5">
        <p className="text-xs font-semibold text-amber-200 leading-relaxed">{TRADEMARK_DISCLAIMER[lang]}</p>
        <p className="text-xs text-zinc-400">
          {isEn
            ? "Catalog & part metadata: Rebrickable. Open-source project: github.com/je-tu-il/lego-inventory."
            : "Catalogue et métadonnées de pièces : Rebrickable. Projet open-source : github.com/je-tu-il/lego-inventory."}
        </p>
        <button
          onClick={onOpenLegal}
          className="inline-flex items-center gap-1.5 text-xs text-amber-400 underline cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          {isEn ? "Privacy Policy & Terms of Use" : "Politique de confidentialité & Conditions"}
        </button>
      </div>
    </section>
  );
}
