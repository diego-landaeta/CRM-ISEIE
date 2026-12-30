import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PauseCircle, CheckCircle, ArrowClockwise, CaretDown, CaretUp } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { cuantos } from '@/shared/lib/plural';

/*
  FACTURACIÓN PAUSADA POR LA AUDITORÍA (#765).

  La auditoría de cada 2 horas ha encontrado un error y ha parado la emisión de
  facturas nuevas. Este aviso se queda arriba, en todas las pantallas, para
  superadmin y admin (`facturas.auditoria`) hasta que se resuelva.

  «Marcar como solucionado» vuelve a pasar la auditoría en el servidor: solo
  reanuda si sale limpia, y entonces emite en orden de cobro lo que entró
  durante la pausa. Si sigue habiendo errores, se dicen y la pausa sigue.

  Con el interruptor apagado (`FACTURACION_AUDITORIA_ACTIVA`) el servidor
  contesta `activa: false` y aquí no se pinta nada.
*/

type Incidencia = { tipo: string; serie?: string | null; texto: string };
type Estado = {
  activa: boolean;
  pausada?: boolean;
  dias?: number;
  pausa?: { id: number; pausada_at: string; motivo: string; incidencias: Incidencia[] } | null;
  cola?: { cobros: number; importe: number };
};
type Reanudar = {
  reanudada: boolean;
  incidencias?: Incidencia[];
  emitidas?: { resultado: string }[];
};

const CADA_MS = 5 * 60 * 1000;
const fecha = (t: string) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const euros = (n: number) => n.toLocaleString('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' });

export default function AvisoFacturacionPausada() {
  const { can } = usePermission();
  const puede = can('facturas.auditoria');
  // Sin `facturas.view` la pantalla de Facturas le sale vacía (todo 403): no se le ofrece (QA ronda 9).
  const verFacturas = can('facturas.view');
  const [estado, setEstado] = useState<Estado | null>(null);
  const [pendientes, setPendientes] = useState<Incidencia[] | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(() => {
    client.get('/facturacion-auditoria/estado')
      .then((r: { success: boolean; data: Estado }) => { if (r?.success) setEstado(r.data); })
      .catch(() => { /* sin el módulo (bundle apagado) o sin red: no se enseña nada */ });
  }, []);

  useEffect(() => {
    if (!puede) return undefined;
    cargar();
    const t = window.setInterval(cargar, CADA_MS);
    return () => window.clearInterval(t);
  }, [puede, cargar]);

  if (!puede || !estado?.activa || !estado.pausada || !estado.pausa) return null;

  const lista = pendientes ?? estado.pausa.incidencias ?? [];

  async function solucionado() {
    setTrabajando(true);
    try {
      const r = await client.post('/facturacion-auditoria/reanudar', {}) as { data: Reanudar };
      if (r.data.reanudada) {
        const n = (r.data.emitidas || []).filter((e) => e.resultado === 'emitida').length;
        toast({ title: 'Facturación reanudada', description: n ? `${n === 1 ? 'Se ha emitido' : 'Se han emitido'} ${cuantos(n, 'factura', 'facturas')} de la cola, en orden de cobro.` : 'La auditoría ha salido limpia.' });
        setPendientes(null);
      } else {
        setPendientes(r.data.incidencias || []);
        setAbierto(true);
        toast({ title: 'Sigue habiendo errores', description: 'La facturación sigue pausada. Revisa la lista.', variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: 'No se pudo reanudar', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setTrabajando(false);
      cargar();
    }
  }

  // Una sola línea (#1441): qué pasa, desde cuándo y los tres botones. La
  // explicación larga, la cola y la lista de errores van en «Detalles», que se
  // abre igual que antes «Ver los N errores». Mismos datos y mismas anclas.
  // El margen de abajo pasa en 8 px el relleno de <main>: las barras de pestañas (SubNav)
  // suben eso mismo con margen negativo y, con menos, tapan el aviso o se le pegan.
  // Desde 640 px la línea no baja: si el motivo no cabe, se corta con «…» y
  // entero va en el título y al abrir (QA ronda 1: a 1280 ocupaba dos líneas).
  const motivo = pendientes ? `Sigue habiendo ${cuantos(pendientes.length, 'error', 'errores')}` : estado.pausa.motivo;
  // En el móvil, cerrado, se queda en una línea con «Ver los errores»: con los tres
  // botones a la vista ocupaba un tercio de cada pantalla. La fecha y los otros dos salen al abrir.
  const soloAbierto = abierto ? 'inline-flex' : 'hidden sm:inline-flex';
  const boton = 'items-center gap-1 h-7 px-2.5 rounded border border-destructive/30 text-destructive-soft-foreground text-xs font-semibold hover:bg-destructive/10';
  return (
    <div role="alert" className="mb-6 lg:mb-8 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-2" data-recorrido="facturacion-pausada">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <PauseCircle size={18} weight="fill" className="text-destructive flex-none" />
        {/* La fecha antes del motivo: si la línea se corta, se corta el motivo, que sale entero al abrir (QA ronda 6). */}
        <p className="min-w-0 flex-1 text-sm text-destructive-soft-foreground sm:truncate" title={`Facturación pausada desde el ${fecha(estado.pausa.pausada_at)} · ${motivo}`}>
          <span className="font-semibold">Facturación pausada</span>
          <span className={`text-xs ${abierto ? '' : 'max-sm:hidden'}`}>{' · '}desde el {fecha(estado.pausa.pausada_at)}</span>
          <span className="hidden sm:inline">{' · '}{motivo}</span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAbierto((v) => !v)}
            data-recorrido="facturacion-errores"
            aria-expanded={abierto}
            className={`inline-flex ${boton}`}
          >
            {abierto ? <CaretUp size={12} /> : <CaretDown size={12} />}
            {abierto ? 'Ocultar' : lista.length > 0 ? (lista.length === 1 ? 'Ver el error' : `Ver los ${lista.length} errores`) : 'Detalles'}
          </button>
          {verFacturas && <Link to="/accounting/facturas" className={`${soloAbierto} ${boton}`}>Ir a Facturación</Link>}
          <button
            type="button"
            onClick={solucionado}
            disabled={trabajando}
            data-recorrido="facturacion-solucionado"
            className={`${soloAbierto} items-center gap-1.5 h-7 px-2.5 rounded bg-destructive text-destructive-foreground text-xs font-semibold hover:bg-destructive/90 disabled:opacity-50`}
          >
            {trabajando ? <ArrowClockwise size={14} className="animate-spin" /> : <CheckCircle size={14} weight="bold" />}
            Marcar como solucionado
          </button>
        </div>
      </div>
      {abierto && (
        <div className="mt-2 border-t border-destructive/20 pt-2 text-xs text-destructive-soft-foreground space-y-1.5">
          <p className="break-words font-semibold">{motivo}{pendientes ? '.' : ''}</p>
          <p>
            No se emiten facturas nuevas. La auditoría no corrige nada: arréglalo y pulsa «Marcar como solucionado»;
            solo se reanuda si vuelve a salir limpia.
            {estado.cola?.cobros
              ? ` En espera, ${cuantos(estado.cola.cobros, 'cobro', 'cobros')} (${euros(estado.cola.importe)}): al reanudar se facturan en orden.`
              : ''}
          </p>
          {/* Sin caja con scroll propio (QA ronda 5): abierta, la lista baja con la página. */}
          {lista.length > 0 && (
            <ul className="space-y-1">
              {lista.map((i, n) => <li key={n} className="break-words">· {i.texto}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
