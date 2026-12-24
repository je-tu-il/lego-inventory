/**
 * Synchronisation entre les téléphones de la famille, à la Syncthing : pas de compte, pas de serveur
 * à nous. Un code secret partagé suffit. Les téléphones se trouvent grâce à des relais publics
 * (Nostr) qui ne voient que des messages chiffrés, puis les données passent directement de l'un à
 * l'autre (WebRTC). Il faut que l'app soit ouverte des deux côtés en même temps.
 */
import { joinRoom, type JsonValue, type Room } from "trystero";
import { isPack, merge, pack } from "@/lib/family";
import { getSetPartsFromDumps } from "@/lib/rebrickable-dumps";
import { mutate, readStore, UNCHANGED } from "@/lib/store";
import { keepSetImages, onChange } from "./server";

const KEY = "brickvault-family";
const LAST = "brickvault-family-last";
// Sans I, L, O, U ni 0/1 ambigus : le code peut se dicter
const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

export const familyCode = () => localStorage.getItem(KEY) || "";
export const newCode = () => {
  let out = "";
  while (out.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 240 && out.length < 20) out += LETTERS[b % 30];
  return out;
};
export const showCode = (c: string) => c.match(/.{1,4}/g)?.join("-") ?? "";
/** « abcd-efgh… » ou le contenu du QR code → code propre, ou null */
export const readCode = (t: string) => {
  const c = t.replace(/^brickvault:/i, "").toUpperCase().replace(/[\s-]/g, "");
  return c.length === 20 && [...c].every((x) => LETTERS.includes(x)) ? c : null;
};

export interface FamilyStatus {
  code: string;
  phones: number;
  last: string | null;
  error?: string;
}
let status: FamilyStatus = { code: familyCode(), phones: 0, last: localStorage.getItem(LAST) };
const watchers = new Set<(s: FamilyStatus) => void>();
const update = (s: Partial<FamilyStatus>) => {
  status = { ...status, ...s };
  watchers.forEach((w) => w(status));
};
export const watchFamily = (w: (s: FamilyStatus) => void) => {
  watchers.add(w);
  w(status);
  return () => void watchers.delete(w);
};

/** Ajoute ce qu'un autre téléphone (ou une copie, ou le PC) sait de plus. Rend le nombre de sets nouveaux. */
export async function receive(data: unknown): Promise<number> {
  if (!isPack(data)) throw new Error("Ces données ne viennent pas de BrickVault.");
  const before = new Set((await readStore()).sets.map((s) => s.id));
  const r = await mutate((d) => merge(d, data, async (n) => (await getSetPartsFromDumps(n)) ?? []));
  if (r === UNCHANGED) return 0;
  void (async () => {
    for (const s of (await readStore()).sets) if (!before.has(s.id)) await keepSetImages(s.id);
  })();
  return r.sets;
}

let room: Room | null = null;
let stop: (() => void) | null = null;

async function sha(text: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function start() {
  const code = familyCode();
  if (!code || room) return;
  // Le nom du salon ne permet pas de retrouver le code, qui sert de clé de chiffrement
  const name = (await sha(`brickvault salon ${code}`)).slice(0, 32);
  if (room || code !== familyCode()) return;
  const r = joinRoom({ appId: "fr.jules.brickvault", password: code }, name);
  room = r;
  const { send, onMessage } = r.makeAction<JsonValue>("sets");
  const share = async (target?: string) => {
    const data = JSON.parse(JSON.stringify(pack(await readStore()))) as JsonValue;
    await send(data, target ? { target } : undefined);
  };
  const phones = () => update({ phones: Object.keys(r.getPeers()).length });
  const done = () => {
    const last = new Date().toISOString();
    localStorage.setItem(LAST, last);
    update({ last, error: undefined });
  };
  onMessage((data) => {
    receive(data).then(done, (e: Error) => update({ error: e.message }));
  });
  r.onPeerJoin(({ peerId }) => {
    phones();
    share(peerId).then(done, () => undefined);
  });
  r.onPeerLeave(phones);
  const tell = () => {
    if (Object.keys(r.getPeers()).length) share().then(done, () => undefined);
  };
  let timer: ReturnType<typeof setTimeout>;
  const unwatch = onChange(() => {
    clearTimeout(timer);
    timer = setTimeout(tell, 700);
  });
  // Rattrape un envoi perdu ; un téléphone qui savait déjà tout ne fait rien
  const again = setInterval(tell, 30_000);
  stop = () => {
    unwatch();
    clearTimeout(timer);
    clearInterval(again);
  };
}

async function leave() {
  stop?.();
  stop = null;
  const r = room;
  room = null;
  update({ phones: 0 });
  await r?.leave();
}

export async function joinFamily(code: string) {
  await leave();
  localStorage.setItem(KEY, code);
  localStorage.removeItem(LAST);
  update({ code, last: null, error: undefined });
  await start();
}
/** Les sets déjà reçus restent sur ce téléphone */
export async function quitFamily() {
  localStorage.removeItem(KEY);
  update({ code: "" });
  await leave();
}

/** Au lancement, puis à chaque retour dans l'app (iOS coupe les connexions en arrière-plan) */
export function startFamily() {
  void start();
  let hidden = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hidden = Date.now();
    else if (Date.now() - hidden > 5000) void leave().then(start);
  });
}
