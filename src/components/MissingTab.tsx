"use client";

import { useMemo, useState } from "react";
import { Minus, ScanSearch, Search, X } from "lucide-react";
import type { LegoPart } from "@/types/lego";
import PartTile from "@/components/PartTile";
import LegoImage, { partImageSources } from "@/components/LegoImage";
import { partMatches } from "@/lib/client";

export interface MissingEntry {
  key: string;
  part: LegoPart;
  total: number;
  sources: Array<{ setId: string; setName: string; setNum: string; ownerName: string; missingQty: number }>;
}

interface MissingTabProps {
  entries: MissingEntry[];
  onFound: (entry: MissingEntry) => void;
  onSearchInPile: (entry: MissingEntry) => void;
  onOpenSet: (setId: string) => void;
}

export default function MissingTab({ entries, onFound, onSearchInPile, onOpenSet }: MissingTabProps) {
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);

  const filtered = useMemo(() => entries.filter((e) => partMatches(e.part, query)), [entries, query]);
  const open = entries.find((e) => e.key === openKey) || null;
  const total = entries.reduce((a, e) => a + e.total, 0);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <h2 className="text-lg font-bold">Pièces manquantes</h2>
        <span className="text-xs text-zinc-400">
          {total} pièce{total > 1 ? "s" : ""} · {entries.length} réf.
        </span>
      </div>

      {entries.length > 8 && (
        <div className="relative mb-3">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Réf., n° d'élément, couleur…"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 text-base focus:outline-none focus:border-amber-400"
          />
        </div>
      )}

      {entries.length === 0 ? (
        <div className="py-14 text-center text-zinc-500 text-sm">
          Aucune pièce manquante.
          <br />
          Ouvrez un set et touchez les pièces qui manquent.
        </div>
      ) : (
        <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-2.5">
          {filtered.map((e) => (
            <PartTile key={e.key} part={e.part} missing={e.total} onTap={() => setOpenKey(e.key)} />
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center" onClick={() => setOpenKey(null)}>
          <div
            className="w-full sm:max-w-md bg-zinc-900 rounded-t-3xl sm:rounded-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-zinc-800"
            onClick={(ev) => ev.stopPropagation()}
          >
            <div className="flex gap-3">
              <LegoImage
                sources={partImageSources(open.part)}
                alt={open.part.name}
                className="w-24 h-24 rounded-2xl bg-white object-contain p-2 shrink-0"
                placeholderClassName="w-24 h-24 rounded-2xl bg-zinc-800 shrink-0 flex items-center justify-center font-mono text-amber-300"
                placeholder={open.part.partNum}
              />
              <div className="min-w-0 flex-1">
                <p className="font-bold leading-tight">{open.part.name}</p>
                <p className="text-xs text-zinc-400 mt-1">
                  {open.part.colorName} · réf. {open.part.partNum}
                  {open.part.elementId ? ` · élément ${open.part.elementId}` : ""}
                </p>
                <p className="text-sm font-extrabold text-red-400 mt-1">Il en manque {open.total}</p>
              </div>
              <button onClick={() => setOpenKey(null)} aria-label="Fermer" className="self-start p-2 rounded-xl bg-zinc-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {open.sources.map((s) => (
                <button
                  key={s.setId}
                  onClick={() => {
                    setOpenKey(null);
                    onOpenSet(s.setId);
                  }}
                  className="text-[11px] px-2 py-1 rounded-lg bg-zinc-800 text-zinc-300 cursor-pointer"
                >
                  {s.setName} · {s.ownerName} (x{s.missingQty})
                </button>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  onFound(open);
                  if (open.total <= 1) setOpenKey(null);
                }}
                className="py-3 rounded-xl bg-emerald-500 text-zinc-950 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Minus className="w-4 h-4" /> Trouvée
              </button>
              <button
                onClick={() => {
                  setOpenKey(null);
                  onSearchInPile(open);
                }}
                className="py-3 rounded-xl bg-zinc-800 text-zinc-100 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ScanSearch className="w-4 h-4" /> Chercher dans un tas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
