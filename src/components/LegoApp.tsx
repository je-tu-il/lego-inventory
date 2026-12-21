"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import {
  Blocks,
  Plus,
  Search,
  BookOpen,
  Trash2,
  AlertCircle,
  ScanSearch,
  Download,
  Upload,
  Loader2,
  CheckCircle2,
  Package,
  Minus,
  MonitorSmartphone,
} from "lucide-react";
import { LegoPart, LegoSet, MissingPartEntry, SetSearchResult } from "@/types/lego";
import SetDetailModal from "@/components/SetDetailModal";
import FloorScanner from "@/components/FloorScanner";
import LegoImage, { partImageSources, setImageSources } from "@/components/LegoImage";
import QrShareButton from "@/components/QrShareButton";

const STORAGE_KEY = "brickvault_sets_v1";

type Tab = "sets" | "missing" | "scanner";

export default function LegoApp() {
  const [tab, setTab] = useState<Tab>("sets");
  const [sets, setSets] = useState<LegoSet[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [activeDevices, setActiveDevices] = useState<number>(1);

  // Recherche & ajout de sets
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SetSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [addingSetNum, setAddingSetNum] = useState<string | null>(null);
  const [searchMode, setSearchMode] = useState<string>("catalog");
  const [addError, setAddError] = useState<string | null>(null);
  const repairedRef = useRef(false);

  // Modal détail set
  const [activeSetNum, setActiveSetNum] = useState<string | null>(null);

  // Filtre méga inventaire
  const [missingSearch, setMissingSearch] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);

  // Charger depuis localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        setSets(JSON.parse(raw));
      }
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  // Sauvegarder dans localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sets));
    } catch {
      // ignore
    }
  }, [sets, hydrated]);

  // Répare les sets déjà enregistrés sans image / sans pièces (anciennes versions)
  useEffect(() => {
    if (!hydrated || repairedRef.current) return;
    repairedRef.current = true;
    const toRepair = sets.filter(
      (s) => /^\d[\w.]*(-\d+)?$/.test(s.setNum) && (s.parts.length === 0 || !s.imgUrl)
    );
    (async () => {
      for (const old of toRepair) {
        try {
          const data = await fetchSetData(old.setNum);
          if (!data.set) continue;
          const info = data.set;
          setSets((prev) =>
            prev.map((s) => {
              if (s.setNum !== old.setNum) return s;
              // On garde les pièces déjà déclarées manquantes
              const merged = data.parts.map((p) => {
                const prevPart = s.parts.find(
                  (x) =>
                    x.partNum.toLowerCase() === p.partNum.toLowerCase() &&
                    (x.colorId === p.colorId ||
                      x.colorName.toLowerCase() === p.colorName.toLowerCase())
                );
                return prevPart ? { ...p, missingQty: Math.min(p.quantity, prevPart.missingQty) } : p;
              });
              const extras = s.parts.filter(
                (x) =>
                  !merged.some(
                    (p) =>
                      p.partNum.toLowerCase() === x.partNum.toLowerCase() &&
                      (p.colorId === x.colorId ||
                        p.colorName.toLowerCase() === x.colorName.toLowerCase())
                  )
              );
              return {
                ...s,
                setNum: s.parts.length === 0 ? info.setNum : s.setNum,
                name: s.source === "custom" ? info.name : s.name,
                year: info.year || s.year,
                numParts: info.numParts || s.numParts,
                imgUrl: info.imgUrl || s.imgUrl,
                manualUrl: info.manualUrl || s.manualUrl,
                source: s.source === "custom" ? "rebrickable" : s.source,
                parts: s.parts.length === 0 || s.source === "custom" ? [...extras, ...merged] : s.parts,
              };
            })
          );
        } catch {
          // ignore : on réessaiera au prochain chargement
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // Suivi en direct du nombre d'appareils sur le site
  useEffect(() => {
    let deviceId = sessionStorage.getItem("brickvault_device_id");
    if (!deviceId) {
      deviceId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem("brickvault_device_id", deviceId);
    }

    async function ping() {
      try {
        const res = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId }),
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data.activeDevices === "number") {
            setActiveDevices(data.activeDevices);
          }
        }
      } catch {
        // ignore
      }
    }

    ping();
    const interval = setInterval(ping, 10000);
    return () => clearInterval(interval);
  }, []);

  // Suggestions de sets (debounced)
  useEffect(() => {
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/lego/search?q=${encodeURIComponent(query)}`
        );
        if (res.ok) {
          const data = await res.json();
          setSuggestions(data.results || []);
          setSearchMode(data.mode || "catalog");
        }
      } catch {
        // ignore
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Calcul du Méga Inventaire des pièces manquantes
  const megaMissing = useMemo<MissingPartEntry[]>(() => {
    const map = new Map<string, MissingPartEntry>();
    for (const s of sets) {
      for (const p of s.parts) {
        if (p.missingQty <= 0) continue;
        const key = `${p.partNum.toLowerCase()}_${p.colorName.toLowerCase()}`;
        const existing = map.get(key);
        if (existing) {
          existing.totalMissing += p.missingQty;
          existing.sets.push({
            setNum: s.setNum,
            setName: s.name,
            missingQty: p.missingQty,
          });
        } else {
          map.set(key, {
            key,
            partNum: p.partNum,
            name: p.name,
            colorId: p.colorId,
            colorName: p.colorName,
            colorRgb: p.colorRgb,
            imgUrl: p.imgUrl,
            totalMissing: p.missingQty,
            sets: [
              {
                setNum: s.setNum,
                setName: s.name,
                missingQty: p.missingQty,
              },
            ],
          });
        }
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.totalMissing - a.totalMissing
    );
  }, [sets]);

  const totalMissingCount = useMemo(
    () => megaMissing.reduce((acc, m) => acc + m.totalMissing, 0),
    [megaMissing]
  );

  const activeSet = useMemo(
    () => sets.find((s) => s.setNum === activeSetNum) || null,
    [sets, activeSetNum]
  );

  async function fetchSetData(setNum: string): Promise<{
    set: SetSearchResult | null;
    parts: LegoPart[];
    message?: string;
  }> {
    const res = await fetch(`/api/lego/sets/${encodeURIComponent(setNum)}/parts`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { set: data.set || null, parts: data.parts || [], message: data.message };
  }

  async function handleAddSet(item: SetSearchResult) {
    if (sets.some((s) => s.setNum === item.setNum)) {
      setActiveSetNum(item.setNum);
      return;
    }
    setAddError(null);
    setAddingSetNum(item.setNum);
    try {
      const data = await fetchSetData(item.setNum);
      const info = data.set || item;
      const newSet: LegoSet = {
        ...item,
        imgUrl: info.imgUrl || item.imgUrl,
        numParts: info.numParts || item.numParts,
        parts: data.parts,
        addedAt: new Date().toISOString(),
      };
      if (data.parts.length === 0 && data.message) setAddError(data.message);
      setSets((prev) => [newSet, ...prev.filter((s) => s.setNum !== newSet.setNum)]);
      setActiveSetNum(newSet.setNum);
    } catch {
      setAddError("Impossible de charger ce set. Vérifiez votre connexion et réessayez.");
    } finally {
      setAddingSetNum(null);
    }
  }

  async function handleAddCustomSet() {
    const clean = query.trim();
    if (!clean) return;
    setAddError(null);

    // Un numéro de set (ex: 75192 ou 75192-1) → on cherche le vrai set LEGO
    if (/^[\w.]+(-\d+)?$/.test(clean) && /\d/.test(clean)) {
      setAddingSetNum("__custom__");
      try {
        const data = await fetchSetData(clean);
        if (data.set) {
          await handleAddSet(data.set);
          setQuery("");
          return;
        }
      } catch {
        // on crée un set libre ci-dessous
      } finally {
        setAddingSetNum(null);
      }
    }

    const setNum = /^\d+/.test(clean) ? clean : `CUSTOM-${Date.now().toString().slice(-4)}`;
    const baseNum = setNum.split("-")[0];
    const newSet: LegoSet = {
      setNum,
      name: clean,
      year: new Date().getFullYear(),
      numParts: 0,
      imgUrl: "",
      manualUrl: `https://www.lego.com/fr-fr/service/buildinginstructions/${encodeURIComponent(baseNum)}`,
      parts: [],
      addedAt: new Date().toISOString(),
      source: "custom",
    };
    setSets((prev) => [newSet, ...prev]);
    setQuery("");
    setActiveSetNum(newSet.setNum);
  }

  function handleUpdateSet(updated: LegoSet) {
    setSets((prev) =>
      prev.map((s) => (s.setNum === updated.setNum ? updated : s))
    );
  }

  function handleDeleteSet(setNum: string) {
    setSets((prev) => prev.filter((s) => s.setNum !== setNum));
    if (activeSetNum === setNum) setActiveSetNum(null);
  }

  function handleDecrementMissing(partNum: string, colorName: string) {
    let decremented = false;
    setSets((prev) =>
      prev.map((s) => {
        if (decremented) return s;
        const parts = s.parts.map((p) => {
          if (
            !decremented &&
            p.partNum.toLowerCase() === partNum.toLowerCase() &&
            (p.colorName.toLowerCase() === colorName.toLowerCase() || !colorName) &&
            p.missingQty > 0
          ) {
            decremented = true;
            return { ...p, missingQty: p.missingQty - 1 };
          }
          return p;
        });
        return { ...s, parts };
      })
    );
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(sets, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `brickvault-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) {
          setSets(parsed);
        }
      } catch {
        // ignore invalid json
      }
    };
    reader.readAsText(file);
    if (importInputRef.current) importInputRef.current.value = "";
  }

  const filteredMegaMissing = megaMissing.filter((m) => {
    if (!missingSearch.trim()) return true;
    const q = missingSearch.toLowerCase();
    return (
      m.partNum.toLowerCase().includes(q) ||
      m.name.toLowerCase().includes(q) ||
      m.colorName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen flex flex-col">
      {/* Navbar */}
      <header className="sticky top-0 z-30 bg-zinc-950/90 backdrop-blur border-b border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-zinc-950 flex items-center justify-center shadow">
              <Blocks className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base leading-tight">BrickVault</h1>
              <p className="text-[11px] text-zinc-400 hidden sm:block">
                Inventaire LEGO &amp; Scan IA
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
            <button
              onClick={() => setTab("sets")}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 transition cursor-pointer ${
                tab === "sets"
                  ? "bg-amber-400 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <Package className="w-4 h-4" />
              Mes Sets ({sets.length})
            </button>
            <button
              onClick={() => setTab("missing")}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 transition cursor-pointer ${
                tab === "missing"
                  ? "bg-red-500 text-white"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <AlertCircle className="w-4 h-4" />
              Manquantes ({totalMissingCount})
            </button>
            <button
              onClick={() => setTab("scanner")}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 transition cursor-pointer ${
                tab === "scanner"
                  ? "bg-emerald-400 text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <ScanSearch className="w-4 h-4" />
              Scan Sol IA
            </button>
          </nav>

          <div className="flex items-center gap-1.5">
            <div
              title="Nombre d'appareils actuellement connectés sur le site"
              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <MonitorSmartphone className="w-3.5 h-3.5" />
              <span>
                {activeDevices} appareil{activeDevices > 1 ? "s" : ""}
              </span>
            </div>
            <QrShareButton />
            <button
              onClick={handleExportJson}
              title="Sauvegarder (Export JSON)"
              className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />
            <button
              onClick={() => importInputRef.current?.click()}
              title="Importer une sauvegarde JSON"
              className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6">
        {tab === "sets" && (
          <div className="space-y-6">
            {/* Recherche & Propositions */}
            <section className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold">
                  Ajouter un set LEGO (recherche &amp; propositions)
                </h2>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400">
                  Source :{" "}
                  {searchMode === "rebrickable"
                    ? "Rebrickable API (live)"
                    : searchMode === "dumps"
                      ? "Catalogue LEGO complet (Rebrickable)"
                      : searchMode === "suggestions"
                        ? "Sets populaires — tapez un nom ou un numéro"
                        : "Catalogue intégré (hors-ligne)"}
                </span>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Ex: 75192, Millennium Falcon, Titanic, Ferrari..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-sm focus:outline-none focus:border-amber-400"
                  />
                </div>
                {query.trim().length > 0 && (
                  <button
                    onClick={handleAddCustomSet}
                    disabled={addingSetNum !== null}
                    className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs sm:text-sm font-medium shrink-0 cursor-pointer"
                  >
                    {addingSetNum === "__custom__" ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : /\d/.test(query) ? (
                      "+ Ajouter ce numéro"
                    ) : (
                      "+ Créer set libre"
                    )}
                  </button>
                )}
              </div>
              {addError && (
                <p className="mt-2 text-xs text-red-300">{addError}</p>
              )}

              {/* Propositions */}
              <div className="mt-4">
                {searching ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-400 py-3">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Recherche de propositions...
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {!searching && query.trim().length >= 2 && suggestions.length === 0 && (
                      <p className="text-xs text-zinc-500 col-span-full">
                        Aucun set trouvé. Essayez le numéro imprimé sur la boîte (ex: 75192).
                      </p>
                    )}
                    {suggestions.slice(0, 9).map((item) => {
                      const alreadyAdded = sets.some(
                        (s) => s.setNum === item.setNum
                      );
                      return (
                        <div
                          key={item.setNum}
                          className="p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 hover:border-amber-400/50 transition flex items-center gap-3"
                        >
                          <LegoImage
                            sources={setImageSources(item)}
                            alt={item.name}
                            className="w-12 h-12 rounded-lg object-contain bg-white p-1 shrink-0"
                            placeholderClassName="w-12 h-12 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] text-zinc-400 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-mono text-amber-300">
                              {item.setNum} • {item.year}
                            </p>
                            <p className="text-xs font-semibold truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-zinc-500">
                              {item.numParts} pièces
                            </p>
                          </div>
                          <button
                            onClick={() => handleAddSet(item)}
                            disabled={addingSetNum === item.setNum}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                              alreadyAdded
                                ? "bg-zinc-800 text-zinc-300"
                                : "bg-amber-400 hover:bg-amber-300 text-zinc-950"
                            }`}
                          >
                            {addingSetNum === item.setNum ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : alreadyAdded ? (
                              "Ouvrir"
                            ) : (
                              <Plus className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Mes Sets */}
            <section>
              <h2 className="text-base font-bold mb-3">
                Ma Collection ({sets.length} set{sets.length > 1 ? "s" : ""})
              </h2>
              {sets.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-zinc-800 text-center text-zinc-500 text-sm">
                  Aucun set ajouté pour le moment. Cliquez sur{" "}
                  <strong className="text-amber-400">+</strong> sur une
                  proposition ci-dessus pour commencer !
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {sets.map((s) => {
                    const missingInSet = s.parts.reduce(
                      (acc, p) => acc + p.missingQty,
                      0
                    );
                    return (
                      <div
                        key={s.setNum}
                        className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden flex flex-col hover:border-zinc-700 transition"
                      >
                        <div
                          onClick={() => setActiveSetNum(s.setNum)}
                          className="h-40 bg-white flex items-center justify-center p-4 cursor-pointer relative"
                        >
                          <LegoImage
                            sources={setImageSources(s)}
                            alt={s.name}
                            className="max-h-full max-w-full object-contain"
                            placeholder={<Blocks className="w-12 h-12 text-zinc-300" />}
                          />
                          <span className="absolute top-2.5 left-2.5 text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-zinc-950/85 text-amber-300">
                            {s.setNum}
                          </span>
                          {missingInSet > 0 ? (
                            <span className="absolute top-2.5 right-2.5 text-xs font-bold px-2 py-0.5 rounded-lg bg-red-600 text-white">
                              -{missingInSet} pièce{missingInSet > 1 ? "s" : ""}
                            </span>
                          ) : (
                            <span className="absolute top-2.5 right-2.5 text-xs font-bold px-2 py-0.5 rounded-lg bg-emerald-600 text-white flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Complet
                            </span>
                          )}
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <h3 className="font-bold text-sm line-clamp-1">
                              {s.name}
                            </h3>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {s.year} • {s.parts.length} références chargées
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => setActiveSetNum(s.setNum)}
                              className="flex-1 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold cursor-pointer"
                            >
                              Gérer les pièces
                            </button>
                            <a
                              href={s.manualUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Voir le manuel officiel LEGO"
                              className="p-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30"
                            >
                              <BookOpen className="w-4 h-4" />
                            </a>
                            <button
                              onClick={() => handleDeleteSet(s.setNum)}
                              title="Supprimer le set"
                              className="p-2 rounded-xl bg-zinc-800 hover:bg-red-500/20 text-zinc-400 hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === "missing" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-900 border border-zinc-800 rounded-2xl p-4">
              <div>
                <h2 className="text-lg font-bold">
                  Méga Inventaire des Pièces Manquantes
                </h2>
                <p className="text-xs text-zinc-400">
                  {totalMissingCount} pièce{totalMissingCount > 1 ? "s" : ""}{" "}
                  manquante{totalMissingCount > 1 ? "s" : ""} au total (
                  {megaMissing.length} références uniques)
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={missingSearch}
                  onChange={(e) => setMissingSearch(e.target.value)}
                  placeholder="Chercher ref, nom, couleur..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-zinc-950 border border-zinc-800 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            {filteredMegaMissing.length === 0 ? (
              <div className="p-12 rounded-2xl border border-dashed border-zinc-800 text-center text-zinc-500 text-sm">
                Aucune pièce manquante ! Tous vos sets sont complets.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredMegaMissing.map((item) => (
                  <div
                    key={item.key}
                    className="p-3.5 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center gap-3.5"
                  >
                    <LegoImage
                      sources={partImageSources(item)}
                      alt={item.name}
                      className="w-14 h-14 rounded-xl object-contain bg-white p-1 shrink-0"
                      placeholderClassName="w-14 h-14 rounded-xl bg-zinc-800 flex items-center justify-center text-xs font-mono text-zinc-400 shrink-0"
                      placeholder={item.partNum}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-amber-300">
                          Ref {item.partNum}
                        </span>
                        <span
                          className="w-3 h-3 rounded-full border border-white/20"
                          style={{ backgroundColor: `#${item.colorRgb}` }}
                        />
                        <span className="text-xs text-zinc-400">
                          {item.colorName}
                        </span>
                      </div>
                      <p className="text-sm font-semibold truncate mt-0.5">
                        {item.name}
                      </p>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {item.sets.map((st) => (
                          <span
                            key={st.setNum}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300"
                          >
                            {st.setNum} (x{st.missingQty})
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <span className="text-base font-extrabold text-red-400">
                        x{item.totalMissing}
                      </span>
                      <button
                        onClick={() =>
                          handleDecrementMissing(item.partNum, item.colorName)
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" /> Trouvée
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "scanner" && (
          <FloorScanner
            missingParts={megaMissing}
            onMarkFound={handleDecrementMissing}
          />
        )}
      </main>

      {/* Modal détail d'un set */}
      {activeSet && (
        <SetDetailModal
          set={activeSet}
          onClose={() => setActiveSetNum(null)}
          onUpdateSet={handleUpdateSet}
        />
      )}
    </div>
  );
}
