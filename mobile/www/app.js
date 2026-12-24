'use strict';
const $ = id => document.getElementById(id), KEY = 'brickvault-pc', PORT = 3100;
const say = text => { $('info').textContent = text; };
/** « 192.168.1.20 », « http://192.168.1.20:3100/ » ou l'adresse https du QR code → adresse simple */
const clean = text => {
  const m = /^(?:https?:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::(\d{2,5}))?/.exec(String(text).trim());
  if (!m || m[1].split('.').some(n => n > 255)) return null;
  // Le port https utilise un certificat maison que l'app refuserait
  const port = !m[2] || +m[2] === PORT + 1 ? PORT : +m[2];
  return `http://${m[1]}:${port}/`;
};
async function answers(base, ms = 900) {
  const url = base + 'api/lan-url', native = window.Capacitor?.Plugins?.CapacitorHttp;
  const ask = native && window.Capacitor.isNativePlatform()
    ? native.get({ url, connectTimeout: ms, readTimeout: ms }).then(r => typeof r.data === 'string' ? JSON.parse(r.data) : r.data)
    : fetch(url).then(r => r.json());
  const data = await Promise.race([ask, new Promise((_, no) => setTimeout(() => no(new Error('long')), ms + 200))]);
  if (data?.app !== 'brickvault') throw new Error('autre');
  return base;
}
function open(base) { localStorage.setItem(KEY, base); say('Ouverture…'); location.href = base; }
async function connect(text) {
  const base = clean(text);
  if (!base) return say("Cette adresse n'est pas celle d'un PC. Exemple : 192.168.1.20");
  say('Connexion au PC…');
  try { open(await answers(base, 4000)); } catch { say("Le PC ne répond pas. Vérifie que BrickVault est lancé et que le téléphone est sur le même Wi-Fi."); }
}
/** Essaie les adresses habituelles des box, par paquets */
async function find() {
  $('find').disabled = true;
  const last = clean(localStorage.getItem(KEY) || '')?.match(/\/\/(\d+\.\d+\.\d+)\./)?.[1];
  const nets = [...new Set([last, '192.168.1', '192.168.0', '192.168.178', '192.168.2', '10.0.0'].filter(Boolean))];
  try {
    for (const [i, net] of nets.entries()) {
      say(`Recherche sur le réseau… ${i + 1} sur ${nets.length}`);
      const all = Array.from({ length: 254 }, (_, n) => `http://${net}.${n + 1}:${PORT}/`);
      while (all.length) {
        const found = await Promise.any(all.splice(0, 64).map(a => answers(a))).catch(() => null);
        if (found) return open(found);
      }
    }
    say("PC introuvable. Photographie le QR code affiché par BrickVault, ou tape l'adresse.");
  } finally { $('find').disabled = false; }
}
$('find').onclick = find;
$('form').onsubmit = e => { e.preventDefault(); connect($('address').value); };
$('photo').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  say('Lecture du QR code…');
  try {
    const image = await createImageBitmap(file);
    for (const size of [900, 1600, 500]) {
      const k = Math.min(1, size / Math.max(image.width, image.height)), c = document.createElement('canvas');
      c.width = Math.round(image.width * k); c.height = Math.round(image.height * k);
      const g = c.getContext('2d'); g.drawImage(image, 0, 0, c.width, c.height);
      const code = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (code) return connect(code.data);
    }
  } catch {}
  say('QR code illisible. Rapproche-toi et garde-le bien droit.');
};
const known = localStorage.getItem(KEY);
if (known) { $('address').value = known.replace(/^http:\/\/|\/$/g, ''); connect(known); }
