"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Blocks, Check, Loader2, Package, Plus, ScanSearch, Search, ShieldCheck, Users, X } from "lucide-react";
import type { LegoSet, SetSearchResult } from "@/types/lego";
import LegoImage, { setImageSources } from "@/components/LegoImage";
import { LegalModal } from "@/components/LegalModal";
import QrShareButton from "@/components/QrShareButton";
import SetView from "@/components/SetView";
import MissingTab, { type MissingEntry } from "@/components/MissingTab";
import PileFinder from "@/components/PileFinder";
import { api, setStatus, type Profile, type SetStatus, type SetSummary } from "@/lib/client";
import { TRADEMARK_DISCLAIMER, toggleLang, useLang } from "@/lib/i18n";

const PROFILE_KEY = "brickvault_profile_id";
const LEGACY_KEY = "brickvault_sets_v1";

type Tab = "sets" | "missing" | "pile";
type Scope = "me" | "all";

export default function LegoApp() {
  const [lang] = useLang();
  const isEn = lang === "en";
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sets, setSets] = useState<SetSummary[]>([]);
  const [rev, setRev] = useState(0);
  const revRef = useRef(0);
  const [meId, setMeId] = useState<string | null>(null);
  const [choosingProfile, setChoosingProfile] = useState(false);

  const [tab, setTab] = useState<Tab>("sets");
  const [scope, setScope] = useState<Scope>("me");
  const [openSetId, setOpenSetId] = useState<string | null>(null);
  const [pilePreselect, setPilePreselect] = useState<string[]>([]);
  const [legacyCount, setLegacyCount] = useState(0);

  // ---- Synchronisation avec le serveur (toutes les 4 s + au retour sur l'app)
  const refresh = useCallback(async () => {
    try {
      const d = await api<{ rev: number; unchanged?: boolean; profiles?: Profile[]; sets?: SetSummary[] }>(
        `/api/store?rev=${revRef.current}`
      );
      setOffline(false);
      if (!d.unchanged) {
        setProfiles(d.profiles || []);
        setSets(d.sets || []);
        revRef.current = d.rev;
        setRev(d.rev);
      }
    } catch {
      setOffline(true);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    setMeId(localStorage.getItem(PROFILE_KEY));
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]");
      if (Array.isArray(legacy)) setLegacyCount(legacy.length);
    } catch {
      // ignore
    }
    refresh();
    const id = setInterval(() => document.visibilityState === "visible" && refresh(), 4000);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refresh]);

  const me = profiles.find((p) => p.id === meId) || null;
  const profileName = useCallback((id: string) => profiles.find((p) => p.id === id)?.name || "?", [profiles]);

  const visibleSets = useMemo(
    () => (scope === "all" ? sets : sets.filter((s) => s.ownerId === meId)),
    [sets, scope, meId]
  );

  const missingEntries = useMemo<MissingEntry[]>(() => {
    const map = new Map<string, MissingEntry>();
    for (const s of visibleSets) {
      for (const p of s.missing) {
        const key = `${p.partNum}_${p.colorId}`;
        let e = map.get(key);
        if (!e) map.set(key, (e = { key, part: p, total: 0, sources: [] }));
        e.total += p.missingQty;
        e.sources.push({
          setId: s.id,
          setName: s.name,
          setNum: s.setNum,
          ownerName: profileName(s.ownerId),
          missingQty: p.missingQty,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [visibleSets, profileName]);

  const totalMissing = missingEntries.reduce((a, e) => a + e.total, 0);

  function chooseProfile(p: Profile) {
    localStorage.setItem(PROFILE_KEY, p.id);
    setMeId(p.id);
    setChoosingProfile(false);
  }

  async function markFound(entry: MissingEntry) {
    const src = entry.sources[0];
    if (!src) return;
    navigator.vibrate?.(20);
    // mise à jour immédiate de l'écran
    setSets((prev) =>
      prev.map((s) =>
        s.id !== src.setId
          ? s
          : {
              ...s,
              missing: s.missing
                .map((p) =>
                  p.partNum === entry.part.partNum && p.colorId === entry.part.colorId
                    ? { ...p, missingQty: p.missingQty - 1 }
                    : p
                )
                .filter((p) => p.missingQty > 0),
            }
      )
    );
    await api(`/api/store/sets/${src.setId}/parts`, {
      method: "POST",
      json: { partNum: entry.part.partNum, colorId: entry.part.colorId, delta: -1 },
    }).catch(() => undefined);
    refresh();
  }

  async function importLegacy() {
    if (!meId) return;
    try {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || "[]") as LegoSet[];
      await api("/api/store/import", { method: "POST", json: { ownerId: meId, sets: legacy } });
      localStorage.removeItem(LEGACY_KEY);
      setLegacyCount(0);
      refresh();
    } catch (e) {
      alert((e as Error).message);
    }
  }

  // ---- Écrans
  if (!loaded) {
    return (
      <div className="min-h-dvh flex items-center justify-center text-zinc-500">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (!me || choosingProfile) {
    return (
      <ProfilePicker
        profiles={profiles}
        canCancel={!!me}
        onCancel={() => setChoosingProfile(false)}
        onChoose={chooseProfile}
        onCreated={async (p) => {
          await refresh();
          chooseProfile(p);
        }}
      />
    );
  }

  const openSet = sets.find((s) => s.id === openSetId);

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-30 bg-zinc-950/90 backdrop-blur border-b border-zinc-800 pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto px-3 h-14 flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0">
            <Blocks className="w-4.5 h-4.5" />
          </div>
          <div className="flex bg-zinc-900 rounded-xl p-0.5 border border-zinc-800 text-xs">
            <button
              onClick={() => setScope("me")}
              className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${scope === "me" ? "bg-zinc-100 text-zinc-900" : "text-zinc-400"}`}
            >
              {me.name}
            </button>
            <button
              onClick={() => setScope("all")}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1 cursor-pointer ${scope === "all" ? "bg-zinc-100 text-zinc-900" : "text-zinc-400"}`}
            >
              <Users className="w-3.5 h-3.5" /> {isEn ? "Family" : "Famille"}
            </button>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            {offline && <span className="text-[10px] text-red-300">{isEn ? "offline" : "hors ligne"}</span>}
            <button
              onClick={() => toggleLang()}
              title={isEn ? "Switch language (FR/EN)" : "Changer de langue (FR/EN)"}
              aria-label={isEn ? "Switch language" : "Changer de langue"}
              className="h-9 px-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer"
            >
              {isEn ? "🇬🇧 EN" : "🇫🇷 FR"}
            </button>
            <QrShareButton />
            <button
              onClick={() => setChoosingProfile(true)}
              title={isEn ? "Switch profile" : "Changer de personne"}
              className="w-9 h-9 rounded-full text-sm font-bold text-zinc-950 cursor-pointer"
              style={{ backgroundColor: me.color }}
            >
              {me.name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-3 pt-3 pb-28">
        {legacyCount > 0 && (
          <div className="mb-3 p-3 rounded-xl bg-amber-400/10 border border-amber-400/30 text-sm flex items-center gap-2">
            <span className="flex-1">
              {legacyCount} set{legacyCount > 1 ? "s" : ""} enregistré{legacyCount > 1 ? "s" : ""} sur cet appareil (ancienne version).
            </span>
            <button onClick={importLegacy} className="px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold cursor-pointer">
              Importer
            </button>
          </div>
        )}

        {tab === "sets" && (
          <SetsTab
            sets={visibleSets}
            showOwner={scope === "all"}
            ownerName={profileName}
            meId={me.id}
            onOpen={setOpenSetId}
            onAdded={(id) => {
              refresh();
              setOpenSetId(id);
            }}
          />
        )}
        {tab === "missing" && (
          <MissingTab
            entries={missingEntries}
            onFound={markFound}
            onOpenSet={setOpenSetId}
            onSearchInPile={(e) => {
              setPilePreselect([e.key]);
              setTab("pile");
            }}
          />
        )}
        {tab === "pile" && <PileFinder entries={missingEntries} preselect={pilePreselect} onFound={markFound} />}
      </main>

      {/* Navigation du bas (pouce) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-zinc-950/95 backdrop-blur border-t border-zinc-800 pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-5xl mx-auto grid grid-cols-3">
          <NavButton active={tab === "sets"} onClick={() => setTab("sets")} icon={<Package className="w-5 h-5" />} label="Sets" />
          <NavButton
            active={tab === "missing"}
            onClick={() => setTab("missing")}
            icon={<AlertCircle className="w-5 h-5" />}
            label={isEn ? "Missing" : "Manquantes"}
            badge={totalMissing}
          />
          <NavButton active={tab === "pile"} onClick={() => setTab("pile")} icon={<ScanSearch className="w-5 h-5" />} label={isEn ? "Find" : "Chercher"} />
        </div>
      </nav>

      {openSetId && (
        <SetView
          setId={openSetId}
          rev={rev}
          ownerName={openSet && openSet.ownerId !== me.id ? profileName(openSet.ownerId) : undefined}
          meId={me.id}
          nameOf={profileName}
          onClose={() => setOpenSetId(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function NavButton({
  active,
  onClick,
  icon,
  label,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`relative py-2.5 flex flex-col items-center gap-0.5 text-[11px] font-semibold cursor-pointer ${active ? "text-amber-400" : "text-zinc-500"}`}
    >
      {icon}
      {label}
      {!!badge && (
        <span className="absolute top-1.5 left-1/2 ml-2 min-w-4 h-4 px-1 rounded-full bg-red-600 text-white text-[10px] leading-4">
          {badge}
        </span>
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------

function ProfilePicker({
  profiles,
  canCancel,
  onCancel,
  onChoose,
  onCreated,
}: {
  profiles: Profile[];
  canCancel: boolean;
  onCancel: () => void;
  onChoose: (p: Profile) => void;
  onCreated: (p: Profile) => void;
}) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [showLegal, setShowLegal] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const d = await api<{ profile: Profile }>("/api/store/profiles", { method: "POST", json: { name } });
      onCreated(d.profile);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh flex flex-col items-center justify-center p-6 gap-5">
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4">
        <button
          onClick={() => toggleLang()}
          className="h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-bold text-zinc-200 cursor-pointer"
        >
          {isEn ? "🇬🇧 EN" : "🇫🇷 FR"}
        </button>
      </div>
      <div className="w-14 h-14 rounded-2xl bg-amber-400 text-zinc-950 flex items-center justify-center">
        <Blocks className="w-7 h-7" />
      </div>
      <div className="text-center space-y-1">
        <h1 className="text-xl font-bold">{isEn ? "Who is using StudShelf?" : "Qui utilise StudShelf ?"}</h1>
        <p className="text-xs text-zinc-400 max-w-xs">
          {isEn
            ? "Offline brick set inventory, manuals & missing piece tracker."
            : "Inventaire hors ligne de sets de briques, livrets et pièces manquantes."}
        </p>
      </div>
      {profiles.length > 0 && (
        <div className="flex flex-wrap justify-center gap-4">
          {profiles.map((p) => (
            <button key={p.id} onClick={() => onChoose(p)} className="flex flex-col items-center gap-1.5 cursor-pointer">
              <span
                className="w-16 h-16 rounded-full text-2xl font-bold text-zinc-950 flex items-center justify-center"
                style={{ backgroundColor: p.color }}
              >
                {p.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="text-sm">{p.name}</span>
            </button>
          ))}
        </div>
      )}
      <form onSubmit={create} className="w-full max-w-xs flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={profiles.length ? (isEn ? "Add a person" : "Ajouter une personne") : (isEn ? "Your first name" : "Votre prénom")}
          className="flex-1 px-3 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-base focus:outline-none focus:border-amber-400"
        />
        <button disabled={busy || !name.trim()} className="px-4 rounded-xl bg-amber-400 text-zinc-950 font-bold cursor-pointer disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-5 h-5" />}
        </button>
      </form>
      {canCancel && (
        <button onClick={onCancel} className="text-sm text-zinc-400 cursor-pointer">
          {isEn ? "Cancel" : "Annuler"}
        </button>
      )}
      <div className="mt-4 max-w-sm text-center space-y-2">
        <p className="text-[11px] text-zinc-500 leading-relaxed">{TRADEMARK_DISCLAIMER[lang]}</p>
        <button
          onClick={() => setShowLegal(true)}
          className="inline-flex items-center gap-1.5 text-xs text-amber-400 underline cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          {isEn ? "Privacy Policy & Terms" : "Confidentialité & Conditions"}
        </button>
      </div>
      {showLegal && <LegalModal onClose={() => setShowLegal(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function SetsTab({
  sets,
  showOwner,
  ownerName,
  meId,
  onOpen,
  onAdded,
}: {
  sets: SetSummary[];
  showOwner: boolean;
  ownerName: (id: string) => string;
  meId: string;
  onOpen: (id: string) => void;
  onAdded: (id: string) => void;
}) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SetSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<SetStatus | "all">("all");

  const counts = useMemo(() => {
    const c = { all: sets.length, todo: 0, complete: 0, incomplete: 0 };
    for (const s of sets) c[setStatus(s)]++;
    return c;
  }, [sets]);
  const shown = filter === "all" ? sets : sets.filter((s) => setStatus(s) === filter);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const d = await api<{ results: SetSearchResult[] }>(`/api/lego/search?q=${encodeURIComponent(q)}`);
        setResults(d.results || []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  async function add(body: { setNum?: string; name?: string }, key: string) {
    setAdding(key);
    setError(null);
    try {
      const d = await api<{ set: SetSummary }>("/api/store/sets", { method: "POST", json: { ownerId: meId, ...body } });
      setQuery("");
      onAdded(d.set.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(null);
    }
  }

  return (
    <div>
      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isEn ? "Add a set: number or name (e.g. 41230)" : "Ajouter un set : n° ou nom (ex: 41230)"}
          className="w-full pl-9 pr-9 py-3 rounded-xl bg-zinc-900 border border-zinc-800 text-base focus:outline-none focus:border-amber-400"
        />
        {query && (
          <button onClick={() => setQuery("")} aria-label="Effacer" className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}

      {query.trim().length >= 2 && (
        <div className="mt-2 rounded-xl bg-zinc-900 border border-zinc-800 divide-y divide-zinc-800 overflow-hidden">
          {searching && results.length === 0 && (
            <div className="p-3 text-xs text-zinc-400 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Recherche…
            </div>
          )}
          {results.slice(0, 8).map((r) => (
            <button
              key={r.setNum}
              onClick={() => add({ setNum: r.setNum }, r.setNum)}
              disabled={!!adding}
              className="w-full flex items-center gap-3 p-2 text-left active:bg-zinc-800 cursor-pointer"
            >
              <LegoImage
                sources={setImageSources(r)}
                alt={r.name}
                className="w-14 h-14 rounded-lg bg-white object-contain p-0.5 shrink-0"
                placeholderClassName="w-14 h-14 rounded-lg bg-zinc-800 shrink-0"
                placeholder=""
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{r.name}</p>
                <p className="text-[11px] text-zinc-400">
                  {r.setNum} · {r.year} · {r.numParts} pièces
                </p>
              </div>
              {adding === r.setNum ? (
                <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
              ) : (
                <Plus className="w-5 h-5 text-amber-400" />
              )}
            </button>
          ))}
          {!searching && results.length === 0 && (
            <button
              onClick={() => add({ name: query.trim() }, "__custom__")}
              className="w-full p-3 text-sm text-left text-zinc-300 cursor-pointer"
            >
              Aucun set trouvé. Créer un set perso « {query.trim()} »
            </button>
          )}
        </div>
      )}

      {sets.length > 0 && (
        <div className="mt-3 flex gap-1.5 overflow-x-auto -mx-3 px-3 text-xs">
          {(
            [
              ["all", isEn ? "All" : "Tous", "bg-zinc-100 text-zinc-900"],
              ["todo", isEn ? "To check" : "À vérifier", "bg-zinc-100 text-zinc-900"],
              ["complete", isEn ? "Complete" : "Complets", "bg-emerald-500 text-zinc-950"],
              ["incomplete", isEn ? "Incomplete" : "Incomplets", "bg-red-600 text-white"],
            ] as const
          ).map(([key, label, active]) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`shrink-0 px-3 py-1.5 rounded-full font-semibold cursor-pointer ${
                filter === key ? active : "bg-zinc-900 text-zinc-400"
              }`}
            >
              {label} {counts[key]}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3">
        {sets.length > 0 && shown.length === 0 && (
          <p className="py-10 text-center text-sm text-zinc-500">Aucun set dans cette catégorie.</p>
        )}
        {sets.length === 0 ? (
          <p className="py-12 text-center text-sm text-zinc-500">
            {isEn ? "No sets yet." : "Aucun set pour l'instant."}
            <br />
            {isEn ? "Type the set number printed on the box above." : "Tapez le numéro écrit sur la boîte ci-dessus."}
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {shown.map((s) => {
              const missing = s.missing.reduce((a, p) => a + p.missingQty, 0);
              const status = setStatus(s);
              return (
                <button
                  key={s.id}
                  onClick={() => onOpen(s.id)}
                  className={`text-left rounded-2xl bg-zinc-900 overflow-hidden cursor-pointer active:scale-[0.98] transition border-2 ${
                    status === "complete" ? "border-emerald-500" : status === "incomplete" ? "border-red-600" : "border-zinc-800"
                  }`}
                >
                  <div className="relative aspect-[4/3] bg-white flex items-center justify-center p-2">
                    <LegoImage
                      sources={setImageSources(s)}
                      alt={s.name}
                      className="max-h-full max-w-full object-contain"
                      placeholder={<Blocks className="w-10 h-10 text-zinc-300" />}
                    />
                    {status === "complete" && (
                      <span className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow" title="Vérifié complet">
                        <Check className="w-4.5 h-4.5" strokeWidth={3.5} />
                      </span>
                    )}
                    {status === "incomplete" && (
                      <span className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-red-600 text-white flex items-center justify-center shadow" title="Vérifié : il manque des pièces">
                        <AlertTriangle className="w-4 h-4" strokeWidth={2.5} />
                      </span>
                    )}
                    {status === "todo" && (
                      <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-zinc-900/80 text-zinc-200 text-[10px] font-semibold">
                        À vérifier
                      </span>
                    )}
                    {missing > 0 && (
                      <span className="absolute top-1.5 right-1.5 min-w-6 h-6 px-1.5 rounded-full bg-red-600 text-white text-xs font-extrabold flex items-center justify-center">
                        {missing}
                      </span>
                    )}
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="text-[13px] font-semibold leading-tight line-clamp-2">{s.name}</p>
                    <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
                      {s.setNum}
                      {showOwner ? ` · ${ownerName(s.ownerId)}` : ""}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <p className="mt-8 text-center text-[11px] text-zinc-600 px-2">{TRADEMARK_DISCLAIMER[lang]}</p>
    </div>
  );
}
