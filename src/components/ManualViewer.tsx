"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Camera, ChevronLeft, ChevronRight, Loader2, Sparkles, X } from "lucide-react";
import type { LegoPart } from "@/types/lego";
import PartTile from "@/components/PartTile";
import { api, canvasToJpeg, fileToCanvas, type FullSet } from "@/lib/client";

interface Item {
  key: string | null;
  el?: string;
  alt?: string[];
  q: number;
  box: number[];
  inv?: 1;
}
interface Page {
  b: number;
  n: number;
  r: number;
  items: Item[];
  wait?: 1;
}
type Manual =
  | { status: "none" }
  | { status: "working"; step: "queue" | "search" | "download" | "analyze"; progress: number; mb?: number }
  | { status: "unavailable"; error: string }
  | { status: "ready"; num: string; booklets: number; progress?: number; pages: Page[] };

interface PageRef {
  b: number;
  n: number;
}
interface Located {
  found: PageRef | null;
  beside: PageRef | null;
  guesses: PageRef[];
  ms: number;
}

interface Props {
  set: FullSet;
  /** Photo du livret papier à retrouver dès l'ouverture */
  photo?: File | null;
  onMissing: (p: LegoPart, delta: number) => void;
  onAddElement: (elementId: string) => void;
  /** « C'est une pièce, pas une page » → identification par l'IA */
  onIdentify: (photo: File) => void;
  onClose: () => void;
}

const lastPage = (setNum: string) => `bv-manual-${setNum}`;

