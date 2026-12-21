"use client";

import { Minus } from "lucide-react";
import type { LegoPart } from "@/types/lego";
import LegoImage, { partImageSources } from "@/components/LegoImage";

interface PartTileProps {
  part: LegoPart;
  /** Nombre affiché en rouge (pièces manquantes) */
  missing?: number;
  /** Quantité dans le set (affichée discrètement si > 1) */
  quantity?: number;
  showInfo?: boolean;
  highlight?: boolean;
  selected?: boolean;
  onTap?: () => void;
  onMinus?: () => void;
}

/** Tuile de pièce : l'image avant tout, le texte seulement s'il n'y a pas d'image */
export default function PartTile({
  part,
  missing = 0,
  quantity,
  showInfo,
  highlight,
  selected,
  onTap,
  onMinus,
}: PartTileProps) {
  const isMissing = missing > 0;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onTap}
        className={`relative w-full aspect-square rounded-xl bg-white overflow-hidden cursor-pointer select-none transition active:scale-95 ${
          isMissing
            ? "ring-[3px] ring-red-500"
            : selected
              ? "ring-[3px] ring-amber-400"
              : highlight
                ? "ring-[3px] ring-sky-400"
                : "ring-1 ring-zinc-800"
        }`}
        title={`${part.partNum} — ${part.name} (${part.colorName})`}
      >
        <LegoImage
          sources={partImageSources(part)}
          alt={part.name}
          className="w-full h-full object-contain p-1.5"
          placeholderClassName="w-full h-full flex flex-col items-center justify-center p-1.5 text-center bg-zinc-800 text-zinc-200"
          placeholder={
            <>
              <span
                className="w-4 h-4 rounded-full border border-white/30 mb-1"
                style={{ backgroundColor: `#${part.colorRgb}` }}
              />
              <span className="text-[11px] font-mono font-bold text-amber-300">{part.partNum}</span>
              <span className="text-[9px] leading-tight line-clamp-2 text-zinc-300">{part.name}</span>
              <span className="text-[9px] leading-tight text-zinc-400">{part.colorName}</span>
            </>
          }
        />
        {quantity !== undefined && quantity > 1 && (
          <span className="absolute bottom-1 right-1 text-[10px] font-bold px-1 rounded bg-zinc-900/70 text-white">
            x{quantity}
          </span>
        )}
        {isMissing && (
          <span className="absolute top-1 right-1 min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-extrabold flex items-center justify-center shadow">
            {missing}
          </span>
        )}
      </button>
      {isMissing && onMinus && (
        <button
          type="button"
          onClick={onMinus}
          aria-label="Une de moins"
          className="absolute -top-1.5 -left-1.5 w-7 h-7 rounded-full bg-zinc-900 border border-zinc-600 text-white flex items-center justify-center shadow cursor-pointer active:scale-90"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
      )}
      {showInfo && (
        <p className="mt-0.5 text-[9px] leading-tight text-zinc-400 truncate text-center">
          {part.partNum}
          {part.elementId ? ` · ${part.elementId}` : ""}
        </p>
      )}
    </div>
  );
}
