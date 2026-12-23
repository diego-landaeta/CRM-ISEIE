import { useState } from 'react';
import { ArrowUUpLeft } from '@phosphor-icons/react';
import { invoicesApi, esFacturaEmitida } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';

const fmt = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

/** La frase de ayuda del botón (CRM#1301). */
export const AYUDA_DEVOLVER_A_COLA =
  'Devolver a la cola de facturación: borra esta factura, que no se ha enviado, libera su número y su cobro vuelve a «Pendientes de facturar» para emitir la buena con el mismo número.';

/** Y la de cuando no es la última de su serie: el botón no sale. */
export const NO_ES_LA_ULTIMA =
  'No es la última de su serie: devolverla a la cola dejaría un hueco en la numeración. Pide a administración que la anule.';

type ParaDecidir = Pick<Invoice, 'tipo' | 'estado' | 'numero' | 'sent_at' | 'anulada_at'
  | 'es_ultima_de_serie' | 'tiene_abono' | 'en_mi_alcance'>;

/**
 * ¿Se le ofrece «Devolver a la cola» a esta factura? (CRM#1301)
 *
 *  · 'si'               → sale el botón;
 *  · 'no_es_la_ultima'  → no sale, y una frase dice que la anule administración;
 *  · null               → nada (enviada, con abono, no es de sus ventas…).
 *
 * La misma regla que `motivoParaNoEliminarPorError` con `devolverACola` en el
 * servidor, que es quien decide: esto solo evita ofrecer lo que diría que no.
 */
export function devolverAColaEstado(inv: ParaDecidir): 'si' | 'no_es_la_ultima' | null {
  if (!esFacturaEmitida(inv) || inv.tipo !== 'normal') return null;
  if (inv.sent_at || inv.estado === 'enviada' || inv.estado === 'cancelada') return null;
  if (inv.anulada_at || inv.tiene_abono) return null;
  if (inv.en_mi_alcance === false) return null;
  return inv.es_ultima_de_serie === false ? 'no_es_la_ultima' : 'si';
}

/*
  DEVOLVER A LA COLA DE FACTURACIÓN (CRM#1301, Diego 30/11/2026: «que las
  gestoras puedan eliminarla y que la devuelvan a cola de facturación»).

  Para la factura mal emitida (datos del cliente vacíos, a quien no era) que aún
  no se ha enviado y es la última de su serie. Pide el motivo, que queda en el
  Registro. La factura se borra y su número queda libre; la venta y el cobro no
  se tocan: el cobro vuelve a «Pendientes de facturar» y la buena sale con el
  mismo número. Si el servidor dice que no (otra salió entretanto, ya se envió),
  lo explica: hay que pedir a administración que la anule.
*/
export default function DevolverAColaDialog({ invoice, onClose, onDevuelta }: {
  invoice: Invoice; onClose: () => void; onDevuelta: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [working, setWorking] = useState(false);
  const [pega, setPega] = useState<string | null>(
    () => (devolverAColaEstado(invoice) === 'no_es_la_ultima' ? NO_ES_LA_ULTIMA : null));
  const valido = motivo.trim().length >= 3;

  async function devolver() {
    if (!valido || pega) return;
    setWorking(true);
    try {
      const res = await invoicesApi.devolverACola(invoice.id, motivo.trim());
      if (res.success) {
        // Con la factura automática, la de esa venta queda en pausa: no vuelve a
        // salir sola con los mismos datos hasta que se corrijan (CRM#1301).
        const enPausa = !!(res.data as { factura_automatica_en_pausa?: boolean } | undefined)?.factura_automatica_en_pausa;
        toast({
          title: `✓ ${invoice.codigo || 'Factura'} devuelta a la cola`,
          description: enPausa
            ? 'Su cobro está en «Pendientes de facturar», en pausa: corrige los datos fiscales en la venta y la factura sale sola con el mismo número.'
            : 'Su cobro está otra vez en «Pendientes de facturar» y su número, libre. Queda en el Registro.',
        });
        onDevuelta();
      } else {
        setPega((res as { error?: string }).error || 'No se pudo devolver a la cola.');
      }
    } catch (e: unknown) {
      const err = e as { status?: number; data?: { error?: string; code?: string }; message?: string };
      if (err?.data?.code === 'NO_SE_PUEDE_DEVOLVER' || err?.status === 403) {
        setPega(err.data?.error || 'No se puede devolver a la cola: pide a administración que la anule.');
      } else {
        toast({ title: 'No se pudo devolver a la cola', description: err?.data?.error || err?.message, variant: 'destructive' });
      }
    } finally { setWorking(false); }
  }

  return (
    <div className="fixed inset-0 z-[85] bg-black/50 flex items-center justify-center p-4" onClick={() => !working && onClose()}>
      <div role="dialog" aria-labelledby="devolver-cola-titulo"
        className="bg-card rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-border">
          <h3 id="devolver-cola-titulo" className="font-semibold text-base flex items-center gap-2">
            <ArrowUUpLeft size={18} weight="bold" /> Devolver a la cola de facturación
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">{invoice.codigo} · {invoice.cliente_nombre} · {fmt(invoice.total)}</p>
        </div>
        <div className="p-4 space-y-3 text-sm">
          {pega ? (
            <div role="alert" className="rounded-md border border-warning/40 bg-warning-soft p-3 text-xs text-warning-soft-foreground space-y-1">
              <p className="font-semibold">No se puede devolver a la cola</p>
              <p>{pega}</p>
            </div>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                Para una factura <strong>mal emitida</strong> que todavía no se ha enviado al cliente. Se borra y su
                número queda libre; la venta y el cobro no se tocan: el cobro vuelve a «Pendientes de facturar» y la
                factura buena sale con el mismo número. Si la factura automática está encendida, la de esa venta queda
                en pausa hasta que corrijas los datos fiscales en la venta. No se puede deshacer.
              </p>
              <label className="space-y-1 block">
                <span className="text-xs font-medium">Qué estaba mal</span>
                <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
                  placeholder="Por ejemplo: datos fiscales vacíos, a nombre de quien no era, importe equivocado…"
                  className="w-full px-2 py-1.5 rounded-md border border-border bg-background text-sm resize-none" />
              </label>
              {!valido && motivo.length > 0 && (
                <p className="text-xs text-destructive">Escribe el motivo (al menos 3 letras).</p>
              )}
              <p className="text-[11px] text-muted-foreground">Queda en el Registro: quién, cuándo, la factura, el importe, el cobro y el motivo.</p>
            </>
          )}
        </div>
        <div className="p-3 border-t border-border flex justify-end gap-2 bg-muted/20">
          <button onClick={onClose} disabled={working} className="h-9 px-3 rounded-md border border-border bg-card text-sm">
            {pega ? 'Cerrar' : 'Cancelar'}
          </button>
          {!pega && (
            <button onClick={devolver} disabled={working || !valido}
              title={valido ? AYUDA_DEVOLVER_A_COLA : 'Indica el motivo para poder devolverla a la cola'}
              className="h-9 px-3 rounded-md bg-warning text-warning-foreground text-sm font-semibold hover:bg-warning/90 disabled:opacity-50 inline-flex items-center gap-1.5">
              <ArrowUUpLeft size={14} weight="bold" /> {working ? 'Devolviendo…' : 'Devolver a la cola'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
