import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import jsQR from "jsqr";
import { Camera, Copy, Download, Loader2, RefreshCw, Settings, Share2, Upload, X } from "lucide-react";
import QRCode from "qrcode";
import { fileToCanvas } from "@/lib/client";
import { pack, type FamilyPack } from "@/lib/family";
import { readStore, type StoredSet } from "@/lib/store";
import { aiKey, setAiKey } from "./ai-key";
import { catalogue, updateCatalogue } from "./dump-rows";
import { joinFamily, newCode, quitFamily, readCode, receive, showCode, watchFamily, type FamilyStatus } from "./family-sync";
import { download } from "./net";

/** Les réglages de l'app du téléphone : famille, copie, clé d'IA, catalogue */
export default function PhoneMenu() {
  const [open, setOpen] = useState(false);
  const [family, setFamily] = useState<FamilyStatus | null>(null);
  useEffect(() => watchFamily(setFamily), []);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label={family?.phones ? `Réglages, ${family.phones} téléphone relié` : "Réglages et famille"}
        className="relative w-11 h-11 grid place-items-center rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 cursor-pointer"
      >
        <Settings className="w-5 h-5" />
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
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);

  async function doing(label: string, fn: (say: (t: string) => void) => Promise<string | void>) {
    setBusy(label);
    setMessage(null);
    try {
      const text = await fn(setBusy);
      if (text) setMessage({ text });
    } catch (e) {
      setMessage({ text: (e as Error).message || "Ça n'a pas marché. Réessayez.", bad: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] bg-zinc-950 overflow-y-auto" role="dialog" aria-label="Réglages">
      <header className="sticky top-0 z-10 bg-zinc-950 border-b border-zinc-800 pt-[env(safe-area-inset-top)]">
        <div className="max-w-xl mx-auto h-14 px-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Réglages</h2>
          <button onClick={onClose} aria-label="Fermer" className="w-11 h-11 -mr-2 grid place-items-center rounded-xl cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>
      <div className="max-w-xl mx-auto px-4 pt-5 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-9">
        <Family family={family} busy={!!busy} doing={doing} />
        <Copies busy={!!busy} doing={doing} />
        <Ai />
        <Catalogue busy={!!busy} doing={doing} />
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
    </div>
  );
}

type Doing = (label: string, fn: (say: (t: string) => void) => Promise<string | void>) => Promise<void>;

function Family({ family, busy, doing }: { family: FamilyStatus; busy: boolean; doing: Doing }) {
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
    doing("Connexion…", async () => {
      const c = readCode(text);
      if (!c) throw new Error("Ce code n'est pas celui d'une famille BrickVault.");
      await joinFamily(c);
      setCode("");
      return "C'est relié. Gardez l'app ouverte sur les deux téléphones pour le premier échange.";
    });

  async function scan(file: File) {
    await doing("Lecture du QR code…", async () => {
      for (const size of [1000, 1800, 600]) {
        const c = await fileToCanvas(file, size);
        const found = jsQR(c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        if (found) return void join(found.data);
      }
      throw new Error("QR code illisible. Rapprochez-vous et tenez le téléphone bien droit.");
    });
  }

  return (
    <section>
      <h3 className="font-bold text-lg">Famille</h3>
      {family.code ? (
        <>
          <p className="mt-1 text-zinc-300">
            {family.phones
              ? `${family.phones} autre${family.phones > 1 ? "s" : ""} téléphone${family.phones > 1 ? "s" : ""} en ligne, tout est à jour.`
              : "Aucun autre téléphone en ligne. L'échange se fait quand l'app est ouverte des deux côtés."}
          </p>
          {family.last && <p className="mt-1 text-sm text-zinc-400">Dernier échange : {new Date(family.last).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</p>}
          {family.error && <p className="mt-1 text-sm text-red-300">{family.error}</p>}
          <div className="mt-4 flex flex-col items-center gap-3">
            {qr && <img src={qr} alt="QR code de la famille" className="w-56 h-56 rounded-2xl bg-white" />}
            <p className="font-mono text-amber-300 text-center">{showCode(family.code)}</p>
          </div>
          <p className="mt-3 text-sm text-zinc-400">
            Sur l&apos;autre téléphone : Réglages, puis « Photographier le code ». Ne montrez ce code qu&apos;à votre famille, il donne accès à vos sets.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button className={plain} onClick={() => navigator.clipboard.writeText(showCode(family.code)).catch(() => undefined)}>
              <Copy className="w-4 h-4" /> Copier
            </button>
            <button
              className={plain}
              onClick={() => confirm("Quitter la famille ? Les sets déjà reçus restent sur ce téléphone.") && doing("Départ…", async () => { await quitFamily(); })}
            >
              Quitter
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-1 text-zinc-300">
            BrickVault marche seul sur ce téléphone. Reliez-en d&apos;autres pour partager vos sets : l&apos;échange est direct et chiffré, sans compte.
          </p>
          <button className={`${main} mt-4 w-full`} disabled={busy} onClick={() => doing("Création…", async () => { await joinFamily(newCode()); })}>
            Créer une famille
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
            <Camera className="w-4 h-4" /> Photographier le code d&apos;une famille
          </button>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void join(code);
            }}
          >
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ou taper le code" aria-label="Code de la famille" autoCapitalize="characters" autoCorrect="off" className={field} />
            <button className={plain} disabled={busy || !code.trim()}>Rejoindre</button>
          </form>
        </>
      )}
    </section>
  );
}

function Copies({ busy, doing }: { busy: boolean; doing: Doing }) {
  const file = useRef<HTMLInputElement>(null);
  const [pc, setPc] = useState("");

  const send = () =>
    doing("Préparation…", async () => {
      const name = `brickvault-${new Date().toISOString().slice(0, 10)}.json`;
      const text = JSON.stringify(pack(await readStore()));
      if (Capacitor.isNativePlatform()) {
        const { uri } = await Filesystem.writeFile({ path: name, directory: Directory.Cache, encoding: Encoding.UTF8, data: text });
        await Share.share({ title: "BrickVault", files: [uri] }).catch(() => undefined);
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  const read = (f: File) =>
    doing("Lecture…", async () => {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        throw new Error("Ce fichier n'est pas une copie BrickVault.");
      }
      return added(await receive(data));
    });
  const fromPc = () =>
    doing("Connexion au PC…", async (say) => {
      const m = /^(?:https?:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::(\d{2,5}))?/.exec(pc.trim());
      if (!m) throw new Error("Tapez l'adresse affichée par BrickVault sur le PC, par exemple 192.168.1.20");
      const base = `http://${m[1]}:${!m[2] || m[2] === "3101" ? 3100 : m[2]}`;
      const ask = async <T,>(p: string): Promise<T> => {
        const r = await download(base + p, { timeout: 8000 }).catch(() => null);
        if (!r?.ok) throw new Error("Le PC ne répond pas. Lancez-y BrickVault et restez sur le même Wi-Fi.");
        return r.json();
      };
      const all = await ask<Pick<FamilyPack, "profiles"> & { sets: Array<{ id: string }> }>("/api/store");
      const sets: FamilyPack["sets"] = [];
      for (const [i, s] of all.sets.entries()) {
        say(`Set ${i + 1} sur ${all.sets.length}…`);
        sets.push({ ...(await ask<{ set: StoredSet }>(`/api/store/sets/${s.id}`)).set, full: true });
      }
      return added(await receive({ v: 1, profiles: all.profiles, deleted: {}, sets } satisfies FamilyPack));
    });

  return (
    <section>
      <h3 className="font-bold text-lg">Copie et transfert</h3>
      <p className="mt-1 text-zinc-300">Vos sets sont enregistrés dans ce téléphone seulement. Gardez-en une copie de temps en temps.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button className={plain} disabled={busy} onClick={send}>
          {Capacitor.isNativePlatform() ? <Share2 className="w-4 h-4" /> : <Download className="w-4 h-4" />} Envoyer
        </button>
        <button className={plain} disabled={busy} onClick={() => file.current?.click()}>
          <Upload className="w-4 h-4" /> Ouvrir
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
        <input value={pc} onChange={(e) => setPc(e.target.value)} inputMode="decimal" placeholder="Adresse du PC" aria-label="Adresse du PC" className={field} />
        <button className={`${plain} shrink-0`} disabled={busy || !pc.trim()}>Reprendre du PC</button>
      </form>
    </section>
  );
}
const added = (n: number) => (n ? `${n} set${n > 1 ? "s" : ""} ajouté${n > 1 ? "s" : ""}.` : "Rien de nouveau : tout y était déjà.");

function Ai() {
  const [key, setKey] = useState(aiKey());
  const [saved, setSaved] = useState(false);
  return (
    <section>
      <h3 className="font-bold text-lg">IA (facultatif)</h3>
      <p className="mt-1 text-zinc-300">
        Elle sert à chercher des pièces dans un tas et à reconnaître une pièce en photo. Ces photos partent alors chez Google. Sans clé, tout le reste marche. Clé gratuite sur aistudio.google.com/apikey.
      </p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAiKey(key);
          setSaved(true);
        }}
      >
        <input type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setSaved(false); }} placeholder="Votre clé Gemini" aria-label="Clé Gemini" className={field} />
        <button className={plain}>{saved ? "Enregistré" : "Enregistrer"}</button>
      </form>
    </section>
  );
}

