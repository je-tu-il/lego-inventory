/**
 * Le « serveur » de BrickVault, dans le téléphone : les demandes de l'écran à /api/… sont servies ici
 * par le même code que sur l'ordinateur, sans réseau.
 */
import * as store from "@/app/api/store/route";
import * as profiles from "@/app/api/store/profiles/route";
import * as imports from "@/app/api/store/import/route";
import * as sets from "@/app/api/store/sets/route";
import * as setById from "@/app/api/store/sets/[id]/route";
import * as setParts from "@/app/api/store/sets/[id]/parts/route";
import * as search from "@/app/api/lego/search/route";
import * as manual from "@/app/api/manual/[id]/route";
import * as manualLocate from "@/app/api/manual/[id]/locate/route";
import * as identify from "@/app/api/ai/identify-part/route";
import * as scan from "@/app/api/ai/scan-floor/route";
import { readStore } from "@/lib/store";
import { keepImages } from "./images";

type Handler = (req: Request, ctx: never) => Promise<Response>;
const ROUTES: Array<[RegExp, object]> = [
  [/^\/api\/store$/, store],
  [/^\/api\/store\/profiles$/, profiles],
  [/^\/api\/store\/import$/, imports],
  [/^\/api\/store\/sets$/, sets],
  [/^\/api\/store\/sets\/([^/]+)$/, setById],
  [/^\/api\/store\/sets\/([^/]+)\/parts$/, setParts],
  [/^\/api\/lego\/search$/, search],
  [/^\/api\/manual\/([^/]+)$/, manual],
  [/^\/api\/manual\/([^/]+)\/locate$/, manualLocate],
  [/^\/api\/ai\/identify-part$/, identify],
  [/^\/api\/ai\/scan-floor$/, scan],
];

const changes = new Set<() => void>();
/** Prévenu après chaque modification faite sur ce téléphone */
export const onChange = (f: () => void) => {
  changes.add(f);
  return () => void changes.delete(f);
};

async function answer(url: URL, init?: RequestInit): Promise<Response> {
  const req = new Request(url, { method: init?.method, headers: init?.headers, body: init?.body });
  for (const [path, mod] of ROUTES) {
    const m = path.exec(url.pathname);
    const handler = (mod as Record<string, Handler | undefined>)[req.method];
    if (!m || !handler) continue;
    try {
      const res = await handler(req, { params: Promise.resolve({ id: decodeURIComponent(m[1] ?? "") }) } as never);
      if (url.pathname.startsWith("/api/store") && req.method !== "GET" && res.ok) changes.forEach((f) => f());
      if (path === ROUTES[3][0] && res.ok) void keepSetImages((await res.clone().json()).set?.id);
      return res;
    } catch (err) {
      console.error(url.pathname, err);
      return Response.json({ error: (err as Error).message || "Erreur" }, { status: 500 });
    }
  }
  return Response.json({ error: "Introuvable." }, { status: 404 });
}

export async function keepSetImages(id?: string) {
  const s = (await readStore()).sets.find((x) => x.id === id);
  if (s) await keepImages([s.imgUrl, ...s.parts.map((p) => p.imgUrl)]);
}

const network = window.fetch.bind(window);
window.fetch = (input, init) => {
  if (typeof input === "string" && input.startsWith("/api/")) return answer(new URL(input, "http://telephone"), init);
  return network(input, init);
};
