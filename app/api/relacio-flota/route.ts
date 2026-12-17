import { NextResponse, type NextRequest } from "next/server";
import { Bustia } from "@/lib/correu/bustia";
import { configCorreu } from "@/lib/correu/graph";
import { araMadrid, cronAutoritzat } from "@/lib/cron";
import { recullRelacionsDeBustia } from "@/lib/flota/recull-bustia";
import { recullPolissesDeBustia } from "@/lib/polisses/recull-bustia";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

function resumError(err: unknown) {
  return { error: err instanceof Error ? err.message : "error" };
}

/**
 * Recollida de la bústia: Relació de Flota VO (Proassa) i pòlisses tot risc (Masnou, FR-10).
 * Cada hora en feiners, de 7 a 20 h de Madrid (`?forca=1` la força). La bústia s'obre un sol cop; si una
 * recollida falla, l'altra continua.
 */
export async function GET(request: NextRequest) {
  if (!cronAutoritzat(request)) return NextResponse.json({ error: "no autoritzat" }, { status: 401 });
  const { hora, diaSetmana } = araMadrid();
  if (request.nextUrl.searchParams.get("forca") !== "1" && (diaSetmana > 5 || hora < 7 || hora > 20)) {
    return NextResponse.json({ omesa: true, motiu: "fora d'horari (feiners 7-20 h Madrid)" });
  }
  let bustia: Bustia;
  let c: ReturnType<typeof configCorreu>;
  try {
    c = configCorreu();
    bustia = await Bustia.obre(c);
  } catch (err) {
    console.error("Error obrint la bústia", err);
    return NextResponse.json(resumError(err), { status: 500 });
  }
  const ara = new Date();
  // En sèrie: si un remitent encaixés a tots dos filtres, cap recollida no tocaria un correu que l'altra ja ha mogut.
  const relacio = await recullRelacionsDeBustia(bustia, c, ara).catch((err) => {
    console.error("Error recollint la Relació de Flota VO de la bústia", err);
    return resumError(err);
  });
  const polisses = await recullPolissesDeBustia(bustia, c, request.nextUrl.origin, ara).catch((err) => {
    console.error("Error recollint les pòlisses tot risc de la bústia", err);
    return resumError(err);
  });
  const status = "error" in relacio && "error" in polisses ? 500 : 200;
  return NextResponse.json({ relacio, polisses }, { status });
}