function Catalogue({ busy, doing }: { busy: boolean; doing: Doing }) {
  const [date, setDate] = useState("");
  useEffect(() => {
    catalogue().then((c) => c.date && setDate(new Date(c.date).toLocaleDateString("fr-FR", { dateStyle: "long" })), () => undefined);
  }, []);
  return (
    <section>
      <h3 className="font-bold text-lg">Catalogue LEGO</h3>
      <p className="mt-1 text-zinc-300">Il est dans l&apos;app{date && `, à jour au ${date}`}. Mettez-le à jour pour ajouter un set sorti depuis (18 Mo).</p>
      <button
        className={`${plain} mt-4 w-full`}
        disabled={busy}
        onClick={() =>
          doing("Téléchargement…", async (say) => {
            await updateCatalogue(say);
            setTimeout(() => location.reload(), 1200);
            return "Catalogue à jour.";
          })
        }
      >
        <RefreshCw className="w-4 h-4" /> Mettre à jour
      </button>
      <p className="mt-6 text-sm text-zinc-500">Catalogue et images : Rebrickable. Livrets : LEGO, lus avec MuPDF. Logiciel libre (AGPL), code sur github.com/je-tu-il/lego-inventory. BrickVault n&apos;est pas lié au groupe LEGO.</p>
    </section>
  );
}
