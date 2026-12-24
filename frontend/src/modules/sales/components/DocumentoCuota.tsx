import { useState } from 'react';
import { Receipt, FileText } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { invoicesApi } from '@/modules/invoices/api/invoices.api';
import EmitirFacturaCobro from '@/modules/invoices/components/EmitirFacturaCobro';
import type { DocumentoDeCuota } from '@/modules/conversions/api/conversions.api';

/*
  EL DOCUMENTO DE CADA CUOTA, EN LA FICHA DE LA VENTA (CRM#1338).

  Antes la columna «Factura» enseñaba el número o «—», y «—» lo mismo quería
  decir «aún no se ha cobrado» que «cobrada y esperando su factura» que «va en
  la factura de toda la venta». Ahora dice cuál de esas es, con su enlace:
    · su factura, o la de toda la venta («por el total»), o la proforma: se abre el PDF;
    · cobrada sin factura: «Emitir factura» (con «Emitir desde la cola»), que
      la emite aquí mismo con su número; sin ese permiso, que espera en la cola
      y la emite administración;
    · pendiente: no lleva documento hasta que se cobra.
  Con proforma y la cuota cobrada, «Emitir factura» convierte la proforma en la
  factura (mismo número): nunca se ofrece «Cobrada», que apuntaría el cobro otra vez.
*/

export default function DocumentoCuota({ doc, conversionId, primera = false, onEmitida }: {
  doc: DocumentoDeCuota;
  conversionId: number;
  /** La primera fila lleva los anclajes del recorrido «Cuotas y facturas». */
  primera?: boolean;
  onEmitida?: () => void;
}) {
  const [emitiendo, setEmitiendo] = useState(false);
  const verPdf = (id?: number) => {
    if (!id) return;
    invoicesApi.openPdf(id).catch((e: unknown) => toast({
      title: 'No se pudo abrir el PDF', description: (e as { message?: string })?.message, variant: 'destructive',
    }));
  };

  const enlace = doc.factura && (
    <button type="button" onClick={() => verPdf(doc.factura?.id)} data-recorrido={primera ? 'cuota-documento' : undefined}
      title="Abrir el PDF"
      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline text-left">
      {doc.tipo === 'proforma' ? <FileText size={12} weight="bold" /> : <Receipt size={12} weight="bold" />}
      {doc.texto}
    </button>
  );

  return (
    <div className="space-y-1" data-testid={`documento-cuota-${doc.cuota_id}`} data-tipo={doc.tipo}>
      {enlace || (
        <span data-recorrido={primera ? 'cuota-documento' : undefined}
          className={`text-[11px] ${doc.tipo === 'sin_factura' ? 'font-semibold text-warning-soft-foreground' : 'text-muted-foreground'}`}>
          {doc.texto}
        </span>
      )}
      {doc.accion === 'emitir' && doc.payment_id && !emitiendo && (
        <button type="button" onClick={() => setEmitiendo(true)} data-recorrido={primera ? 'cuota-documento-accion' : undefined}
          className="block h-7 px-2.5 rounded-md bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-primary/90">
          {doc.tipo === 'proforma' ? 'Emitir factura (desde la proforma)' : 'Emitir factura'}
        </button>
      )}
      {doc.accion === 'en_cola' && (
        <p className="text-[10px] text-muted-foreground" data-recorrido={primera ? 'cuota-documento-accion' : undefined}>
          En la cola de facturación: la emite administración.
        </p>
      )}
      {emitiendo && doc.payment_id && (
        <div className="min-w-[240px] max-w-sm">
          <EmitirFacturaCobro conversionId={conversionId} paymentId={doc.payment_id}
            onEmitida={() => { onEmitida?.(); }} />
        </div>
      )}
    </div>
  );
}
