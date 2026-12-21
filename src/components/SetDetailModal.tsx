"use client";

import { useEffect, useState, useRef } from "react";
import {
  X,
  BookOpen,
  Search,
  Camera,
  Plus,
  Minus,
  CheckSquare,
  Square,
  Loader2,
  Sparkles,
  Hash,
} from "lucide-react";
import { LegoPart, LegoSet } from "@/types/lego";
import LegoImage, { partImageSources, setImageSources } from "@/components/LegoImage";

interface LookupResult {
  partNum: string;
  name: string;
  found: boolean;
  color: { id: number; name: string; rgb: string } | null;
  imgUrl: string;
  elementId?: string;
}

async function lookupPart(part: string, color: string): Promise<LookupResult | null> {
  try {
    const res = await fetch(
      `/api/lego/parts/lookup?part=${encodeURIComponent(part)}&color=${encodeURIComponent(color)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.result || null;
  } catch {
    return null;
  }
}

let colorsPromise: Promise<Array<{ id: number; name: string; rgb: string }>> | null = null;
function loadColorList() {
  if (!colorsPromise) {
    colorsPromise = fetch("/api/lego/colors")
      .then((r) => r.json())
      .then((d) => d.colors || [])
      .catch(() => {
        colorsPromise = null;
        return [];
      });
  }
  return colorsPromise!;
}

function partFromLookup(
  info: LookupResult | null,
  fallback: { partNum: string; name: string; colorName: string },
  qty: number
): LegoPart {
  return {
    partNum: info?.partNum || fallback.partNum,
    name: info?.found ? info.name : fallback.name || info?.name || `Pièce ${fallback.partNum}`,
    colorId: info?.color?.id ?? -(Math.floor(Math.random() * 100000) + 1000),
    colorName: info?.color?.name || fallback.colorName || "Inconnue",
    colorRgb: info?.color?.rgb || "888888",
    quantity: qty,
    missingQty: qty,
    imgUrl: info?.imgUrl || "",
    elementId: info?.elementId,
  };
}

interface SetDetailModalProps {
  set: LegoSet;
  onClose: () => void;
  onUpdateSet: (updated: LegoSet) => void;
}

export default function SetDetailModal({
  set,
  onClose,
  onUpdateSet,
}: SetDetailModalProps) {
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);

  // Ajout par référence
  const [refNum, setRefNum] = useState("");
  const [refName, setRefName] = useState("");
  const [refColor, setRefColor] = useState("Black");
  const [refQty, setRefQty] = useState(1);

  // Identification par photo IA
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    partNum: string;
    name: string;
    colorName: string;
    confidence: number;
    notes: string;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [refLoading, setRefLoading] = useState(false);
  const [refInfo, setRefInfo] = useState<string | null>(null);
  const [colorList, setColorList] = useState<Array<{ id: number; name: string; rgb: string }>>([]);
  const setRef = useRef(set);
  setRef.current = set;

  useEffect(() => {
    loadColorList().then(setColorList);
  }, []);

  // Complète les pièces ajoutées sans image (anciennes versions de l'app)
  useEffect(() => {
    const missingImg = set.parts.filter((p) => !p.imgUrl).slice(0, 30);
    if (missingImg.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const p of missingImg) {
        const info = await lookupPart(p.partNum, p.colorName);
        if (cancelled || !info) continue;
        const current = setRef.current;
        onUpdateSet({
          ...current,
          parts: current.parts.map((x) =>
            x.partNum === p.partNum && x.colorId === p.colorId
              ? {
                  ...x,
                  imgUrl: info.imgUrl || "",
                  elementId: x.elementId || info.elementId,
                  name: x.name.startsWith("Pièce ") && info.found ? info.name : x.name,
                  colorRgb: x.colorRgb === "888888" && info.color ? info.color.rgb : x.colorRgb,
                  colorName: info.color?.name || x.colorName,
                }
              : x
          ),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set.setNum]);

  const filteredParts = set.parts.filter((p) => {
    if (onlyMissing && p.missingQty <= 0) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.partNum.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.colorName.toLowerCase().includes(q)
    );
  });

  const totalMissing = set.parts.reduce((acc, p) => acc + p.missingQty, 0);

  function updateMissing(partNum: string, colorId: number, delta: number) {
    const updatedParts = set.parts.map((p) => {
      if (p.partNum === partNum && p.colorId === colorId) {
        const next = Math.max(0, Math.min(p.quantity, p.missingQty + delta));
        return { ...p, missingQty: next };
      }
      return p;
    });
    onUpdateSet({ ...set, parts: updatedParts });
  }

  function toggleMissing(part: LegoPart) {
    updateMissing(
      part.partNum,
      part.colorId,
      part.missingQty > 0 ? -part.missingQty : 1
    );
  }

  async function handleAddByRef(e: React.FormEvent) {
    e.preventDefault();
    const cleanRef = refNum.trim();
    if (!cleanRef || refLoading) return;
    setRefLoading(true);
    setRefInfo(null);

    const info = await lookupPart(cleanRef, refColor.trim());
    const partNum = info?.partNum || cleanRef;
    const colorName = info?.color?.name || refColor.trim();
    const current = setRef.current;

    const existingIdx = current.parts.findIndex(
      (p) =>
        p.partNum.toLowerCase() === partNum.toLowerCase() &&
        (info?.color
          ? p.colorId === info.color.id
          : p.colorName.toLowerCase() === colorName.toLowerCase())
    );

    if (existingIdx >= 0) {
      const updatedParts = [...current.parts];
      const existing = updatedParts[existingIdx];
      const nextMissing = existing.missingQty + refQty;
      updatedParts[existingIdx] = {
        ...existing,
        quantity: Math.max(existing.quantity, nextMissing),
        missingQty: nextMissing,
        imgUrl: existing.imgUrl || info?.imgUrl || "",
      };
      onUpdateSet({ ...current, parts: updatedParts });
      setSearch(partNum);
    } else {
      const newPart = partFromLookup(
        info,
        { partNum, name: refName.trim(), colorName },
        refQty
      );
      onUpdateSet({ ...current, parts: [newPart, ...current.parts] });
    }

    if (info && !info.found) {
      setRefInfo(`Référence « ${cleanRef} » inconnue du catalogue LEGO : ajoutée telle quelle.`);
    } else if (info?.color && refColor.trim() && info.color.name.toLowerCase() !== refColor.trim().toLowerCase()) {
      setRefInfo(`Couleur interprétée comme « ${info.color.name} ».`);
    }

    setRefNum("");
    setRefName("");
    setRefQty(1);
    setRefLoading(false);
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiError(null);
    setAiResult(null);
    setAiLoading(true);

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const res = await fetch("/api/ai/identify-part", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: file.type || "image/jpeg",
          setParts: set.parts.map((p) => ({
            partNum: p.partNum,
            name: p.name,
            colorName: p.colorName,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error || "Erreur IA.");
      } else if (data.result) {
        setAiResult(data.result);
      }
    } catch {
      setAiError("Impossible d'analyser la photo.");
    } finally {
      setAiLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function applyAiResultAsMissing() {
    if (!aiResult) return;
    const current = setRef.current;
    const matchIdx = current.parts.findIndex(
      (p) => p.partNum.toLowerCase() === aiResult.partNum.toLowerCase()
    );
    if (matchIdx >= 0) {
      const updated = [...current.parts];
      const p = updated[matchIdx];
      updated[matchIdx] = {
        ...p,
        missingQty: Math.min(p.quantity, p.missingQty + 1),
      };
      onUpdateSet({ ...current, parts: updated });
      setSearch(aiResult.partNum);
    } else {
      const info = aiResult.partNum
        ? await lookupPart(aiResult.partNum, aiResult.colorName || "")
        : null;
      const newPart = partFromLookup(
        info,
        {
          partNum: aiResult.partNum || "INCONNUE",
          name: aiResult.name || "Pièce identifiée par IA",
          colorName: aiResult.colorName || "Inconnue",
        },
        1
      );
      const latest = setRef.current;
      onUpdateSet({ ...latest, parts: [newPart, ...latest.parts] });
    }
    setAiResult(null);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-zinc-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <LegoImage
              sources={setImageSources(set)}
              alt={set.name}
              className="w-14 h-14 rounded-xl object-contain bg-white p-1 shrink-0"
              placeholderClassName="w-14 h-14 rounded-xl bg-zinc-800 flex items-center justify-center text-zinc-500 text-xs shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30">
                  {set.setNum}
                </span>
                <span className="text-xs text-zinc-400">
                  {set.year} • {set.numParts} pièces
                </span>
                {totalMissing > 0 && (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30">
                    {totalMissing} manquante{totalMissing > 1 ? "s" : ""}
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-xl font-bold truncate mt-0.5">
                {set.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={set.manualUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30 text-xs sm:text-sm font-medium flex items-center gap-1.5 transition"
            >
              <BookOpen className="w-4 h-4" />
              <span className="hidden sm:inline">Voir le manuel</span>
            </a>
            <button
              onClick={onClose}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              aria-label="Fermer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Barre outils : Déclarer par Ref ou par Photo IA */}
        <div className="p-4 bg-zinc-950/60 border-b border-zinc-800 grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Déclarer par Ref */}
          <form
            onSubmit={handleAddByRef}
            className="flex flex-wrap items-center gap-2 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800"
          >
            <Hash className="w-4 h-4 text-amber-400 shrink-0" />
            <input
              type="text"
              value={refNum}
              onChange={(e) => setRefNum(e.target.value)}
              placeholder="Ref (ex: 3023)"
              className="w-28 px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 focus:border-amber-400 focus:outline-none"
            />
            <input
              type="text"
              value={refColor}
              onChange={(e) => setRefColor(e.target.value)}
              placeholder="Couleur"
              list="lego-colors"
              className="w-24 px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 focus:border-amber-400 focus:outline-none"
            />
            <input
              type="number"
              min={1}
              max={99}
              value={refQty}
              onChange={(e) => setRefQty(Math.max(1, Number(e.target.value)))}
              className="w-14 px-2 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 focus:border-amber-400 focus:outline-none"
            />
            <datalist id="lego-colors">
              {colorList.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
            <button
              type="submit"
              disabled={refLoading}
              className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold cursor-pointer ml-auto flex items-center gap-1"
            >
              {refLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              + Manquante
            </button>
            {refInfo && (
              <p className="w-full text-[11px] text-zinc-400">{refInfo}</p>
            )}
          </form>

          {/* Déclarer par Photo IA */}
          <div className="flex items-center justify-between gap-2 bg-zinc-900 p-2.5 rounded-xl border border-zinc-800">
            <div className="flex items-center gap-2 text-xs text-zinc-300">
              <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
              <span>Identifier une pièce en photo (IA)</span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoUpload}
              className="hidden"
            />
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              {aiLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              {aiLoading ? "Analyse..." : "Prendre / Choisir photo"}
            </button>
          </div>
        </div>

        {/* Résultat IA */}
        {(aiResult || aiError) && (
          <div className="px-4 py-3 bg-purple-500/10 border-b border-purple-500/30 flex flex-wrap items-center justify-between gap-3">
            {aiError ? (
              <p className="text-xs text-red-300">{aiError}</p>
            ) : (
              aiResult && (
                <>
                  <div className="text-xs">
                    <span className="font-semibold text-purple-300">
                      IA détectée ({Math.round((aiResult.confidence || 0) * 100)}
                      %) :
                    </span>{" "}
                    <span className="font-mono text-amber-300">
                      {aiResult.partNum}
                    </span>{" "}
                    — {aiResult.name} ({aiResult.colorName})
                    {aiResult.notes && (
                      <span className="text-zinc-400 ml-2">
                        • {aiResult.notes}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={applyAiResultAsMissing}
                      className="px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-semibold cursor-pointer"
                    >
                      Déclarer manquante (+1)
                    </button>
                    <button
                      onClick={() => setAiResult(null)}
                      className="px-2 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 text-xs cursor-pointer"
                    >
                      Ignorer
                    </button>
                  </div>
                </>
              )
            )}
          </div>
        )}

        {/* Filtres liste des pièces */}
        <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer par référence, nom ou couleur..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-xl bg-zinc-950 border border-zinc-800 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setOnlyMissing((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition cursor-pointer ${
              onlyMissing
                ? "bg-red-500/20 border-red-500/40 text-red-300"
                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Uniquement manquantes ({totalMissing})
          </button>
        </div>

        {/* Grille des pièces */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredParts.length === 0 ? (
            <div className="text-center py-12 text-zinc-500 text-sm">
              Aucune pièce à afficher. Ajoutez une pièce par sa référence ou en
              photo ci-dessus.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredParts.map((part) => {
                const isMissing = part.missingQty > 0;
                return (
                  <div
                    key={`${part.partNum}-${part.colorId}`}
                    className={`p-3 rounded-xl border transition flex items-center gap-3 ${
                      isMissing
                        ? "bg-red-500/10 border-red-500/40"
                        : "bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700"
                    }`}
                  >
                    <button
                      onClick={() => toggleMissing(part)}
                      className="shrink-0 text-zinc-400 hover:text-amber-400 cursor-pointer"
                      title="Cocher comme manquante"
                    >
                      {isMissing ? (
                        <CheckSquare className="w-5 h-5 text-red-400" />
                      ) : (
                        <Square className="w-5 h-5" />
                      )}
                    </button>

                    <LegoImage
                      sources={partImageSources(part)}
                      alt={part.name}
                      className="w-12 h-12 rounded-lg object-contain bg-white p-1 shrink-0"
                      placeholderClassName="w-12 h-12 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] text-zinc-400 font-mono shrink-0"
                      placeholder={part.partNum}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-mono text-amber-300">
                          {part.partNum}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/20 shrink-0"
                          style={{ backgroundColor: `#${part.colorRgb}` }}
                        />
                      </div>
                      <p className="text-xs font-medium text-zinc-200 truncate">
                        {part.name}
                      </p>
                      <p className="text-[11px] text-zinc-500 truncate">
                        {part.colorName} • Qté set: {part.quantity}
                      </p>
                    </div>

                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() =>
                            updateMissing(part.partNum, part.colorId, -1)
                          }
                          disabled={part.missingQty === 0}
                          className="w-6 h-6 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span
                          className={`w-6 text-center text-xs font-bold ${
                            isMissing ? "text-red-300" : "text-zinc-500"
                          }`}
                        >
                          {part.missingQty}
                        </span>
                        <button
                          onClick={() =>
                            updateMissing(part.partNum, part.colorId, 1)
                          }
                          disabled={part.missingQty >= part.quantity}
                          className="w-6 h-6 rounded-md bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="text-[9px] text-zinc-500 uppercase">
                        manque
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
