"use client";

import { useEffect, useState } from "react";
import { pageSrc } from "@/lib/images";

/** Une page du livret. `waiting` : elle est peut-être encore en préparation, on réessaie. */
export default function PageImage({ num, b, n, alt, className, waiting }: { num: string; b: number; n: number; alt: string; className: string; waiting?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let gone = false;
    let mine: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    setSrc(null);
    pageSrc(num, b, n)
      .catch(() => null)
      .then((s) => {
        mine = s;
        if (gone) free(s);
        else if (s) setSrc(s);
        else if (waiting) timer = setTimeout(() => setRetry((r) => r + 1), 800);
      });
    return () => {
      gone = true;
      clearTimeout(timer);
      free(mine);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [num, b, n, retry]);

  if (!src) return null;
  return (
    <img
      src={retry && !src.startsWith("blob:") ? `${src}&r=${retry}` : src}
      alt={alt}
      className={className}
      draggable={false}
      onError={() => waiting && setTimeout(() => setRetry((r) => r + 1), 800)}
    />
  );
}

const free = (s: string | null) => s?.startsWith("blob:") && URL.revokeObjectURL(s);
