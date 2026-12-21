"use client";

import { useEffect, useMemo, useState } from "react";

interface LegoImageProps {
  /** URLs essayées dans l'ordre : on passe à la suivante si une image ne charge pas */
  sources: Array<string | undefined | null>;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  placeholder?: React.ReactNode;
}

export default function LegoImage({
  sources,
  alt,
  className,
  placeholderClassName,
  placeholder,
}: LegoImageProps) {
  const list = useMemo(
    () => Array.from(new Set(sources.filter((s): s is string => !!s))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sources.join("|")]
  );
  const [index, setIndex] = useState(0);

  useEffect(() => setIndex(0), [list]);

  if (index >= list.length) {
    return <div className={placeholderClassName}>{placeholder ?? "LEGO"}</div>;
  }

  return (
    <img
      src={list[index]}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setIndex((i) => i + 1)}
      className={className}
    />
  );
}

/** Sources d'image candidates pour une pièce LEGO */
export function partImageSources(part: {
  imgUrl?: string;
  elementId?: string;
  partNum: string;
  colorId: number;
}): string[] {
  const out: string[] = [];
  if (part.imgUrl) out.push(part.imgUrl);
  if (part.elementId) {
    out.push(`https://cdn.rebrickable.com/media/parts/elements/${part.elementId}.jpg`);
  }
  if (part.colorId >= 0 && part.colorId < 10000) {
    out.push(
      `https://cdn.rebrickable.com/media/parts/ldraw/${part.colorId}/${encodeURIComponent(part.partNum)}.png`
    );
  }
  return out;
}

/** Sources d'image candidates pour un set LEGO */
export function setImageSources(set: { imgUrl?: string; setNum: string }): string[] {
  const out: string[] = [];
  if (set.imgUrl) out.push(set.imgUrl);
  if (/^[\w.]+-\d+$/.test(set.setNum)) {
    out.push(`https://cdn.rebrickable.com/media/sets/${set.setNum.toLowerCase()}.jpg`);
  }
  return out;
}
