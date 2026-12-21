"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ImageIcon, Loader2, Minus, ScanSearch } from "lucide-react";
import PartTile from "@/components/PartTile";
import type { MissingEntry } from "@/components/MissingTab";
import {
  api,
  fileToJpeg,
  fingerprintDiff,
  formatUsage,
  videoFingerprint,
  videoToJpeg,
  type AiUsage,
} from "@/lib/client";

interface Match {
  partNum: string;
  colorId: number;
  name: string;
  colorName: string;
  confidence: number;
  locationHint: string;
  box?: number[];
}

interface PileFinderProps {
  entries: MissingEntry[];
  preselect: string[];
  onFound: (entry: MissingEntry) => void;
}

const MAX_TARGETS = 8;
const PILE_MAX_DIM = 1536; // assez de détails pour de petites pièces, coût maîtrisé
const AUTO_MIN_INTERVAL = 6000;
const AUTO_MAX_SCANS = 20;

export default function PileFinder({ entries, preselect, onFound }: PileFinderProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [usage, setUsage] = useState<AiUsage | null>(null);
  const [totalTokens, setTotalTokens] = useState(0);

  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  const [auto, setAuto] = useState(false);
  const [autoScans, setAutoScans] = useState(0);
  const lastFp = useRef<Uint8ClampedArray | null>(null);
  const lastScanAt = useRef(0);
  const busyRef = useRef(false);

  const canLive =
    typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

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
    async (img: string) => {
      if (targets.length === 0) {
        setError("Choisissez d'abord les pièces à chercher.");
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setError(null);
      setPhoto(img);
      try {
        const d = await api<{ matches: Match[]; usage: AiUsage }>("/api/ai/scan-floor", {
          method: "POST",
          json: {
            imageBase64: img,
            targets: targets.map((t) => ({
              partNum: t.part.partNum,
              colorId: t.part.colorId,
              name: t.part.name,
              colorName: t.part.colorName,
              imgUrl: t.part.imgUrl,
            })),
          },
        });
        setMatches(d.matches);
        setUsage(d.usage);
        setTotalTokens((n) => n + (d.usage?.inputTokens || 0) + (d.usage?.outputTokens || 0));
        if (d.matches.length > 0) {
          setAuto(false);
          navigator.vibrate?.([60, 40, 60]);
        }
      } catch (e) {
        setError((e as Error).message);
        setAuto(false);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected.join("|"), entries]
  );

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    stopLive();
    await analyze(await fileToJpeg(file, PILE_MAX_DIM, 0.82));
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
      requestAnimationFrame(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setError("Caméra inaccessible. Autorisez la caméra ou utilisez « Prendre une photo ».");
    }
  }

  function stopLive() {
    setAuto(false);
    setLive(false);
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
    analyze(videoToJpeg(v, PILE_MAX_DIM, 0.8));
  }

  // Mode auto économe : n'analyse que si la vue a changé ET est stable, max 1 appel / 6 s, arrêt auto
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

  const matchEntry = (m: Match) => entries.find((e) => e.part.partNum === m.partNum && e.part.colorId === m.colorId);

  if (entries.length === 0) {
    return (
      <div className="py-14 text-center text-zinc-500 text-sm">
        Aucune pièce manquante à chercher.
        <br />
        Marquez d&apos;abord des pièces manquantes dans vos sets.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold">Chercher dans un tas</h2>
        <p className="text-xs text-zinc-400">
          Choisissez les pièces à chercher ({targets.length}/{MAX_TARGETS}), puis photographiez le tas.
        </p>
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

      {live && (
        <div className="relative rounded-2xl overflow-hidden bg-black">
          <video ref={videoRef} playsInline muted className="w-full max-h-[60vh] object-contain" />
          <div className="absolute bottom-0 inset-x-0 p-2 flex gap-2 bg-gradient-to-t from-black/80">
            <button
              onClick={scanNow}
              disabled={busy}
              className="flex-1 py-3 rounded-xl bg-amber-400 text-zinc-950 font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ScanSearch className="w-5 h-5" />}
              Analyser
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

      {error && <p className="text-sm text-red-300">{error}</p>}

      {photo && (!live || (matches && matches.length > 0)) && (
        <div className="relative rounded-2xl overflow-hidden bg-black">
          <img src={photo} alt="Tas de pièces" className="w-full" />
          {matches?.map((m, i) =>
            m.box ? (
              <div
                key={i}
                className="absolute border-[3px] border-emerald-400 rounded-lg shadow-[0_0_0_2px_rgba(0,0,0,0.6)]"
                style={{
                  top: `${m.box[0] / 10}%`,
                  left: `${m.box[1] / 10}%`,
                  height: `${(m.box[2] - m.box[0]) / 10}%`,
                  width: `${(m.box[3] - m.box[1]) / 10}%`,
                }}
              >
                <span className="absolute -top-5 left-0 text-[10px] font-bold px-1 rounded bg-emerald-400 text-zinc-950 whitespace-nowrap">
                  {i + 1}
                </span>
              </div>
            ) : null
          )}
          {busy && (
            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
            </div>
          )}
        </div>
      )}

      {matches && !busy && (
        <div>
          {matches.length === 0 ? (
            <p className="text-sm text-zinc-400">Rien trouvé sur cette photo. Étalez un peu le tas et réessayez.</p>
          ) : (
            <div className="space-y-2">
              {matches.map((m, i) => {
                const entry = matchEntry(m);
                return (
                  <div key={i} className="flex items-center gap-3 p-2 rounded-xl bg-zinc-900 border border-emerald-500/40">
                    <span className="w-6 text-center font-bold text-emerald-400">{i + 1}</span>
                    {entry && (
                      <div className="w-12 shrink-0">
                        <PartTile part={entry.part} />
                      </div>
                    )}
                    <p className="flex-1 text-xs text-zinc-300">
                      {m.locationHint}
                      <span className="text-zinc-500"> · {Math.round(m.confidence * 100)}%</span>
                    </p>
                    {entry && (
                      <button
                        onClick={() => onFound(entry)}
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
          {usage && (
            <p className="mt-2 text-[11px] text-zinc-500">
              {formatUsage(usage)} · total session {totalTokens.toLocaleString("fr-FR")} tokens
            </p>
          )}
        </div>
      )}
    </div>
  );
}
