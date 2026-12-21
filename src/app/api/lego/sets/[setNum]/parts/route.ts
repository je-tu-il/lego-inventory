import { NextResponse } from "next/server";
import { loadSetInventory } from "@/lib/inventory";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
  _request: Request,
  context: { params: Promise<{ setNum: string }> }
) {
  const { setNum } = await context.params;
  return NextResponse.json(await loadSetInventory(decodeURIComponent(setNum)));
}
