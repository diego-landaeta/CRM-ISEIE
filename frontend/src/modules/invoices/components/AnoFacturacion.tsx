// «Facturación 2026» y «Facturación 2027» (Diego, 01/01/2027): cada año lleva su
// serie, así que se mira por separado y se ve qué número toca en cada una.
import { useEffect, useState } from 'react';
import client from '@/shared/api/client';
import { cn } from '@/shared/lib/utils';
import { anoDelPeriodo, anosDeFacturacion, periodoDelAno } from '../lib/anoFacturacion';

type Siguiente = { ano: number; serie: string; codigo: string };

/** La fila de años encima de la lista. Elegir uno pone su periodo, del 1 de enero al 31 de diciembre. */
export default function AnoFacturacion({ periodo, alElegir, projectId, refresco }: {
  periodo: { from: string; to: string };
  alElegir: (r: { from: string; to: string }) => void;
  /** El campus del que se pregunta el número siguiente; sin él, no se enseña. */
  projectId?: number | null;
  /** Cambia cuando se emite una factura: se vuelve a preguntar el número. */
  refresco?: unknown;
}) {
  const anos = anosDeFacturacion();
  const elegido = anoDelPeriodo(periodo);
  const [siguientes, setSiguientes] = useState<Siguiente[]>([]);

  useEffect(() => {
    if (!projectId || projectId < 0) { setSiguientes([]); return; }
    let vivo = true;
    Promise.all(anos.map((a) => client.get<Siguiente>(`/invoices/siguiente-numero?projectId=${projectId}&ano=${a}`)
      .then((r) => (r?.success ? r.data : null)).catch(() => null)))
      .then((r) => { if (vivo) setSiguientes(r.filter((x) => x?.codigo) as Siguiente[]); });
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, refresco]);

  const boton = (activo: boolean) => cn(
    'h-8 whitespace-nowrap rounded-md border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    activo ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted');
  const conNumero = siguientes.filter((s) => !elegido || Number(s.ano) === elegido);

  return (
    <div data-testid="ano-facturacion" data-recorrido="facturas-ano"
      className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
      <div role="group" aria-label="Año de facturación" className="flex flex-wrap gap-2">
        {anos.map((a) => (
          <button key={a} type="button" aria-pressed={elegido === a} className={boton(elegido === a)}
            onClick={() => alElegir(elegido === a ? { from: '', to: '' } : periodoDelAno(a))}>
            Facturación {a}
          </button>
        ))}
      </div>
      {conNumero.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Siguiente número: {conNumero.map((s, i) => (
            <span key={s.ano}>{i > 0 ? ' · ' : ''}<b className="font-medium tabular-nums text-foreground">{s.codigo}</b></span>
          ))}
        </p>
      )}
    </div>
  );
}

/** En qué año se factura un cobro del 30 o 31 de diciembre. Los demás no eligen: no se pinta nada. */
export function ElegirAno({ anos, valor, onCambiar, id }: {
  anos?: number[] | null;
  valor: number | null;
  onCambiar: (ano: number) => void;
  id: string;
}) {
  if (!anos || anos.length < 2) return null;
  return (
    <select id={id} aria-label="Año de la factura" value={valor ?? anos[0]} onChange={(e) => onCambiar(Number(e.target.value))}
      data-recorrido="cola-ano"
      className="h-7 max-w-full rounded-md border border-border bg-card px-1.5 text-xs">
      {anos.map((a) => <option key={a} value={a}>Facturación {a}</option>)}
    </select>
  );
}
