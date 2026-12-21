import { NextResponse } from "next/server";
import os from "os";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isPrivateLan(ip: string) {
  return (
    ip.startsWith("192.168.") ||
    ip.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
  );
}

/** Adresses du serveur sur le réseau local (pour ouvrir l'app depuis un téléphone) */
export async function GET(request: Request) {
  const host = request.headers.get("host") || "";
  const port = host.includes(":") ? host.split(":").pop() : "";
  const proto = request.headers.get("x-forwarded-proto") || "http";

  const ips: string[] = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|virtualbox|vmware|wsl|docker|hyper-v/i.test(name)) continue;
    for (const a of addrs || []) {
      if (a.family === "IPv4" && !a.internal && isPrivateLan(a.address)) {
        ips.push(a.address);
      }
    }
  }

  const urls = ips.map((ip) => `${proto}://${ip}${port ? `:${port}` : ""}/`);
  return NextResponse.json({ urls });
}
