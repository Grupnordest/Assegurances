import { NextResponse, type NextRequest } from "next/server";
import { araMadrid, cronAutoritzat } from "@/lib/cron";
import { recullRelacionsDeBustia } from "@/lib/flota/recull-bustia";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Recollida de la Relació de Flota VO de la bústia. Cada hora en feiners, de 7 a 20 h de Madrid (`?forca=1` la força). */
export async function GET(request: NextRequest) {
  if (!cronAutoritzat(request)) return NextResponse.json({ error: "no autoritzat" }, { status: 401 });
  const { hora, diaSetmana } = araMadrid();
  if (request.nextUrl.searchParams.get("forca") !== "1" && (diaSetmana > 5 || hora < 7 || hora > 20)) {
    return NextResponse.json({ omesa: true, motiu: "fora d'horari (feiners 7-20 h Madrid)" });
  }
  try {
    return NextResponse.json(await recullRelacionsDeBustia());
  } catch (err) {
    console.error("Error recollint la Relació de Flota VO de la bústia", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "error" }, { status: 500 });
  }
}
