import { promises as fs } from "fs";
import path from "path";
import { manualDir, manualNumber } from "@/lib/manual";

export const runtime = "nodejs";

/** GET /api/manual/<numéro de set>/page?b=0&n=12 → image de la page */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const num = manualNumber((await ctx.params).id);
  const q = new URL(req.url).searchParams;
  const b = Number(q.get("b"));
  const n = Number(q.get("n"));
  if (!num || !Number.isInteger(b) || !Number.isInteger(n)) return new Response(null, { status: 400 });
  try {
    const buf = await fs.readFile(path.join(manualDir(num), `${b}-${n}.jpg`));
    return new Response(new Uint8Array(buf), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=2592000" },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
