"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  CameraOff,
  ScanSearch,
  CheckCircle2,
  Loader2,
  Upload,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { FloorScanMatch, MissingPartEntry } from "@/types/lego";

interface FloorScannerProps {
  missingParts: MissingPartEntry[];
  onMarkFound: (partNum: string, colorName: string) => void;
}

export default function FloorScanner({
  missingParts,
  onMarkFound,
}: FloorScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [matches, setMatches] = useState<FloorScanMatch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastScanTime, setLastScanTime] = useState<string | null>(null);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    setAutoScan(false);
    setCameraActive(false);
    const video = videoRef.current;
    if (video && video.srcObject) {
      const tracks = (video.srcObject as MediaStream).getTracks();
      tracks.forEach((t) => t.stop());
      video.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  async function startCamera() {
    setError(null);
    setUploadedPreview(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setError(
        "Impossible d'accéder à la caméra. Vérifiez les permissions du navigateur ou utilisez l'import de photo."
      );
    }
  }

  const analyzeImageBase64 = useCallback(
    async (base64: string, mimeType = "image/jpeg") => {
      if (missingParts.length === 0) {
        setError("Aucune pièce manquante dans votre inventaire à rechercher.");
        return;
      }
      setScanning(true);
      setError(null);
      try {
        const res = await fetch("/api/ai/scan-floor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
            missingParts: missingParts.map((m) => ({
              partNum: m.partNum,
              name: m.name,
              colorName: m.colorName,
              totalMissing: m.totalMissing,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Erreur lors du scan IA.");
        } else {
          setMatches(data.matches || []);
          setLastScanTime(new Date().toLocaleTimeString("fr-FR"));
        }
      } catch {
        setError("Erreur réseau lors de l'analyse IA.");
      } finally {
        setScanning(false);
      }
    },
    [missingParts]
  );

  const captureAndScan = useCallback(async () => {
    if (!videoRef.current || !canvasRef.current || scanning) return;
    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = canvasRef.current;
    // Redimensionner pour un envoi rapide (~960px max)
    const scale = Math.min(1, 960 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    await analyzeImageBase64(dataUrl, "image/jpeg");
  }, [analyzeImageBase64, scanning]);

  // Boucle auto-scan toutes les 4 secondes
  useEffect(() => {
    if (!autoScan || !cameraActive) return;
    const interval = setInterval(() => {
      captureAndScan();
    }, 4000);
    return () => clearInterval(interval);
  }, [autoScan, cameraActive, captureAndScan]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setUploadedPreview(base64);
    await analyzeImageBase64(base64, file.type || "image/jpeg");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  return (
    <div className="space-y-4">
      {/* Bandeau info */}
      <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            Recherche auto de pièces au sol (Caméra IA)
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Filmez votre sol recouvert de LEGO : l&apos;IA compare en direct
            avec vos{" "}
            <strong className="text-amber-300">
              {missingParts.length} types de pièces manquantes
            </strong>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              onClick={startCamera}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Activer la caméra
            </button>
          ) : (
            <>
              <button
                onClick={captureAndScan}
                disabled={scanning}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                {scanning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ScanSearch className="w-4 h-4" />
                )}
                Scanner maintenant
              </button>
              <button
                onClick={() => setAutoScan((v) => !v)}
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold border transition cursor-pointer ${
                  autoScan
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-zinc-800 border-zinc-700 text-zinc-300"
                }`}
              >
                {autoScan ? "Auto-scan : ON (4s)" : "Auto-scan : OFF"}
              </button>
              <button
                onClick={stopCamera}
                className="p-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 cursor-pointer"
                title="Couper la caméra"
              >
                <CameraOff className="w-4 h-4" />
              </button>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium flex items-center gap-2 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Tester une photo
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Zone Vidéo / Preview avec boîtes de détection */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 relative rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-800 aspect-video flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`w-full h-full object-cover ${cameraActive ? "block" : "hidden"}`}
          />
          {!cameraActive && uploadedPreview && (
            <img
              src={uploadedPreview}
              alt="Sol LEGO"
              className="w-full h-full object-contain bg-black"
            />
          )}
          {!cameraActive && !uploadedPreview && (
            <div className="text-center p-8 text-zinc-500">
              <Camera className="w-12 h-12 mx-auto mb-3 opacity-40" />
              <p className="text-sm">
                Activez la caméra ou importez une photo de votre vrac LEGO.
              </p>
            </div>
          )}

          {/* Overlay boîtes IA */}
          {(cameraActive || uploadedPreview) &&
            matches.map((m, idx) => {
              if (!m.box || m.box.length !== 4) return null;
              const [ymin, xmin, ymax, xmax] = m.box;
              return (
                <div
                  key={`${m.partNum}-${idx}`}
                  style={{
                    top: `${ymin / 10}%`,
                    left: `${xmin / 10}%`,
                    height: `${Math.max(4, (ymax - ymin) / 10)}%`,
                    width: `${Math.max(4, (xmax - xmin) / 10)}%`,
                  }}
                  className="absolute border-2 border-emerald-400 bg-emerald-400/15 rounded-lg pointer-events-none"
                >
                  <span className="absolute -top-6 left-0 bg-emerald-500 text-zinc-950 text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap shadow">
                    {m.partNum} ({Math.round(m.confidence * 100)}%)
                  </span>
                </div>
              );
            })}

          {scanning && (
            <div className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-black/75 border border-amber-400/40 text-amber-300 text-xs font-medium flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Analyse IA en cours...
            </div>
          )}

          <canvas ref={canvasRef} className="hidden" />
        </div>

        {/* Résultats détectés */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold">
              Pièces repérées ({matches.length})
            </h3>
            {lastScanTime && (
              <span className="text-[11px] text-zinc-500">
                Dernier scan : {lastScanTime}
              </span>
            )}
          </div>

          {matches.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center text-xs text-zinc-500 py-8">
              Aucune pièce manquante repérée sur la dernière image.
            </div>
          ) : (
            <div className="space-y-2.5 overflow-y-auto max-h-[380px]">
              {matches.map((m, i) => (
                <div
                  key={`${m.partNum}-${i}`}
                  className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-emerald-300">
                      Ref {m.partNum}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200">
                      {Math.round(m.confidence * 100)}% sûr
                    </span>
                  </div>
                  <p className="text-xs font-medium text-zinc-100">
                    {m.partName} —{" "}
                    <span className="text-zinc-400">{m.colorName}</span>
                  </p>
                  {m.locationHint && (
                    <p className="text-[11px] text-zinc-400">
                      📍 {m.locationHint}
                    </p>
                  )}
                  <button
                    onClick={() => {
                      onMarkFound(m.partNum, m.colorName);
                      setMatches((prev) => prev.filter((_, idx) => idx !== i));
                    }}
                    className="w-full py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Trouvée ! (-1 manquante)
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
