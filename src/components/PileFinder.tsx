"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Crosshair, ImageIcon, Loader2, Minus, RotateCcw, ScanSearch, Sparkles } from "lucide-react";
import PartTile from "@/components/PartTile";
import type { MissingEntry } from "@/components/MissingTab";
import { useLang } from "@/lib/i18n";
import { consumeAiScan, getAiQuota, useMonetization } from "@/lib/monetization";
import {
  api,
  canvasToJpeg,
  createTracker,
  cropToJpeg,
  fileToCanvas,
  fingerprintDiff,
  unzoomBox,
  videoFingerprint,
  videoToCanvas,
  zoomRect,
  type AiUsage,
  type Tracker,
} from "@/lib/client";

interface Match {
  partNum: string;
  colorId: number;
  name: string;
  colorName: string;
  imgUrl?: string;
  confidence: number;
  locationHint: string;
  box?: number[];
  /** confirmée par le 2e passage zoomé */
  checked?: boolean;
  /** vignette zoomée */
  crop?: string;
}

interface PileFinderProps {
  entries: MissingEntry[];
  preselect: string[];
  onFound: (entry: MissingEntry) => void;
}

const MAX_TARGETS = 8;
const PILE_MAX_DIM = 1536; // assez de détails pour de petites pièces, coût maîtrisé
const MAX_REFINE = 8; // pièces vérifiées de près (toutes dans le même appel)
const AUTO_MIN_INTERVAL = 9000; // clé gratuite : 15 appels / minute, 2 max par analyse
const AUTO_MAX_SCANS = 20;
const COLORS = ["#34d399", "#f472b6", "#60a5fa", "#fbbf24", "#a78bfa", "#f87171", "#22d3ee", "#a3e635"];
const ZOOM_KEY = "brickvault_zoom_check";

type Phase = "idle" | "scan" | "refine";

