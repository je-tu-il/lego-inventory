"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { imageSrc, LOCAL } from "@/lib/images";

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

  // Dans l'app du téléphone, les images viennent de sa mémoire : chargées quand elles arrivent à l'écran
  const holder = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<{ from: string; src: string } | null>(null);
  const url = list[index];
  useEffect(() => {
    if (!LOCAL || !url || !holder.current) return;
    let gone = false;
    const seen = new IntersectionObserver(
      (e) => {
        if (!e.some((x) => x.isIntersecting)) return;
        seen.disconnect();
        imageSrc(url).then(
          (src) => !gone && (src ? setLocal({ from: url, src }) : setIndex((i) => i + 1)),
          () => !gone && setIndex((i) => i + 1)
        );
      },
      { rootMargin: "300px" }
    );
    seen.observe(holder.current);
    return () => {
      gone = true;
      seen.disconnect();
    };
  }, [url]);

  if (index >= list.length) {
    return <div className={placeholderClassName}>{placeholder ?? "LEGO"}</div>;
  }

  if (LOCAL && local?.from !== url) return <div ref={holder} className={placeholderClassName ?? className} />;

  return (
    <img
      src={LOCAL ? local!.src : url}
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
