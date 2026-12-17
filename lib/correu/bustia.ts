import "server-only";
import type { ConfigCorreu } from "./config";
import { ErrorCorreu, token } from "./graph";

/**
 * Lectura de la bústia d'assegurances (CORREU_REMITENT) per Microsoft Graph.
 * Permís: Mail.ReadWrite (Application), limitat amb Application Access Policy a aquesta bústia.
 */

export type CorreuBustia = { id: string; remitent: string; assumpte: string; rebut: string };
export type AdjuntBustia = { nom: string; contingut: Uint8Array };

export const CARPETA_PROCESSATS = "Relacions Flota processades";
export const CARPETA_POLISSES = "Pòlisses tot risc processades";

export class Bustia {
  private constructor(
    private readonly accessToken: string,
    private readonly base: string,
  ) {}

  static async obre(c: ConfigCorreu): Promise<Bustia> {
    let t: string;
    try {
      t = await token(c);
    } catch (err) {
      if (err instanceof ErrorCorreu) throw err;
      throw new ErrorCorreu("Error de xarxa obtenint el token", false, err);
    }
    return new Bustia(t, `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.remitent)}`);
  }

  private async graph<T>(cami: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(cami.startsWith("https://") ? cami : `${this.base}${cami}`, {
        ...init,
        headers: { Authorization: `Bearer ${this.accessToken}`, "Content-Type": "application/json", ...init.headers },
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new ErrorCorreu(`Sense resposta de Graph (${cami.split("?")[0]})`, true, err);
    }
    if (!res.ok) {
      const detall = await res.text().catch(() => "");
      const motiu = res.status === 403 ? " (falta el permís Mail.ReadWrite o l'Application Access Policy)" : "";
      throw new ErrorCorreu(`Graph ha respost ${res.status}${motiu}`, false, detall);
    }
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  /** Correus de la safata d'entrada amb adjunts rebuts des de `desde` (ISO), del més nou al més antic (els no-Proassa no omplen la finestra abans dels nous). */
  async correusAmbAdjunts(desde: string): Promise<CorreuBustia[]> {
    type Msg = { id: string; subject?: string; receivedDateTime: string; from?: { emailAddress?: { address?: string } } };
    const params = new URLSearchParams({
      $filter: `receivedDateTime ge ${desde} and hasAttachments eq true`,
      $select: "id,from,subject,receivedDateTime",
      $orderby: "receivedDateTime desc",
      $top: "50",
    });
    const sortida: CorreuBustia[] = [];
    let seguent: string | undefined = `/mailFolders/inbox/messages?${params}`;
    for (let pagines = 0; seguent && pagines < 5; pagines++) {
      const r: { value: Msg[]; "@odata.nextLink"?: string } = await this.graph(seguent);
      for (const m of r.value)
        sortida.push({ id: m.id, remitent: m.from?.emailAddress?.address ?? "", assumpte: m.subject ?? "", rebut: m.receivedDateTime });
      seguent = r["@odata.nextLink"];
    }
    if (seguent) console.warn("Bústia: més de 250 correus amb adjunts a la finestra; els més antics no s'han revisat");
    return sortida;
  }

  /** Adjunts PDF (fitxer, no ítems ni enllaços) d'un correu, fins a `midaMax` bytes cadascun. */
  async adjuntsPdf(id: string, midaMax: number): Promise<AdjuntBustia[]> {
    type Adj = { "@odata.type": string; name?: string; contentType?: string; size?: number; contentBytes?: string };
    const r: { value: Adj[] } = await this.graph(`/messages/${encodeURIComponent(id)}/attachments`);
    return r.value
      .filter(
        (a) =>
          a["@odata.type"] === "#microsoft.graph.fileAttachment" &&
          !!a.contentBytes &&
          (a.size ?? 0) <= midaMax &&
          (a.contentType?.toLowerCase().includes("pdf") || a.name?.toLowerCase().endsWith(".pdf")),
      )
      .map((a) => ({ nom: a.name || "relacio.pdf", contingut: new Uint8Array(Buffer.from(a.contentBytes!, "base64")) }));
  }

  /** Id de la carpeta de processats (al nivell de la safata d'entrada); la crea si no existeix. */
  async carpetaProcessats(nomCarpeta = CARPETA_PROCESSATS): Promise<string> {
    const nom = nomCarpeta.replace(/'/g, "''");
    const r: { value: { id: string }[] } = await this.graph(
      `/mailFolders?${new URLSearchParams({ $filter: `displayName eq '${nom}'`, $select: "id" })}`,
    );
    if (r.value[0]) return r.value[0].id;
    const nova: { id: string } = await this.graph("/mailFolders", {
      method: "POST",
      body: JSON.stringify({ displayName: nomCarpeta }),
    });
    return nova.id;
  }

  async marcaLlegitIMou(id: string, carpeta: string): Promise<void> {
    // Primer es mou (si falla, el correu es queda no llegit a la safata); en moure'l, Graph li dona un id nou.
    const mogut: { id: string } = await this.graph(`/messages/${encodeURIComponent(id)}/move`, {
      method: "POST",
      body: JSON.stringify({ destinationId: carpeta }),
    });
    await this.graph(`/messages/${encodeURIComponent(mogut.id)}`, { method: "PATCH", body: JSON.stringify({ isRead: true }) });
  }
}
