"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, BookOpen, Camera, CheckCircle2, Info, Loader2, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import type { LegoPart } from "@/types/lego";
import ManualViewer from "@/components/ManualViewer";
import PartTile from "@/components/PartTile";
import { api, fileToJpeg, formatUsage, partMatches, setStatus, type AiUsage, type FullSet } from "@/lib/client";

interface SetViewProps {
  setId: string;
  rev: number;
  ownerName?: string;
  meId: string;
  nameOf: (profileId: string) => string;
  onClose: () => void;
  onChanged: () => void;
}

type Candidate = LegoPart & { confidence: number; inSet: boolean };

const PAGE = 120;

export default function SetView({ setId, rev, ownerName, meId, nameOf, onClose, onChanged }: SetViewProps) {
  const [set, setSet] = useState<FullSet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  // IA
  const fileRef = useRef<HTMLInputElement>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPhoto, setAiPhoto] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsage | null>(null);

  // Livret officiel (et photo du livret papier à y retrouver)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualPhoto, setManualPhoto] = useState<File | null>(null);

  const pendingRef = useRef(0);

  // Charge le set (et le recharge quand un autre appareil le modifie)
  useEffect(() => {
    if (pendingRef.current > 0) return;
    let cancelled = false;
    api<{ set: FullSet }>(`/api/store/sets/${setId}`)
      .then((d) => !cancelled && setSet(d.set))
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [setId, rev]);

  useEffect(() => setLimit(PAGE), [query, onlyMissing]);

  const filtered = useMemo(() => {
    if (!set) return [];
    return set.parts.filter((p) => (!onlyMissing || p.missingQty > 0) && partMatches(p, query));
  }, [set, query, onlyMissing]);

  const totalMissing = set?.parts.reduce((a, p) => a + p.missingQty, 0) ?? 0;

  function patchLocal(partNum: string, colorId: number, fn: (p: LegoPart) => LegoPart) {
    setSet((s) =>
      s ? { ...s, parts: s.parts.map((p) => (p.partNum === partNum && p.colorId === colorId ? fn(p) : p)) } : s
    );
  }

  async function changeMissing(p: LegoPart, delta: number) {
    const next = Math.max(0, Math.min(p.quantity, p.missingQty + delta));
    if (next === p.missingQty) {
      if (delta > 0) setNotice(`Déjà ${p.quantity}/${p.quantity} manquantes pour cette pièce.`);
      return;
    }
    navigator.vibrate?.(15);
    patchLocal(p.partNum, p.colorId, (x) => ({ ...x, missingQty: next }));
    pendingRef.current++;
    try {
      const d = await api<{ part: LegoPart }>(`/api/store/sets/${setId}/parts`, {
        method: "POST",
        json: { partNum: p.partNum, colorId: p.colorId, delta },
      });
      patchLocal(p.partNum, p.colorId, () => d.part);
    } catch (e) {
      patchLocal(p.partNum, p.colorId, (x) => ({ ...x, missingQty: p.missingQty }));
      setNotice((e as Error).message);
    } finally {
      pendingRef.current--;
      onChanged();
    }
  }

  async function addByRef(ref: string, color?: string) {
    setAdding(true);
    try {
      const d = await api<{ part: LegoPart; found: boolean }>(`/api/store/sets/${setId}/parts`, {
        method: "POST",
        json: { add: ref, color },
      });
      const fresh = await api<{ set: FullSet }>(`/api/store/sets/${setId}`);
      setSet(fresh.set);
      setQuery("");
      setOnlyMissing(false);
      setHighlight(`${d.part.partNum}_${d.part.colorId}`);
      setNotice(
        d.found
          ? `Ajoutée comme manquante : ${d.part.name} (${d.part.colorName})`
          : `Référence « ${ref} » inconnue du catalogue : ajoutée telle quelle.`
      );
      onChanged();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setAdding(false);
    }
  }

  function handlePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    if (set?.source === "custom") return void identify(file);
    // D'abord sans IA : c'est le plus souvent une page du livret
    setManualPhoto(file);
    setManualOpen(true);
  }

  async function identify(file: File) {
    setAiBusy(true);
    setAiError(null);
    setCandidates(null);
    setAiUsage(null);
    try {
      const img = await fileToJpeg(file, 640, 0.82);
      setAiPhoto(img);
      const d = await api<{ candidates: Candidate[]; usage: AiUsage }>("/api/ai/identify-part", {
        method: "POST",
        json: { imageBase64: img, setId },
      });
      setCandidates(d.candidates);
      setAiUsage(d.usage);
    } catch (err) {
      setAiError((err as Error).message);
    } finally {
      setAiBusy(false);
    }
  }

  async function pickCandidate(c: Candidate) {
    closeAi();
    if (c.inSet) {
      const p = set?.parts.find((x) => x.partNum === c.partNum && x.colorId === c.colorId);
      if (p) {
        setHighlight(`${p.partNum}_${p.colorId}`);
        setQuery("");
        setOnlyMissing(false);
        await changeMissing(p, +1);
        setNotice(`+1 manquante : ${p.name} (${p.colorName})`);
      }
    } else {
      await addByRef(c.partNum, c.colorName);
    }
  }

  function closeAi() {
    setAiPhoto(null);
    setCandidates(null);
    setAiError(null);
  }

  // ---- Vérification du set (complet / il manque des pièces)
  const [checking, setChecking] = useState(false);
  async function setCheck(check: "complete" | "incomplete" | null) {
    if (!set) return;
    let clearMissing = false;
    if (check === "complete" && totalMissing > 0) {
      if (!confirm(`Il reste ${totalMissing} pièce${totalMissing > 1 ? "s" : ""} marquée${totalMissing > 1 ? "s" : ""} manquante${totalMissing > 1 ? "s" : ""}. Les considérer comme retrouvées ?`)) return;
      clearMissing = true;
    }
    setChecking(true);
    pendingRef.current++;
    try {
      const d = await api<{ check: FullSet["check"] | null }>(`/api/store/sets/${setId}`, {
        method: "PATCH",
        json: { check, by: meId, clearMissing },
      });
      setSet((s) =>
        s
          ? {
              ...s,
              check: d.check ?? undefined,
              parts: clearMissing ? s.parts.map((p) => ({ ...p, missingQty: 0 })) : s.parts,
            }
          : s
      );
      navigator.vibrate?.(30);
      if (check === "incomplete" && totalMissing === 0) {
        setNotice("Touchez maintenant les pièces qui manquent.");
      }
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      pendingRef.current--;
      setChecking(false);
      onChanged();
    }
  }

  async function handleDelete() {
    if (!set || !confirm(`Supprimer « ${set.name} » de la collection ?`)) return;
    await api(`/api/store/sets/${setId}`, { method: "DELETE" });
    onChanged();
    onClose();
  }

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  const looksLikeRef = /^[0-9][0-9a-z]{2,9}$/i.test(query.trim());

  return (
    <div className="fixed inset-0 z-40 bg-zinc-950 flex flex-col">
      {/* En-tête */}
      <header className="shrink-0 bg-zinc-950/95 backdrop-blur border-b border-zinc-800 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <div className="flex items-center gap-2">
          <button onClick={onClose} aria-label="Retour" className="p-2 -ml-1 rounded-xl text-zinc-200 cursor-pointer">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="font-bold text-[15px] leading-tight truncate">{set?.name || "…"}</h2>
            <p className="text-[11px] text-zinc-400 truncate">
              {set?.setNum}
              {ownerName ? ` · ${ownerName}` : ""}
              {totalMissing > 0 && <span className="text-red-400 font-semibold"> · {totalMissing} manquante{totalMissing > 1 ? "s" : ""}</span>}
            </p>
          </div>
          <button onClick={handleDelete} aria-label="Supprimer le set" className="p-2 rounded-xl text-zinc-500 cursor-pointer">
            <Trash2 className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-2 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              inputMode="search"
              placeholder="Réf. ou n° du magazine (ex: 6170278)"
              className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-base focus:outline-none focus:border-amber-400"
            />
            {query && (
              <button onClick={() => setQuery("")} aria-label="Effacer" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={handlePhoto} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={aiBusy}
            aria-label="Photo du livret ou d'une pièce"
            className="shrink-0 h-11 w-11 rounded-xl bg-purple-600 text-white flex items-center justify-center cursor-pointer disabled:opacity-60"
          >
            {aiBusy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
          </button>
        </div>

        {set && set.source !== "custom" && (
          <button
            onClick={() => {
              setManualPhoto(null);
              setManualOpen(true);
            }}
            className="mt-2 w-full py-2.5 rounded-xl bg-amber-400 text-zinc-950 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <BookOpen className="w-4 h-4" /> Ouvrir le livret
          </button>
        )}

        <div className="mt-2 flex items-center gap-2 text-xs">
          <button
            onClick={() => setOnlyMissing(false)}
            className={`px-3 py-1.5 rounded-full cursor-pointer ${!onlyMissing ? "bg-zinc-100 text-zinc-900 font-semibold" : "bg-zinc-900 text-zinc-400"}`}
          >
            Toutes ({set?.parts.length ?? 0})
          </button>
          <button
            onClick={() => setOnlyMissing(true)}
            className={`px-3 py-1.5 rounded-full cursor-pointer ${onlyMissing ? "bg-red-600 text-white font-semibold" : "bg-zinc-900 text-zinc-400"}`}
          >
            Manquantes ({totalMissing})
          </button>
          <button
            onClick={() => setShowInfo((v) => !v)}
            aria-label="Afficher les références"
            className={`ml-auto p-1.5 rounded-full cursor-pointer ${showInfo ? "bg-amber-400 text-zinc-900" : "bg-zinc-900 text-zinc-400"}`}
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Grille des pièces */}
      <main className="flex-1 overflow-y-auto px-3 pt-3 pb-4">
        {error && <p className="text-sm text-red-300">{error}</p>}
        {!set && !error && (
          <div className="flex justify-center py-16 text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        )}
        {set && !onlyMissing && !query && (
          <p className="text-[11px] text-zinc-500 mb-2">Touchez une pièce pour la marquer manquante.</p>
        )}

        {set && filtered.length === 0 && (
          <div className="text-center py-10 text-zinc-400 text-sm space-y-3">
            <p>{query ? `Aucune pièce « ${query} » dans ce set.` : onlyMissing ? "Aucune pièce manquante 🎉" : "Aucune pièce."}</p>
            {looksLikeRef && (
              <button
                onClick={() => addByRef(query.trim())}
                disabled={adding}
                className="px-4 py-2.5 rounded-xl bg-amber-400 text-zinc-950 font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                {adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Ajouter « {query.trim()} » comme manquante
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2.5">
          {filtered.slice(0, limit).map((p) => (
            <PartTile
              key={`${p.partNum}_${p.colorId}`}
              part={p}
              missing={p.missingQty}
              quantity={p.quantity}
              showInfo={showInfo}
              highlight={highlight === `${p.partNum}_${p.colorId}`}
              onTap={() => changeMissing(p, +1)}
              onMinus={() => changeMissing(p, -1)}
            />
          ))}
        </div>
        {filtered.length > limit && (
          <button
            onClick={() => setLimit((l) => l + PAGE * 2)}
            className="mt-4 w-full py-3 rounded-xl bg-zinc-900 text-zinc-300 text-sm cursor-pointer"
          >
            Afficher plus ({filtered.length - limit} restantes)
          </button>
        )}
      </main>

      {/* Barre de vérification */}
      {set && (
        <footer className="shrink-0 border-t border-zinc-800 bg-zinc-950 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <CheckBar
            status={setStatus(set)}
            missing={totalMissing}
            who={set.check ? nameOf(set.check.by) : ""}
            at={set.check?.at}
            busy={checking}
            onCheck={setCheck}
          />
        </footer>
      )}

      {manualOpen && set && (
        <ManualViewer
          set={set}
          photo={manualPhoto}
          onMissing={changeMissing}
          onAddElement={(el) => addByRef(el)}
          onIdentify={(f) => {
            setManualOpen(false);
            identify(f);
          }}
          onClose={() => setManualOpen(false)}
        />
      )}

      {notice && (
        <div className="fixed left-3 right-3 bottom-[max(5rem,env(safe-area-inset-bottom))] z-[60] px-4 py-3 rounded-xl bg-zinc-800 text-sm text-zinc-100 shadow-lg border border-zinc-700">
          {notice}
        </div>
      )}

      {/* Résultat IA */}
      {(aiPhoto || aiError) && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center" onClick={closeAi}>
          <div
            className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-zinc-900 rounded-t-3xl sm:rounded-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-zinc-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              {aiPhoto && <img src={aiPhoto} alt="Photo" className="w-16 h-16 rounded-xl object-cover" />}
              <div className="flex-1 min-w-0">
                <p className="font-bold">{aiBusy ? "Analyse…" : candidates?.length ? "C'est laquelle ?" : "Résultat"}</p>
                {aiUsage && <p className="text-[11px] text-zinc-500">{formatUsage(aiUsage)}</p>}
              </div>
              <button onClick={closeAi} aria-label="Fermer" className="p-2 rounded-xl bg-zinc-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {aiBusy && (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
              </div>
            )}
            {aiError && <p className="mt-3 text-sm text-red-300">{aiError}</p>}
            {candidates && candidates.length === 0 && (
              <p className="mt-3 text-sm text-zinc-400">Pièce non reconnue. Reprenez la photo de plus près, sur un fond uni.</p>
            )}
            {candidates && candidates.length > 0 && (
              <>
                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  {candidates.map((c) => (
                    <div key={`${c.partNum}_${c.colorId}`}>
                      <PartTile part={c} onTap={() => pickCandidate(c)} />
                      <p className="mt-1 text-[10px] text-center text-zinc-400 leading-tight">
                        {c.confidence > 0 && `${Math.round(c.confidence * 100)}%`}{!c.inSet && " · hors set"}
                      </p>
                    </div>
                  ))}
                </div>
                {candidates.every((c) => !c.confidence) && <p className="mt-3 text-sm text-zinc-400">Triées par couleur, sans IA.</p>}
                <p className="mt-3 text-[11px] text-zinc-500">Touchez la bonne pièce pour l&apos;ajouter aux manquantes (+1).</p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CheckBar({
  status,
  missing,
  who,
  at,
  busy,
  onCheck,
}: {
  status: "todo" | "complete" | "incomplete";
  missing: number;
  who: string;
  at?: string;
  busy: boolean;
  onCheck: (c: "complete" | "incomplete" | null) => void;
}) {
  const when = at ? new Date(at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "";
  if (status === "todo") {
    return (
      <div>
        <p className="text-[11px] text-zinc-400 mb-1.5">Set pas encore vérifié. Une fois vérifié :</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => onCheck("complete")}
            disabled={busy}
            className="py-3 rounded-xl bg-emerald-500 text-zinc-950 font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4.5 h-4.5" /> Il est complet
          </button>
          <button
            onClick={() => onCheck("incomplete")}
            disabled={busy}
            className="py-3 rounded-xl bg-red-600 text-white font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <AlertTriangle className="w-4.5 h-4.5" /> Il en manque
          </button>
        </div>
      </div>
    );
  }
  const complete = status === "complete";
  return (
    <div
      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl ${
        complete ? "bg-emerald-500/15 text-emerald-300" : "bg-red-600/15 text-red-300"
      }`}
    >
      {complete ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold leading-tight">
          {complete
            ? "Vérifié : complet"
            : missing > 0
              ? `Vérifié : ${missing} pièce${missing > 1 ? "s" : ""} manquante${missing > 1 ? "s" : ""}`
              : "Vérifié : il manque des pièces"}
        </p>
        <p className="text-[11px] opacity-70 truncate">
          {complete ? "" : missing === 0 ? "Touchez les pièces qui manquent · " : ""}
          par {who} · {when}
        </p>
      </div>
      <button
        onClick={() => onCheck(null)}
        disabled={busy}
        aria-label="Annuler la vérification"
        title="Annuler la vérification"
        className="p-2 rounded-lg bg-black/20 cursor-pointer"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
      </button>
    </div>
  );
}
