import { NextResponse } from "next/server";
import { generaExcel } from "@/lib/flota/comunicacio";
import { createClient } from "@/lib/supabase/server";
import { esAdmin, obtenirUsuariActual } from "@/lib/usuari-actual";
import { llegeixEstatFlota } from "../dades";

export const dynamic = "force-dynamic";

/** Descarrega l'Excel exacte que s'enviaria a Proassa, per revisar-lo abans d'enviar. */
export async function GET() {
  if (!esAdmin(await obtenirUsuariActual())) return NextResponse.json({ error: "no autoritzat" }, { status: 403 });
  const estat = await llegeixEstatFlota(await createClient());
  if (!estat.estoc || estat.actual.length === 0) return NextResponse.json({ error: "sense estoc" }, { status: 404 });
  const data = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date(estat.estoc.data_estoc));
  return new NextResponse(Buffer.from(generaExcel(estat.actual)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="VO PARA SEGURO ${data}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