/** Le livret officiel, avec les pièces de chaque page cliquables : un appui = une pièce manquante */
export default function ManualViewer({ set, photo, onMissing, onAddElement, onIdentify, onClose }: Props) {
  const [manual, setManual] = useState<Manual>({ status: "none" });
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [choice, setChoice] = useState<Item | null>(null);
  const [file, setFile] = useState<File | null>(photo ?? null);
  const [locating, setLocating] = useState(false);
  const [located, setLocated] = useState<Located | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const touchX = useRef<number | null>(null);
  const placed = useRef(false);
  const [retry, setRetry] = useState(0);

  const ready = manual.status === "ready" ? manual : null;
  const reading = ready?.progress !== undefined;
  const pages = useMemo(() => ready?.pages ?? [], [ready]);
  const page = pages[pos];
  const complete = !!ready && !reading;
  const byKey = useMemo(() => new Map(set.parts.map((p) => [`${p.partNum}_${p.colorId}`, p])), [set.parts]);

  // Prépare la notice (une seule fois par set), puis suit l'avancement
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const step = async (method: "POST" | "GET") => {
      try {
        const m = await api<Manual>(`/api/manual/${set.id}`, { method });
        if (stop) return;
        setManual(m);
        setError(null);
        if (m.status === "ready" && m.progress !== undefined) timer = setTimeout(() => step("GET"), 1500);
        if (m.status === "ready" && !placed.current) {
          placed.current = true;
          const saved = Number(localStorage.getItem(lastPage(set.setNum)));
          const first = m.pages.findIndex((p) => p.items.some((i) => !i.inv));
          setPos(saved > 0 && saved < m.pages.length ? saved : Math.max(0, first));
        } else if (m.status === "working") timer = setTimeout(() => step("GET"), 1000);
      } catch (e) {
        if (stop) return;
        setError((e as Error).message);
        timer = setTimeout(() => step("GET"), 3000);
      }
    };
    step("POST");
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [set.id, set.setNum]);

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(pages.length - 1, i));
      setPos(next);
      setMessage(null);
      localStorage.setItem(lastPage(set.setNum), String(next));
    },
    [pages.length, set.setNum]
  );
  const open = useCallback(
    (r: PageRef) => {
      const i = pages.findIndex((p) => p.b === r.b && p.n === r.n);
      if (i >= 0) go(i);
    },
    [pages, go]
  );

  // Photo du livret papier → bonne page
  useEffect(() => {
    if (!complete || !file) return;
    let stop = false;
    setLocating(true);
    setLocated(null);
    (async () => {
      try {
        const imageBase64 = canvasToJpeg(await fileToCanvas(file, 1600), 1600, 0.85);
        const d = await api<Located>(`/api/manual/${set.id}/locate`, { method: "POST", json: { imageBase64 } });
        if (stop) return;
        if (d.found) {
          open(d.found);
          setFile(null);
          setLocated(d.beside ? d : null);
          setMessage(`Page ${d.found.n} reconnue. Touchez la pièce qui manque.`);
        } else setLocated(d);
      } catch (e) {
        if (!stop) {
          setMessage((e as Error).message);
          setFile(null);
        }
      } finally {
        if (!stop) setLocating(false);
      }
    })();
    return () => {
      stop = true;
    };
  }, [complete, file, set.id, open]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return;
      if (e.key === "ArrowRight") go(pos + 1);
      if (e.key === "ArrowLeft") go(pos - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, pos]);

  const src = (p?: Page) => (p && ready ? `/api/manual/${ready.num}/page?b=${p.b}&n=${p.n}` : undefined);

  function tap(it: Item) {
    const part = it.key ? byKey.get(it.key) : null;
    if (part) onMissing(part, +1);
    else if (it.alt?.length) setChoice(it);
    else if (it.el) onAddElement(it.el);
  }

  // Une même pièce peut apparaître plusieurs fois sur la page : une seule grande vignette
  const tiles = useMemo(() => {
    const seen = new Map<string, { it: Item; q: number }>();
    page?.items.forEach((it, i) => {
      const k = it.key ?? it.el ?? `?${i}`;
      const s = seen.get(k);
      if (s) s.q += it.q;
      else seen.set(k, { it, q: it.q });
    });
    return [...seen.values()];
  }, [page]);

  const notFound = file && located && !located.found && !locating;

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col">
      <header className="shrink-0 flex items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 border-b border-zinc-800">
        <button onClick={onClose} aria-label="Fermer le livret" className="p-2 -ml-1 rounded-xl text-zinc-200 cursor-pointer">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-[15px] leading-tight truncate">Livret · {set.name}</h2>
          <p className="text-xs text-zinc-400" role="status">
            {reading ? `Repérage des pièces : ${Math.round((ready?.progress ?? 0) * 100)} %` : "Touchez une pièce : −1"}
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) setFile(f);
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={!complete || locating}
          className="h-10 px-3 rounded-xl bg-purple-600 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Camera className="w-4 h-4" /> Livret papier
        </button>
      </header>

      <main
        className="flex-1 overflow-y-auto"
        onTouchStart={(e) => (touchX.current = e.touches.length === 1 ? e.touches[0].clientX : null)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (Math.abs(dx) > 70 && (window.visualViewport?.scale ?? 1) < 1.05) go(pos + (dx < 0 ? 1 : -1));
        }}
      >
        {error && <p className="p-4 text-sm text-red-300">{error}</p>}
        {manual.status !== "ready" && <Preparing manual={manual} manualUrl={set.manualUrl} waitingPhoto={!!file} />}
        {manual.status === "unavailable" && file && (
          <div className="px-6">
            <IdentifyButton onClick={() => onIdentify(file)} />
          </div>
        )}

        {reading && file && (
          <p className="px-4 py-2.5 text-sm text-center bg-purple-600/20 text-purple-200">Votre photo sera cherchée dès que tout le livret est lu. Vous pouvez déjà le feuilleter.</p>
        )}
        {locating && (
          <div className="flex items-center justify-center gap-2 py-3 text-sm text-purple-200 bg-purple-600/20">
            <Loader2 className="w-4 h-4 animate-spin" /> Recherche de la page…
          </div>
        )}
        {message && <p className="px-4 py-2.5 text-sm text-center bg-emerald-500/15 text-emerald-200">{message}</p>}
        {located?.found && located.beside && page && (
          <div className="flex justify-center gap-2 p-2">
            {[located.found, located.beside]
              .sort((a, b) => a.n - b.n)
              .map((r) => (
                <button
                  key={r.n}
                  onClick={() => open(r)}
                  className={`px-3 py-1.5 rounded-full text-xs cursor-pointer ${page.n === r.n ? "bg-zinc-100 text-zinc-900 font-semibold" : "bg-zinc-800 text-zinc-300"}`}
                >
                  Page {r.n}
                </button>
              ))}
          </div>
        )}

        {notFound && ready ? (
          <div className="p-4 space-y-4">
            <p className="font-semibold">
              {located.guesses.length ? "C'est une de ces pages ?" : "Page non reconnue."}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {located.guesses.map((r) => (
                <button key={`${r.b}-${r.n}`} onClick={() => { open(r); setFile(null); setLocated(null); }} className="rounded-xl overflow-hidden bg-white cursor-pointer">
                  <img src={`/api/manual/${ready.num}/page?b=${r.b}&n=${r.n}`} alt={`Page ${r.n}`} className="w-full" />
                  <span className="block py-1 text-xs font-semibold text-zinc-900">Page {r.n}</span>
                </button>
              ))}
            </div>
            <p className="text-sm text-zinc-400">
              Sinon, reprenez la photo avec la page entière, bien à plat, ou tapez son numéro en bas de l&apos;écran.
            </p>
            <IdentifyButton onClick={() => onIdentify(file)} />
          </div>
        ) : (
          page && (
            <>
              <div className="relative w-full bg-white mx-auto" style={{ aspectRatio: page.r, maxWidth: `calc(62vh * ${page.r})` }}>
                {reading && <Loader2 className="absolute inset-0 m-auto w-8 h-8 animate-spin text-zinc-400" aria-label="Page en préparation" />}
                <img
                  key={`${src(page)}${retry}`}
                  src={`${src(page)}${retry ? `&r=${retry}` : ""}`}
                  alt={`Page ${page.n}`}
                  className="absolute inset-0 w-full h-full"
                  draggable={false}
                  onError={() => reading && setTimeout(() => setRetry((r) => r + 1), 800)}
                />
                {page.items.map((it, i) => {
                  const part = it.key ? byKey.get(it.key) : undefined;
                  const m = part?.missingQty ?? 0;
                  const [x0, y0, x1, y1] = it.box;
                  return (
                    <button
                      key={i}
                      onClick={() => tap(it)}
                      aria-label={part ? `Marquer manquante : ${part.name}` : "Pièce"}
                      className={`absolute rounded cursor-pointer border-2 ${m ? "border-red-500 bg-red-500/20" : "border-amber-500/70 active:bg-amber-400/40"}`}
                      style={{ left: `${x0 * 100 - 0.6}%`, top: `${y0 * 100 - 0.8}%`, width: `${(x1 - x0) * 100 + 1.2}%`, height: `${(y1 - y0) * 100 + 1.6}%` }}
                    >
                      {m > 0 && (
                        <span className="absolute -top-2 -right-2 px-1 rounded-full bg-red-600 text-white text-[10px] font-extrabold leading-4">−{m}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {tiles.length > 0 ? (
                <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-3 p-3">
                  {tiles.map(({ it, q }, i) => {
                    const part = it.key ? byKey.get(it.key) : undefined;
                    return part ? (
                      <PartTile key={i} part={part} missing={part.missingQty} quantity={q} onTap={() => tap(it)} onMinus={() => onMissing(part, -1)} />
                    ) : (
                      <button key={i} onClick={() => tap(it)} className="aspect-square rounded-xl bg-zinc-800 text-xs text-zinc-300 p-1 cursor-pointer">
                        {it.alt?.length ? "À choisir" : it.el ?? "?"}
                        <span className="block text-zinc-500">x{q}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-zinc-400">
                  {page.wait ? "Les pièces de cette page arrivent…" : "Pas de liste de pièces sur cette page."}
                </p>
              )}
            </>
          )
        )}
      </main>

      {ready && page && (
        <footer className="shrink-0 flex items-center justify-between gap-2 border-t border-zinc-800 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <button onClick={() => go(pos - 1)} disabled={pos === 0} aria-label="Page précédente" className="h-12 w-16 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer disabled:opacity-30">
            <ChevronLeft className="w-6 h-6" />
          </button>
          <PageInput
            page={page}
            booklets={ready.booklets}
            max={pages.filter((p) => p.b === page.b).length}
            onGo={(b, n) => {
              open({ b, n });
              setFile(null);
              setLocated(null);
            }}
          />
          <button onClick={() => go(pos + 1)} disabled={pos >= pages.length - 1} aria-label="Page suivante" className="h-12 w-16 rounded-xl bg-zinc-800 flex items-center justify-center cursor-pointer disabled:opacity-30">
            <ChevronRight className="w-6 h-6" />
          </button>
          {/* page suivante chargée d'avance */}
          {pages[pos + 1] && <img src={src(pages[pos + 1])} alt="" className="hidden" />}
        </footer>
      )}

      {choice && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center" onClick={() => setChoice(null)}>
          <div className="w-full sm:max-w-md bg-zinc-900 rounded-t-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="font-bold">C&apos;est laquelle ?</p>
              <button onClick={() => setChoice(null)} aria-label="Fermer" className="p-2 rounded-xl bg-zinc-800 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2.5">
              {choice.alt!.map((k) => {
                const part = byKey.get(k);
                return part ? (
                  <PartTile key={k} part={part} missing={part.missingQty} onTap={() => { onMissing(part, +1); setChoice(null); }} />
                ) : null;
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function IdentifyButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full py-3 rounded-xl bg-purple-600 text-white font-semibold flex items-center justify-center gap-2 cursor-pointer">
      <Sparkles className="w-4 h-4" /> C&apos;est une pièce : demander à l&apos;IA
    </button>
  );
}

function PageInput({ page, booklets, max, onGo }: { page: Page; booklets: number; max: number; onGo: (b: number, n: number) => void }) {
  const [v, setV] = useState(String(page.n));
  useEffect(() => setV(String(page.n)), [page]);
  return (
    <form
      className="flex items-center gap-1.5 text-sm text-zinc-300"
      onSubmit={(e) => {
        e.preventDefault();
        const n = parseInt(v);
        if (n >= 1 && n <= max) onGo(page.b, n);
        else setV(String(page.n));
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      {booklets > 1 && (
        <select
          value={page.b}
          onChange={(e) => onGo(Number(e.target.value), 1)}
          aria-label="Livret"
          className="h-10 rounded-lg bg-zinc-900 border border-zinc-700 px-1.5"
        >
          {Array.from({ length: booklets }, (_, i) => (
            <option key={i} value={i}>
              Livret {i + 1}
            </option>
          ))}
        </select>
      )}
      <span>p.</span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value.replace(/\D/g, ""))}
        onFocus={(e) => e.target.select()}
        inputMode="numeric"
        enterKeyHint="go"
        aria-label="Numéro de page"
        className="w-14 h-10 text-center text-base rounded-lg bg-zinc-900 border border-zinc-700"
      />
      <span className="text-zinc-500">/ {max}</span>
    </form>
  );
}

function Preparing({ manual, manualUrl, waitingPhoto }: { manual: Manual; manualUrl: string; waitingPhoto: boolean }) {
  if (manual.status === "unavailable")
    return (
      <div className="px-6 py-10 text-center text-sm text-zinc-300 space-y-3">
        <p>{manual.error}</p>
        {manualUrl && (
          <a href={manualUrl} target="_blank" rel="noopener noreferrer" className="inline-block underline text-sky-300">
            Chercher sur lego.com
          </a>
        )}
      </div>
    );
  const w = manual.status === "working" ? manual : null;
  const label = !w
    ? "Ouverture du livret…"
    : w.step === "download"
      ? `Téléchargement de la notice LEGO${w.mb ? ` (${w.mb} Mo)` : ""}…`
      : w.step === "analyze"
        ? "Repérage des pièces sur chaque page…"
        : w.step === "queue"
          ? "En attente d'une autre notice…"
          : "Recherche de la notice sur lego.com…";
  const pct = Math.round((w?.progress ?? 0) * 100);
  return (
    <div className="px-8 py-16 text-center space-y-4">
      <Loader2 className="w-7 h-7 animate-spin mx-auto text-amber-400" />
      <p className="text-sm">{label}</p>
      {w && (w.step === "download" || w.step === "analyze") && (
        <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
          <div className="h-full bg-amber-400 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      {w && (
        <p className="text-xs text-zinc-500">
          Une seule fois par set, sans IA.{waitingPhoto ? " Votre photo sera analysée juste après." : ""}
        </p>
      )}
    </div>
  );
}
