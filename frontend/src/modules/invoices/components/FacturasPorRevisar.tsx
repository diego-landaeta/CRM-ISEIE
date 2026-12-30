import { formatDateNumeric } from '@/shared/lib/format';
import { Button } from '@/shared/components/ui/button';
import { Plegado, FilaPendiente } from './Plegado';
import type { Invoice } from '../api/invoices.api';

export type FacturaPendienteAnular = Pick<Invoice, 'id' | 'codigo' | 'total' | 'fecha_emision' | 'cliente_nombre'> & { abonado: number | string };

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
const fmtDate = (s: string | null) => s ? formatDateNumeric(s) : '—';

/**
 * «Facturas por revisar» (CRM-ISEIE#1025): facturas con un abono por el
 * total pero sin marcar anuladas — el hueco histórico de antes de que
 * existiera el auto-marcado al rectificar. No incluye proformas (lo filtra
 * el backend). El motivo de la marca es fijo, así que no hay diálogo: un
 * solo clic llama a `onMarcar` y quien la use hace la llamada real y el
 * refresco.
 */
export default function FacturasPorRevisar({ items, onMarcar }: {
  items: FacturaPendienteAnular[];
  onMarcar: (id: number, codigo: string | null) => void;
}) {
  if (items.length === 0) return null;
  return (
    <Plegado testid="facturas-por-revisar" titulo="Facturas por revisar" cuantos={items.length}
      importe={fmt(items.reduce((s, f) => s + Number(f.total || 0), 0))}>
      <p className="px-4 pb-2 text-sm text-muted-foreground lg:px-6">
        Un abono cubre el total, pero la factura no quedó marcada «Anulada». Revísala y, si procede, márcala.
      </p>
      <ul>
        {items.map((f) => (
          <FilaPendiente key={f.id} nombre={f.codigo || `#${f.id}`}
            detalle={[fmtDate(f.fecha_emision), f.cliente_nombre, `Abonado ${fmt(Number(f.abonado))}`].filter(Boolean).join(' · ')}
            importe={fmt(Number(f.total))}>
            <Button variant="outline" size="sm" onClick={() => onMarcar(f.id, f.codigo)}
              title="Marcar esta factura como Anulada: ya tiene un abono por el total">
              Marcar como Anulada
            </Button>
          </FilaPendiente>
        ))}
      </ul>
    </Plegado>
  );
}
