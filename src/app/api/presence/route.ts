import { NextResponse } from "next/server";

const DEVICE_TTL_MS = 25_000;
const activeDevices = new Map<string, number>();

function prune(now: number) {
  for (const [id, lastSeen] of activeDevices.entries()) {
    if (now - lastSeen > DEVICE_TTL_MS) {
      activeDevices.delete(id);
    }
  }
}

export async function POST(request: Request) {
  const now = Date.now();
  prune(now);

  try {
    const body = (await request.json()) as { deviceId?: string };
    const id =
      typeof body.deviceId === "string" && body.deviceId.trim().length > 0
        ? body.deviceId.trim().slice(0, 64)
        : null;
    if (id) {
      activeDevices.set(id, now);
    }
  } catch {
    // ignore invalid json
  }

  return NextResponse.json({ activeDevices: activeDevices.size });
}

export async function GET() {
  prune(Date.now());
  return NextResponse.json({ activeDevices: activeDevices.size });
}
