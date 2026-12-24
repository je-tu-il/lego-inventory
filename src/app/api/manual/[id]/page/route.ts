import { manualNumber, waitForPage } from "@/lib/manual";

export const runtime = "nodejs";

/** GET /api/manual/<numéro de set>/page?b=0&n=12 → image de la page */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const num = manualNumber((await ctx.params).id);
  const q = new URL(req.url).searchParams;
  const b = Number(q.get("b"));
  const n = Number(q.get("n"));
  if (!num || !Number.isInteger(b) || !Number.isInteger(n)) return new Response(null, { status: 400 });
  const buf = await waitForPage(num, b, n);
  if (!buf) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=2592000" },
  });
}
