/**
 * Aller chercher un fichier sur lego.com ou rebrickable.com. Ces sites n'autorisent pas les pages web
 * à les lire : dans l'app, c'est donc le téléphone lui-même qui fait la demande.
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";

export async function download(url: string, init: { method?: string; timeout?: number } = {}): Promise<Response> {
  const timeout = init.timeout ?? 30_000;
  if (!Capacitor.isNativePlatform())
    return fetch(`/__net?url=${encodeURIComponent(url)}`, { method: init.method, signal: AbortSignal.timeout(timeout) });
  const r = await CapacitorHttp.request({
    url,
    method: init.method ?? "GET",
    responseType: "arraybuffer",
    connectTimeout: timeout,
    readTimeout: timeout,
  });
  const type = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "";
  // Une réponse JSON est rendue déjà lue, le reste en base64
  const body =
    typeof r.data === "string" && !/json/.test(type)
      ? Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))
      : typeof r.data === "string" ? r.data : JSON.stringify(r.data ?? null);
  return new Response(r.status === 204 || r.status === 304 ? null : body, { status: r.status, headers: { "Content-Type": type } });
}