export default function PileFinder({ entries, preselect, onFound }: PileFinderProps) {
  const [lang] = useLang();
  const isEn = lang === "en";
  const mon = useMonetization();
  const quota = getAiQuota(mon);
  const [selected, setSelected] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const busy = phase !== "idle";
  const [photo, setPhoto] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCost, setLastCost] = useState<{ tokens: number; ms: number; calls: number } | null>(null);
  const [totalTokens, setTotalTokens] = useState(0);
  const [zoomCheck, setZoomCheck] = useState(true);

  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  const [videoDims, setVideoDims] = useState<{ w: number; h: number } | null>(null);
  const [auto, setAuto] = useState(false);
  const [autoScans, setAutoScans] = useState(0);
  const lastFp = useRef<Uint8ClampedArray | null>(null);
  const lastScanAt = useRef(0);
  const busyRef = useRef(false);

  // Suivi local des pièces trouvées (gratuit, sans IA)
  const trackers = useRef<(Tracker | null)[]>([]);
  const [liveBoxes, setLiveBoxes] = useState<({ box: number[]; lost: boolean } | null)[]>([]);

  const canLive =
    typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    setZoomCheck(localStorage.getItem(ZOOM_KEY) !== "0");
  }, []);

  useEffect(() => {
    const valid = preselect.filter((k) => entries.some((e) => e.key === k));
    setSelected(valid.length ? valid : entries.slice(0, 6).map((e) => e.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect.join("|")]);

  const targets = entries.filter((e) => selected.includes(e.key));

  function toggle(key: string) {
    setSelected((s) =>
      s.includes(key) ? s.filter((k) => k !== key) : s.length >= MAX_TARGETS ? s : [...s, key]
    );
  }

  const analyze = useCallback(
    async (frame: HTMLCanvasElement, fromLive: boolean) => {
      if (targets.length === 0) {
        setError("Choisissez d'abord les pièces à chercher.");
        return;
      }
      busyRef.current = true;
      setPhase("scan");
      setError(null);
      const img = canvasToJpeg(frame, PILE_MAX_DIM, 0.82);
      setPhoto(img);
      if (!fromLive) setMatches(null);
      const t0 = Date.now();
      let tokens = 0;
      let calls = 0;
      const count = (u?: AiUsage) => {
        calls++;
        tokens += (u?.inputTokens || 0) + (u?.outputTokens || 0);
      };
      try {
        const targetInfo = targets.map((t) => ({
          partNum: t.part.partNum,
          colorId: t.part.colorId,
          name: t.part.name,
          colorName: t.part.colorName,
          imgUrl: t.part.imgUrl,
        }));
        // 1) Recherche sur la photo entière
        const d = await api<{ matches: (Match & { target: number })[]; usage: AiUsage }>("/api/ai/scan-floor", {
          method: "POST",
          json: { imageBase64: img, targets: targetInfo },
        });
        count(d.usage);
        let found: Match[] = d.matches;

        // 2) Vérification zoomée, groupée en un seul appel : cadre précis, élimine les fausses alertes
        found = dedupe(found);
        if (zoomCheck && found.some((m) => m.box)) {
          setPhase("refine");
          const toCheck = found.filter((m) => m.box).slice(0, MAX_REFINE);
          const rects = toCheck.map((m) => zoomRect(m.box!, frame));
          try {
            const r = await api<{ checks: { candidate: number; match: boolean; box?: number[] }[]; usage: AiUsage }>(
              "/api/ai/scan-floor",
              {
                method: "POST",
                json: {
                  crops: toCheck.map((m, i) => ({
                    imageBase64: cropToJpeg(frame, rects[i], 640),
                    target: targetInfo.find((t) => t.partNum === m.partNum && t.colorId === m.colorId),
                  })),
                },
              }
            );
            count(r.usage);
            found = found.flatMap((m) => {
              const i = toCheck.indexOf(m);
              const c = r.checks.find((x) => x.candidate === i);
              if (i < 0 || !c) return [m];
              if (!c.match) return []; // vue de près, ce n'est pas elle
              return [{ ...m, box: c.box ? unzoomBox(c.box, rects[i]) : m.box, checked: true }];
            });
          } catch {
            // vérification impossible (quota, réseau) : on garde la 1re détection, affichée « à confirmer »
          }
        }
        // Vignette de ce que l'IA a vu, à comparer d'un coup d'œil avec la pièce cherchée
        found = found.map((m) => (m.box ? { ...m, crop: cropToJpeg(frame, zoomRect(m.box, frame), 200) } : m));

        found = dedupe(found).sort((a, b) => b.confidence - a.confidence);
        setMatches(found);
        consumeAiScan();
        setLastCost({ tokens, ms: Date.now() - t0, calls });
        setTotalTokens((n) => n + tokens);

        if (found.length > 0) {
          setAuto(false); // on a trouvé : on arrête de dépenser des crédits
          navigator.vibrate?.([60, 40, 60]);
          trackers.current = fromLive
            ? found.map((m) => (m.box ? createTracker(frame, m.box) : null))
            : [];
          setLiveBoxes(trackers.current.map((t) => (t ? { box: t.box, lost: false } : null)));
        } else {
          trackers.current = [];
          setLiveBoxes([]);
        }
      } catch (e) {
        setError((e as Error).message);
        setAuto(false);
      } finally {
        busyRef.current = false;
        setPhase("idle");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected.join("|"), entries, zoomCheck]
  );

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    stopLive();
    await analyze(await fileToCanvas(file), false);
  }

  async function startLive() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      setLive(true);
      setPhoto(null);
      setMatches(null);
      trackers.current = [];
      setLiveBoxes([]);
      requestAnimationFrame(async () => {
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          v.onloadedmetadata = () => setVideoDims({ w: v.videoWidth, h: v.videoHeight });
          await v.play().catch(() => undefined);
        }
      });
    } catch {
      setError("Caméra inaccessible. Autorisez la caméra ou utilisez « Prendre une photo ».");
    }
  }

  function stopLive() {
    setAuto(false);
    setLive(false);
    trackers.current = [];
    setLiveBoxes([]);
    const v = videoRef.current;
    if (v?.srcObject) {
      (v.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      v.srcObject = null;
    }
  }

  useEffect(() => () => stopLive(), []);

  function scanNow() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || busyRef.current) return;
    lastFp.current = videoFingerprint(v);
    lastScanAt.current = Date.now();
    analyze(videoToCanvas(v), true);
  }

  // Mode auto économe : n'analyse que si la vue a changé ET est stable, max 1 analyse / 9 s, arrêt auto
  useEffect(() => {
    if (!auto || !live) return;
    setAutoScans(0);
    let prev: Uint8ClampedArray | null = null;
    const id = setInterval(() => {
      const v = videoRef.current;
      if (!v || busyRef.current) return;
      const fp = videoFingerprint(v);
      const stable = fingerprintDiff(fp, prev) < 6;
      prev = fp;
      const changed = fingerprintDiff(fp, lastFp.current) > 14;
      if (stable && changed && Date.now() - lastScanAt.current > AUTO_MIN_INTERVAL) {
        setAutoScans((n) => {
          if (n + 1 >= AUTO_MAX_SCANS) setAuto(false);
          return n + 1;
        });
        scanNow();
      }
    }, 700);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, live]);

  // Le cadre suit la pièce quand on bouge le téléphone (calcul local, ~11 fois / s)
  useEffect(() => {
    if (!live || liveBoxes.length === 0) return;
    const id = setInterval(() => {
      const v = videoRef.current;
      if (!v || trackers.current.length === 0) return;
      for (const t of trackers.current) t?.update(v);
      setLiveBoxes(trackers.current.map((t) => (t ? { box: t.box, lost: t.lost } : null)));
    }, 90);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, liveBoxes.length > 0]);

  function toggleZoom() {
    setZoomCheck((z) => {
      localStorage.setItem(ZOOM_KEY, z ? "0" : "1");
      return !z;
    });
  }

  function found(m: Match, i: number) {
    const entry = matchEntry(m);
    if (!entry) return;
    onFound(entry);
    setMatches((ms) => ms?.filter((_, j) => j !== i) ?? null);
    trackers.current = trackers.current.filter((_, j) => j !== i);
    setLiveBoxes((b) => b.filter((_, j) => j !== i));
  }

  const matchEntry = (m: Match) => entries.find((e) => e.part.partNum === m.partNum && e.part.colorId === m.colorId);
  const boxedMatches = (matches || []).filter((m) => m.box);

  if (entries.length === 0) {
    return (
      <div className="py-14 text-center text-zinc-500 text-sm">
        {isEn ? "No missing pieces to search for yet." : "Aucune pièce manquante à chercher."}
        <br />
        {isEn ? "Mark missing pieces inside your sets first." : "Marquez d'abord des pièces manquantes dans vos sets."}
      </div>
    );
  }

  const phaseLabel =
    phase === "scan"
      ? isEn
        ? "Scanning…"
        : "Recherche…"
      : phase === "refine"
        ? isEn
          ? "Zoom checking…"
          : "Vérification de près…"
        : "";

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{isEn ? "Find in brick pile" : "Chercher dans un tas"}</h2>
          <p className="text-xs text-zinc-400">
            {isEn
              ? `Pick target pieces (${targets.length}/${MAX_TARGETS}), then take a photo or use live camera.`
              : `Choisissez les pièces à chercher (${targets.length}/${MAX_TARGETS}), puis photographiez ou filmez le tas.`}
          </p>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-amber-300">
          <Sparkles className="w-3 h-3" /> {quota.remaining}/{quota.limit}
        </span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-3 px-3">
        {entries.map((e) => (
          <div key={e.key} className="w-16 shrink-0">
            <PartTile part={e.part} selected={selected.includes(e.key)} onTap={() => toggle(e.key)} />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={handleFile} className="hidden" />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy || targets.length === 0}
          className="py-3.5 rounded-xl bg-amber-400 text-zinc-950 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {busy && !live ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImageIcon className="w-5 h-5" />}
          Prendre une photo
        </button>
        {live ? (
          <button onClick={stopLive} className="py-3.5 rounded-xl bg-zinc-800 text-zinc-100 font-semibold flex items-center justify-center gap-2 cursor-pointer">
            <CameraOff className="w-5 h-5" /> Couper
          </button>
        ) : (
          <button
            onClick={startLive}
            disabled={!canLive || targets.length === 0}
            title={canLive ? "" : "Nécessite l'adresse https:// (voir QR code)"}
            className="py-3.5 rounded-xl bg-zinc-800 text-zinc-100 font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            <Camera className="w-5 h-5" /> Filmer
          </button>
        )}
      </div>
      {!canLive && (
        <p className="text-[11px] text-zinc-500 -mt-2">
          « Filmer » nécessite l&apos;adresse https (bouton QR en haut). La photo marche partout.
        </p>
      )}
      <button onClick={toggleZoom} className="-mt-1 flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
        <span className={`w-8 h-4.5 rounded-full p-0.5 transition ${zoomCheck ? "bg-emerald-500" : "bg-zinc-700"}`}>
          <span className={`block w-3.5 h-3.5 rounded-full bg-white transition ${zoomCheck ? "translate-x-3.5" : ""}`} />
        </span>
        Vérification zoomée (cadre plus précis, moins de fausses alertes)
      </button>

      {live && (
        <div
          className="relative mx-auto rounded-2xl overflow-hidden bg-black"
          style={
            videoDims
              ? {
                  aspectRatio: `${videoDims.w} / ${videoDims.h}`,
                  width: `min(100%, calc(62vh * ${videoDims.w / videoDims.h}))`,
                }
              : { aspectRatio: "16 / 9", width: "100%" }
          }
        >
          <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
          {liveBoxes.map((b, i) => (b ? <Box key={i} box={b.box} index={i} lost={b.lost} /> : null))}
          {liveBoxes.some(Boolean) && liveBoxes.every((b) => !b || b.lost) && (
            <p className="absolute top-2 inset-x-2 text-center text-xs font-semibold bg-black/70 rounded-lg py-1.5">
              Pièce perdue de vue : revenez vers la zone de la photo ci-dessous
            </p>
          )}
          {busy && (
            <div className="absolute top-2 left-2 px-2.5 py-1 rounded-lg bg-black/70 text-xs font-semibold flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" /> {phaseLabel}
            </div>
          )}
          <div className="absolute bottom-0 inset-x-0 p-2 flex gap-2 bg-gradient-to-t from-black/80">
            <button
              onClick={scanNow}
              disabled={busy}
              className="flex-1 py-3 rounded-xl bg-amber-400 text-zinc-950 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : liveBoxes.length ? <RotateCcw className="w-5 h-5" /> : <ScanSearch className="w-5 h-5" />}
              {liveBoxes.length ? "Chercher encore" : "Analyser"}
            </button>
            <button
              onClick={() => setAuto((a) => !a)}
              className={`px-3 rounded-xl text-sm font-semibold cursor-pointer ${auto ? "bg-emerald-500 text-zinc-950" : "bg-zinc-800 text-zinc-200"}`}
            >
              Auto {auto ? `ON (${autoScans}/${AUTO_MAX_SCANS})` : "OFF"}
            </button>
          </div>
        </div>
      )}
      {live && !busy && liveBoxes.length === 0 && (
        <p className="-mt-2 text-[11px] text-zinc-500">
          Tenez le téléphone immobile à 30-40 cm du tas. En Auto, l&apos;analyse part quand l&apos;image est stable.
        </p>
      )}

      {error && <p className="text-sm text-red-300">{error}</p>}

      {photo && (!live || boxedMatches.length > 0) && (
        <div className="relative rounded-2xl overflow-hidden bg-black">
          {live && <p className="absolute top-2 left-2 z-10 text-[10px] font-semibold bg-black/70 rounded px-1.5 py-0.5">Photo analysée</p>}
          <img src={photo} alt="Tas de pièces" className="w-full block" />
          {(matches || []).map((m, i) => (m.box ? <Box key={i} box={m.box} index={i} /> : null))}
          {busy && !live && (
            <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center gap-2">
              <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
              <span className="text-sm font-semibold">{phaseLabel}</span>
            </div>
          )}
        </div>
      )}

      {matches && !busy && (
        <div>
          {matches.length === 0 ? (
            <p className="text-sm text-zinc-400">
              Rien trouvé{live ? " dans cette vue" : " sur cette photo"}. Étalez un peu le tas, approchez-vous et réessayez.
            </p>
          ) : (
            <div className="space-y-2">
              {matches.map((m, i) => {
                const entry = matchEntry(m);
                return (
                  <div
                    key={i}
                    className="flex items-center gap-3 p-2 rounded-xl bg-zinc-900 border"
                    style={{ borderColor: COLORS[i % COLORS.length] + "80" }}
                  >
                    <span
                      className="w-6 h-6 shrink-0 rounded-full text-xs font-extrabold text-zinc-950 flex items-center justify-center"
                      style={{ backgroundColor: COLORS[i % COLORS.length] }}
                    >
                      {i + 1}
                    </span>
                    {entry && (
                      <div className="w-12 shrink-0">
                        <PartTile part={entry.part} />
                      </div>
                    )}
                    {m.crop && <img src={m.crop} alt="Vu sur la photo" className="w-14 h-14 shrink-0 rounded-lg object-cover" />}
                    <p className="flex-1 text-xs text-zinc-300">
                      {m.locationHint || (m.box ? "Voir le cadre sur l'image" : "Position imprécise")}
                      <span className="text-zinc-500">
                        {" "}
                        · {m.checked ? "probable" : "à confirmer"}
                      </span>
                    </p>
                    {entry && (
                      <button
                        onClick={() => found(m, i)}
                        className="px-3 py-2 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" /> Trouvée
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {lastCost && (
            <p className="mt-2 text-[11px] text-zinc-500">
              {lastCost.tokens.toLocaleString("fr-FR")} tokens · {lastCost.calls} appel{lastCost.calls > 1 ? "s" : ""} ·{" "}
              {(lastCost.ms / 1000).toFixed(1)} s · total session {totalTokens.toLocaleString("fr-FR")} tokens
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Cadre coloré autour de la pièce (jamais plus petit que 28 px pour rester visible) */
function Box({ box, index, lost }: { box: number[]; index: number; lost?: boolean }) {
  const color = COLORS[index % COLORS.length];
  const cy = (box[0] + box[2]) / 20;
  const cx = (box[1] + box[3]) / 20;
  const h = (box[2] - box[0]) / 10;
  const w = (box[3] - box[1]) / 10;
  return (
    <div
      className={`absolute pointer-events-none transition-[top,left] duration-100 ${lost ? "opacity-30" : ""}`}
      style={{
        top: `${cy}%`,
        left: `${cx}%`,
        width: `max(28px, ${w}%)`,
        height: `max(28px, ${h}%)`,
        transform: "translate(-50%, -50%)",
      }}
    >
      <div
        className="absolute inset-0 rounded-md border-[3px] shadow-[0_0_0_2px_rgba(0,0,0,0.65)]"
        style={{ borderColor: color }}
      />
      {!lost && (
        <div className="absolute -inset-2 rounded-lg border-2 animate-ping opacity-60" style={{ borderColor: color }} />
      )}
      <span
        className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 rounded text-[11px] font-extrabold text-zinc-950 flex items-center gap-0.5 whitespace-nowrap"
        style={{ backgroundColor: color }}
      >
        <Crosshair className="w-3 h-3" />
        {index + 1}
      </span>
    </div>
  );
}

/** Supprime les doublons (même pièce, cadres qui se chevauchent) */
function dedupe(ms: Match[]): Match[] {
  const out: Match[] = [];
  for (const m of [...ms].sort((a, b) => b.confidence - a.confidence)) {
    const dup = out.some(
      (o) => o.partNum === m.partNum && o.colorId === m.colorId && o.box && m.box && iou(o.box, m.box) > 0.4
    );
    if (!dup) out.push(m);
  }
  return out;
}

function iou(a: number[], b: number[]) {
  const y0 = Math.max(a[0], b[0]);
  const x0 = Math.max(a[1], b[1]);
  const y1 = Math.min(a[2], b[2]);
  const x1 = Math.min(a[3], b[3]);
  const inter = Math.max(0, y1 - y0) * Math.max(0, x1 - x0);
  const area = (r: number[]) => (r[2] - r[0]) * (r[3] - r[1]);
  return inter / (area(a) + area(b) - inter || 1);
}
