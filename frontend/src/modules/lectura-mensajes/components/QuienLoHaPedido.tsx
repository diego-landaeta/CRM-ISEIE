import { useEffect, useState } from 'react';
import client from '@/shared/api/client';
import { Seccion } from '@/shared/components/ui/Seccion';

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
    <Seccion aria-label="Quién lo ha pedido" titulo="Quién lo ha pedido" sinRelleno
      detalle={<>Quién ha conectado un Claude a {nombre} y cada día que se han leído sus chats.</>}>
      {fallo ? <p role="alert" className="px-4 pb-4 text-[13px] text-destructive-soft-foreground lg:px-6">No se pudo cargar: {fallo}</p>
        : !filas ? <p className="px-4 pb-4 text-[13px] text-muted-foreground lg:px-6">Cargando…</p>
        : !filas.length ? <p className="px-4 pb-4 text-[13px] text-muted-foreground lg:px-6">Nadie lo ha pedido todavía.</p>
        : (
          <>
            {/* En el móvil, cada paso en dos líneas: quién y cuándo, y debajo qué hizo. */}
            <ul className="divide-y divide-border border-t border-border sm:hidden">
              {filas.map((f, i) => (
                <li key={`${f.cuando}-${f.que}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 px-4 py-3">
                  <span className="min-w-0 break-words text-[13px] font-medium">{f.persona ?? 'Usuario borrado'}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{cuando(f.cuando)}</span>
                  <span className="col-span-2 text-xs text-muted-foreground">
                    {quePaso(f)}
                    {resultado(f) && <span className={f.fallos ? 'text-destructive-soft-foreground' : undefined}> · {resultado(f)}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-y border-border bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="py-2 pl-4 pr-3 font-medium lg:pl-6">Cuándo</th>
                    <th className="px-3 py-2 font-medium">Quién</th>
                    <th className="px-3 py-2 font-medium">Qué</th>
                    <th className="py-2 pl-3 pr-4 font-medium lg:pr-6">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, i) => (
                    <tr key={`${f.cuando}-${f.que}-${i}`} className="border-b border-border align-top last:border-0">
                      <td className="whitespace-nowrap py-2.5 pl-4 pr-3 tabular-nums text-muted-foreground lg:pl-6">{cuando(f.cuando)}</td>
                      <td className="px-3 py-2.5 font-medium">{f.persona ?? 'Usuario borrado'}</td>
                      <td className="px-3 py-2.5">{quePaso(f)}</td>
                      <td className={`py-2.5 pl-3 pr-4 lg:pr-6 ${f.fallos ? 'text-destructive-soft-foreground' : 'text-muted-foreground'}`}>{resultado(f)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
    </Seccion>
  );
}
