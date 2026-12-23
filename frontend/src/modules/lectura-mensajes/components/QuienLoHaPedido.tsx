import { useEffect, useState } from 'react';
import client from '@/shared/api/client';

/**
 * Quién ha pedido la lectura de los chats de una empresa (Diego, 23/12/2026):
 * quién creó la URL, quién autorizó a Claude y con la cuenta de quién se leyó.
 */

export interface PasoControl {
  cuando: string;
  persona: string | null;
  que: 'url' | 'anulada' | 'autorizada' | 'rechazada' | 'lectura' | 'guardado';
  veces: number;
  fallos: number;
  detalle: string | null;
}

const QUE: Record<PasoControl['que'], string> = {
  url: 'Creó la URL para Claude',
  anulada: 'Su URL dejó de valer',
  autorizada: 'Autorizó a Claude',
  rechazada: 'Rechazó a Claude',
  lectura: 'Claude leyó los chats con su cuenta',
  guardado: 'Claude guardó pendientes con su cuenta',
};

const MOTIVO: Record<string, string> = {
  manual: 'Se anuló a mano',
  sin_uso: 'Por no usarse',
  usuario_desactivado: 'Usuario desactivado',
  conector: 'Se creó otra o se quitó la conexión',
};

/** Qué pasó. Si se le negó siempre, ni leyó ni guardó: lo intentó. */
export function quePaso(p: PasoControl): string {
  if (p.fallos && p.fallos === p.veces) {
    if (p.que === 'lectura') return 'Claude intentó leer los chats con su cuenta';
    if (p.que === 'guardado') return 'Claude intentó guardar pendientes con su cuenta';
  }
  return QUE[p.que] ?? p.que;
}

/** Cómo acabó: vacío cuando no hay nada que contar. */
export function resultado(p: PasoControl): string {
  if (p.que === 'anulada') return MOTIVO[p.detalle ?? ''] ?? '';
  if (p.que !== 'lectura' && p.que !== 'guardado') return '';
  if (!p.fallos) return 'Correcto';
  const cuantos = p.fallos === p.veces ? 'No se le dejó' : `${p.fallos} de ${p.veces} fallaron`;
  return p.detalle ? `${cuantos}: ${p.detalle}` : cuantos;
}

const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default function QuienLoHaPedido({ empresaId, nombre, recargar }: {
  empresaId: number; nombre: string;
  /** Cambia cuando la página vuelve a comprobar: se relee también esto. */
  recargar?: unknown;
}) {
  const [filas, setFilas] = useState<PasoControl[] | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    client.get(`/connectors/lectura-mensajes/${empresaId}/control`)
      .then((r) => { if (vivo) { setFilas((r as unknown as { data: PasoControl[] }).data ?? []); setFallo(null); } })
      .catch((e: Error) => { if (vivo) setFallo(e.message); });
    return () => { vivo = false; };
  }, [empresaId, recargar]);

  return (
    <section aria-label="Quién lo ha pedido" className="bg-card border border-border rounded-md p-4 space-y-3">
      <h2 className="font-semibold">Quién lo ha pedido</h2>
      <p className="text-sm text-muted-foreground">Quién ha conectado un Claude a {nombre} y cada día que se han leído sus chats.</p>
      {fallo ? <p role="alert" className="text-sm text-destructive">No se pudo cargar: {fallo}</p>
        : !filas ? <p className="text-sm text-muted-foreground">Cargando…</p>
        : !filas.length ? <p className="text-sm text-muted-foreground">Nadie lo ha pedido todavía.</p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-1.5 pr-3 font-semibold">Cuándo</th>
                  <th className="py-1.5 px-3 font-semibold">Quién</th>
                  <th className="py-1.5 px-3 font-semibold">Qué</th>
                  <th className="py-1.5 pl-3 font-semibold">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={`${f.cuando}-${f.que}-${i}`} className="border-b border-border/60 last:border-0 align-top">
                    <td className="py-1.5 pr-3 whitespace-nowrap text-muted-foreground tabular-nums">{cuando(f.cuando)}</td>
                    <td className="py-1.5 px-3 font-medium">{f.persona ?? 'Usuario borrado'}</td>
                    <td className="py-1.5 px-3">{quePaso(f)}</td>
                    <td className={`py-1.5 pl-3 ${f.fallos ? 'text-destructive' : 'text-muted-foreground'}`}>{resultado(f)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
