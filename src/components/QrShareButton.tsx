"use client";

import { useEffect, useState } from "react";
import { QrCode, X } from "lucide-react";
import QRCode from "qrcode";

function isLocalHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Bouton qui affiche un QR code pour ouvrir l'app sur un téléphone */
export default function QrShareButton() {
  const [open, setOpen] = useState(false);
  const [urls, setUrls] = useState<string[]>([]);
  const [selected, setSelected] = useState(0);
  const [qr, setQr] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    const here = window.location.origin + "/";
    if (!isLocalHost(window.location.hostname)) {
      setUrls([here]);
      return;
    }
    // Ouvert en localhost : on propose l'adresse du PC sur le Wi-Fi
    fetch("/api/lan-url")
      .then((r) => r.json())
      .then((d) => setUrls(d.urls?.length ? d.urls : [here]))
      .catch(() => setUrls([here]));
  }, [open]);

  const url = urls[selected] || urls[0] || "";

  useEffect(() => {
    if (!url) return;
    QRCode.toDataURL(url, { width: 280, margin: 2 }).then(setQr).catch(() => setQr(""));
  }, [url]);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="Ouvrir sur mon téléphone (QR code)"
        className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 cursor-pointer"
      >
        <QrCode className="w-4 h-4" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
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
                <img src={qr} alt={url} className="w-60 h-60 rounded-xl bg-white" />
              ) : (
                <div className="w-60 h-60 rounded-xl bg-zinc-800 animate-pulse" />
              )}
            </div>
            <p className="mt-3 font-mono text-sm text-amber-300 break-all">{url}</p>
            {urls.length > 1 && (
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {urls.map((u, i) => (
                  <button
                    key={u}
                    onClick={() => setSelected(i)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${
                      i === selected ? "bg-amber-400 text-zinc-950" : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {u.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
