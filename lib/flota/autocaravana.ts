/**
 * A la Corredoria (Proassa / Flota AXA i Masnou), les campers i autocaravanes van amb marca "AUTOCARAVANA",
 * excepte les furgonetes camperitzades de fàbrica (VW California, Mercedes Marco Polo), que mantenen la marca.
 * Només afecta el que s'envia; a l'eina es manté la marca real. Funcions pures.
 */

export const MARCA_AUTOCARAVANA = "AUTOCARAVANA";

/** Furgonetes camper de fàbrica que mantenen la marca del fabricant. */
const AMB_MARCA_PROPIA: [RegExp, string][] = [
  [/\bcalifornia\b/i, "VOLKSWAGEN"],
  [/\bmarco\s*polo\b/i, "MERCEDES-BENZ"],
];

/** Carrossers i paraules que identifiquen una camper o autocaravana. */
const PARAULES_AUTOCARAVANA =
  /\b(autocaravana|caravana|camper|capuchina|perfilada|integral|benimar|adria|dethleffs|knaus|hymer|b[uü]rstner|rapido|pilote|chausson|challenger|roller\s*team|weinsberg|carado|sun\s*living|font\s*vendome|p[oö]ssl|globecar|westfalia|hobby|laika|mobilvetta|frankia|carthago|elnagh|mc\s*louis|autostar|itineo|florium|etrusco|sunlight|malibu|randger|dreamer|campereve|eriba|lyseo|mageo|vario)\b/i;

/** Marca del fabricant si és una furgoneta camper que la manté (p. ex. California → VOLKSWAGEN); si no, null. */
export function marcaPropia(text: string | null): string | null {
  if (!text) return null;
  return AMB_MARCA_PROPIA.find(([re]) => re.test(text))?.[1] ?? null;
}

/** True si el text (marca i model) és d'una camper o autocaravana que va amb marca AUTOCARAVANA. */
export function esAutocaravana(text: string | null): boolean {
  return !!text && !marcaPropia(text) && PARAULES_AUTOCARAVANA.test(text);
}

/** "Fiat Ducato Benimar Tessoro" → "AUTOCARAVANA DUCATO BENIMAR TESSORO" (la primera paraula és la marca). */
export function marcaModelPerCorredoria(marcaModel: string | null): string | null {
  if (!marcaModel?.trim()) return marcaModel;
  if (!esAutocaravana(marcaModel)) return marcaModel;
  const resta = marcaModel.trim().split(/\s+/).slice(1).join(" ");
  return `${MARCA_AUTOCARAVANA}${resta ? ` ${resta}` : ""}`;
}
