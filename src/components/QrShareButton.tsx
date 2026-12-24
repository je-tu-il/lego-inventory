"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { QrCode, X } from "lucide-react";
import QRCode from "qrcode";

function isLocalHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Bouton qui affiche un QR code pour ouvrir l'app sur un téléphone */
export default function QrShareButton() {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<Array<{ url: string; label: string }>>([]);
  const [selected, setSelected] = useState(0);
  const [qr, setQr] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    const here = window.location.origin + "/";
    // On propose toujours l'adresse du PC sur le Wi-Fi (http simple + https caméra)
    fetch("/api/lan-url")
      .then((r) => r.json())
      .then((d) => {
        const list: Array<{ url: string; label: string }> = d.urls || [];
        if (!list.length || !isLocalHost(window.location.hostname) && !list.some((u) => u.url === here)) {
          list.unshift({ url: here, label: "Cette adresse" });
        }
        setUrls(list);
      })
      .catch(() => setUrls([{ url: here, label: "Cette adresse" }]));
  }, [open]);

  const current = urls[selected] || urls[0];
  const url = current?.url || "";

  useEffect(() => {
    if (!url) return;
    // Vectoriel : net sur tous les écrans, avec la marge blanche que les appareils photo attendent
    QRCode.toString(url, { type: "svg", margin: 4, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } })
      .then((svg) => setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`))
      .catch(() => setQr(""));
  }, [url]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="Ouvrir sur mon téléphone (QR code)"
        aria-label="Ouvrir sur mon téléphone"
        className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
      >
        <QrCode className="w-4 h-4" />
      </button>

      {/* hors de l'en-tête flouté, qui enfermerait la fenêtre dans sa propre hauteur */}
      {open && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-black/90 overflow-y-auto grid place-items-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 w-full max-w-sm text-center relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setOpen(false)}
              aria-label="Fermer"
              className="absolute top-3 right-3 p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <h2 className="font-bold text-base">Ouvrir sur mon téléphone</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Scannez avec l&apos;appareil photo (téléphone sur le même Wi-Fi).
            </p>
            <div className="mt-4 flex justify-center">
              {qr ? (
                <img src={qr} alt={url} className="w-full max-w-72 aspect-square rounded-2xl bg-white" />
              ) : (
                <div className="w-full max-w-72 aspect-square rounded-2xl bg-zinc-800 animate-pulse" />
              )}
            </div>
            <p className="mt-3 font-mono text-sm text-amber-300 break-all">{url}</p>
            {url.startsWith("https://") && (
              <p className="mt-1 text-sm text-zinc-300">
                Le téléphone affichera « connexion non privée » : c&apos;est normal (certificat de votre PC).
                Touchez « Paramètres avancés » puis « Continuer ».
              </p>
            )}
            {urls.length > 1 && (
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {urls.map((u, i) => (
                  <button
                    key={u.url}
                    onClick={() => setSelected(i)}
                    className={`min-h-11 px-3 rounded-lg text-sm cursor-pointer ${
                      i === selected ? "bg-amber-400 text-zinc-950" : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
