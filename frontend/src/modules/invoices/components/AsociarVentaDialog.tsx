import { useEffect, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice, LeadConversion } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { formatDate } from '@/shared/lib/format';

const fmt = (n: number | string | null) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

interface ClienteHit { id: number; nombre: string; email?: string | null; telefono?: string | null; identificacion_fiscal?: string | null }

// Lo que trae la factura para buscar a su cliente: el NIF, si no el correo, si no el nombre.
export function busquedaInicial(invoice: Pick<Invoice, 'cliente_nif' | 'cliente_email' | 'cliente_nombre'>): string {
  return [invoice.cliente_nif, invoice.cliente_email, invoice.cliente_nombre]
    .map((v) => String(v ?? '').trim())
    .find((v) => v && v !== '—') || '';
}

// Opción B: asociar una factura YA existente a una venta (conversión) del cliente.
// Útil cuando el admin (Adriana) crea una factura suelta y luego la vincula a la venta.
//
// SIN CLIENTE (21/12/2026, abono 1654 de la proforma 1645): la factura no tiene
// cliente ni venta, y se quedaba en «Esta factura no tiene cliente vinculado»
// sin poder asociarla. Ahora se busca al cliente (NIF, correo o nombre; entre
// los que tienen ventas) y se elige su venta. El servidor le pone el cliente de
// esa venta.
export default function AsociarVentaDialog({ invoice, onClose, onSaved }: { invoice: Invoice; onClose: () => void; onSaved: () => void }) {
  const sinCliente = !invoice.lead_id;
  const [leadId, setLeadId] = useState<number | null>(invoice.lead_id ?? null);
  const [elegido, setElegido] = useState<ClienteHit | null>(null);
  const [busca, setBusca] = useState(() => (sinCliente ? busquedaInicial(invoice) : ''));
  const [hits, setHits] = useState<ClienteHit[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [ventas, setVentas] = useState<LeadConversion[]>([]);
  const [sel, setSel] = useState<number | null>(invoice.conversion_id ?? null);
  const [loading, setLoading] = useState(!sinCliente);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let cancel = false;
    (async () => {
      if (!leadId) { setVentas([]); setLoading(false); return; }
      setLoading(true);
      try {
        const res = await invoicesApi.leadFiscalData(leadId);
        if (!cancel && res.success && res.data) setVentas(res.data.conversiones || []);
      } catch { /* noop */ } finally { if (!cancel) setLoading(false); }
    })();
    return () => { cancel = true; };
  }, [leadId]);

  // Buscar al cliente: solo sin cliente y mientras no se ha elegido uno.
  useEffect(() => {
    if (!sinCliente || elegido) return;
    const termino = busca.trim();
    if (termino.length < 2) { setHits(null); return; }
    let cancel = false;
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const campus = invoice.project_id ? `projectId=${invoice.project_id}&` : '';
        const res = await client.get<ClienteHit[]>(`/leads?${campus}search=${encodeURIComponent(termino)}&conConversion=true&porNif=true&limit=8`);
        if (!cancel) setHits(res.success ? (res.data || []) : []);
      } catch { if (!cancel) setHits([]); } finally { if (!cancel) setBuscando(false); }
    }, 250);
    return () => { cancel = true; clearTimeout(t); };
  }, [busca, sinCliente, elegido, invoice.project_id]);

  function elegir(h: ClienteHit) {
    setElegido(h);
    setLeadId(h.id);
    setSel(null);
  }

  function cambiarCliente() {
    setElegido(null);
    setLeadId(null);
    setSel(null);
  }

  async function guardar() {
    if (!sel) return;
    setWorking(true);
    try {
      const res = await invoicesApi.asociarVenta(invoice.id, sel);
      if (res.success) { toast({ title: 'Factura asociada a la venta' }); onSaved(); }
      else toast({ title: 'Error', description: (res as { error?: string }).error || 'No se pudo asociar', variant: 'destructive' });
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo asociar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setWorking(false); }
  }

  return (
    <Dialogo open onClose={onClose} bloqueado={working} focoEnCancelar={!sinCliente}
      titulo={`Asociar a una venta — Factura Nº ${invoice.codigo || ''}`}
      ayuda={<>Vincula esta factura a una venta del cliente <strong className="font-medium text-foreground">{elegido?.nombre || invoice.cliente_nombre}</strong>.</>}
      accion={{ texto: working ? 'Asociando…' : 'Asociar', onClick: guardar, disabled: working || !sel || sel === invoice.conversion_id }}>
      {sinCliente && !elegido && (
        <div className="space-y-3">
          <p className="text-sm text-warning-soft-foreground">Esta factura no tiene cliente vinculado: búscalo por NIF, correo o nombre y elige su venta.</p>
          <Field label="Buscar al cliente" htmlFor="asociar-venta-buscar">
            <div className="relative">
              <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input id="asociar-venta-buscar" data-autofocus autoComplete="off" value={busca} onChange={(e) => setBusca(e.target.value)}
                placeholder="NIF, correo o nombre" className={cn(inputClass, 'pl-8')} />
            </div>
          </Field>
          {buscando ? <p className="text-sm text-muted-foreground">Buscando…</p>
            : hits === null ? null
            : hits.length === 0 ? <p className="text-sm text-warning-soft-foreground">Ningún cliente con ventas coincide con «{busca.trim()}».</p>
            : (
              <ul className="divide-y divide-border rounded-md border border-border text-sm" aria-label="Clientes encontrados">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => elegir(h)} className="block w-full px-3 py-2 text-left hover:bg-muted/40">
                      <span className="font-medium">{h.nombre}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[h.identificacion_fiscal, h.email, h.telefono].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
      {sinCliente && elegido && (
        <p className="text-sm">
          <span className="text-muted-foreground">Cliente:</span> <strong className="font-medium">{elegido.nombre}</strong>{' '}
          <button type="button" onClick={cambiarCliente} className="text-primary underline">Cambiar</button>
        </p>
      )}
      {leadId && (loading ? <p className="text-sm text-muted-foreground">Cargando ventas…</p>
        : ventas.length === 0 ? <p className="text-sm text-warning-soft-foreground">El cliente no tiene ventas registradas.</p>
        : (
          <div role="radiogroup" aria-label="Ventas del cliente" className="space-y-2 text-sm">
            {ventas.map((v) => (
              <label key={v.id} className={cn('flex cursor-pointer items-start gap-2 rounded-md border p-2', sel === v.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40')}>
                <input type="radio" name="venta" checked={sel === v.id} onChange={() => setSel(v.id)} className="mt-1" />
                <span>
                  <span className="font-medium">{v.producto_contratado || v.producto_nombre || 'Venta'}</span>
                  <span className="block text-xs text-muted-foreground">
                    {fmt(v.importe_total)} · {v.fecha_conversion ? formatDate(v.fecha_conversion) : 'Sin fecha'}
                    {invoice.conversion_id === v.id ? ' · (actual)' : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ))}
    </Dialogo>
  );
}
