/**
 * Serveur local pour la maison :
 *  - http://<ip-du-pc>:3100   (tout marche sauf la caméra en direct)
 *  - https://<ip-du-pc>:3101  (caméra en direct OK ; certificat auto-signé à accepter une fois)
 *
 * Lancement : npm run lan
 */
import { createServer as createHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import next from "next";
import selfsigned from "selfsigned";

const HTTP_PORT = Number(process.env.PORT || 3100);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 3101);
const dev = process.argv.includes("--dev");
process.env.BV_HTTPS_PORT = String(HTTPS_PORT);
process.env.BV_HTTP_PORT = String(HTTP_PORT);

function lanIps() {
  const ips = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|virtualbox|vmware|wsl|docker|hyper-v/i.test(name)) continue;
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) {
        ips.push(a.address);
      }
    }
  }
  return ips;
}

async function getCertificate(ips) {
  const dir = path.join(process.cwd(), "data", "cert");
  const keyFile = path.join(dir, "key.pem");
  const certFile = path.join(dir, "cert.pem");
  const ipsFile = path.join(dir, "ips.txt");
  try {
    const known = await fs.readFile(ipsFile, "utf8");
    if (ips.every((ip) => known.split(",").includes(ip))) {
      return { key: await fs.readFile(keyFile), cert: await fs.readFile(certFile) };
    }
  } catch {
    // à générer
  }
  const pems = await selfsigned.generate([{ name: "commonName", value: "BrickVault local" }], {
    keySize: 2048,
    algorithm: "sha256",
    notAfterDate: new Date(Date.now() + 5 * 365 * 24 * 3600 * 1000),
    extensions: [
      { name: "basicConstraints", cA: false },
      { name: "keyUsage", digitalSignature: true, keyEncipherment: true },
      { name: "extKeyUsage", serverAuth: true },
      {
        name: "subjectAltName",
        altNames: [{ type: 2, value: "localhost" }, { type: 7, ip: "127.0.0.1" }, ...ips.map((ip) => ({ type: 7, ip }))],
      },
    ],
  });
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(keyFile, pems.private);
  await fs.writeFile(certFile, pems.cert);
  await fs.writeFile(ipsFile, ips.join(","));
  return { key: pems.private, cert: pems.cert };
}

const app = next({ dev, hostname: "0.0.0.0", port: HTTP_PORT });
const handle = app.getRequestHandler();

await app.prepare();
const ips = lanIps();
const tls = await getCertificate(ips);

createHttp((req, res) => handle(req, res)).listen(HTTP_PORT, "0.0.0.0");
createHttps(tls, (req, res) => handle(req, res)).listen(HTTPS_PORT, "0.0.0.0");

console.log("\n  BrickVault est lancé sur le réseau local :");
for (const ip of ips) {
  console.log(`   • http://${ip}:${HTTP_PORT}   (téléphone, sans caméra en direct)`);
  console.log(`   • https://${ip}:${HTTPS_PORT}  (téléphone, avec caméra en direct)`);
}
console.log(`   • http://localhost:${HTTP_PORT}  (ce PC)\n`);
if (!process.env.GEMINI_API_KEY) {
  console.log("  ⚠ GEMINI_API_KEY absente : l'IA est désactivée (ajoutez-la dans .env.local).\n");
}
