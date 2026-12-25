import { useId, useState } from 'react';
import { invoicesApi, esFacturaEmitida } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';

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
  const id = useId();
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
    <Dialogo open onClose={onClose} bloqueado={working} focoEnCancelar capa="z-[85]"
      titulo="Devolver a la cola de facturación"
      ayuda={`${invoice.codigo} · ${invoice.cliente_nombre} · ${fmt(invoice.total)}`}
      cancelar={pega ? 'Cerrar' : 'Cancelar'}
      accion={pega ? undefined : { texto: working ? 'Devolviendo…' : 'Devolver a la cola', onClick: devolver, disabled: working || !valido, tono: 'peligro' }}>
      {pega ? (
        <div role="alert" className="space-y-1 rounded-md border border-warning/40 bg-warning-soft p-3 text-sm text-warning-soft-foreground">
          <p className="font-medium">No se puede devolver a la cola</p>
          <p>{pega}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Para una factura <strong className="font-medium text-foreground">mal emitida</strong> que todavía no se ha enviado al cliente. Se borra y su
            número queda libre; la venta y el cobro no se tocan: el cobro vuelve a «Pendientes de facturar» y la
            factura buena sale con el mismo número. Si la factura automática está encendida, la de esa venta queda
            en pausa hasta que corrijas los datos fiscales en la venta. No se puede deshacer.
          </p>
          <Field label="Qué estaba mal" htmlFor={`${id}-motivo`} hint="Indica el motivo para poder devolverla a la cola."
            error={!valido && motivo.length > 0 ? 'Escribe el motivo (al menos 3 letras).' : undefined}>
            <textarea id={`${id}-motivo`} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
              placeholder="Por ejemplo: datos fiscales vacíos, a nombre de quien no era, importe equivocado…"
              className={cn(inputClass, 'h-auto resize-none py-2')} />
          </Field>
          <p className="text-sm text-muted-foreground">Queda en el Registro: quién, cuándo, la factura, el importe, el cobro y el motivo.</p>
        </>
      )}
    </Dialogo>
  );
}
