import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** La tasca programada de Vercel crida amb `Authorization: Bearer CRON_SECRET`. */
export function cronAutoritzat(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  const rebut = request.headers.get("authorization") ?? "";
  const esperat = `Bearer ${secret}`;
  return !!secret && rebut.length === esperat.length && timingSafeEqual(Buffer.from(rebut), Buffer.from(esperat));
}

/** Hora (0-23) i dia de la setmana (1 = dilluns … 7 = diumenge) a Madrid. */
export function araMadrid(d = new Date()): { hora: number; diaSetmana: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", weekday: "short", timeZone: "Europe/Madrid" }).formatToParts(d);
  const hora = Number(parts.find((p) => p.type === "hour")?.value);
  const dies = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return { hora, diaSetmana: dies.indexOf(parts.find((p) => p.type === "weekday")?.value ?? "") + 1 };
}
