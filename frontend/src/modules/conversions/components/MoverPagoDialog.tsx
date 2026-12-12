import { useEffect, useState, useCallback } from 'react';
import { X, ArrowsLeftRight, Warning, MagnifyingGlass } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { conversionsApi, type Conversion } from '../api/conversions.api';

interface LeadLite {
  id: number;
  nombre: string;
  email?: string | null;
  status?: string;
}

interface PagoAMover {
  id: number;
  importe: number | string;
}

interface Props {
  open: boolean;
  payment: PagoAMover | null;
  /** Venta de origen (se excluye de los resultados como destino posible). */
  currentConversionId: number | null;
  projectId: number | null;
  onClose: () => void;
  onMoved?: (result: { payment_id: number; importe: number; origen_id: number; destino_id: number }) => void;
}

// Diálogo «unir el cobro a otra venta»: buscar alumno → elegir su venta destino →
// comentario obligatorio (no se guarda, es solo fricción/documentación en pantalla
// antes de un cambio que no tiene deshacer directo) → confirmar (CRM#1433 / CRM-ISEIE#1024).
export default function MoverPagoDialog({ open, payment, currentConversionId, projectId, onClose, onMoved }: Props) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<LeadLite[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedLead, setSelectedLead] = useState<LeadLite | null>(null);
  const [ventas, setVentas] = useState<Conversion[]>([]);
  const [loadingVentas, setLoadingVentas] = useState(false);
  const [selectedVenta, setSelectedVenta] = useState<Conversion | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setSearch(''); setResults([]); setSelectedLead(null);
      setVentas([]); setSelectedVenta(null); setComment('');
    }
  }, [open]);

  const runSearch = useCallback(async (q: string) => {
    if (!projectId || q.length < 3) { setResults([]); return; }
    setLoading(true);
    try {
      if (q.includes('@')) {
        const r = await client.get(`/leads/lookup-by-email?email=${encodeURIComponent(q)}&projectId=${projectId}`);
        if (r.success) setResults(r.data || []);
      } else {
        const r = await client.get(`/leads?projectId=${projectId}&search=${encodeURIComponent(q)}&limit=10&includeConverted=true`);
        if (r.success) setResults((r.data || []) as LeadLite[]);
      }
    } catch { setResults([]); }
    finally { setLoading(false); }
  }, [projectId]);

  useEffect(() => {
    const t = setTimeout(() => runSearch(search), 400);
    return () => clearTimeout(t);
  }, [search, runSearch]);

  async function pickLead(lead: LeadLite) {
    setSelectedLead(lead);
    setSelectedVenta(null);
    setVentas([]);
    setLoadingVentas(true);
    try {
      const r = await conversionsApi.byLead(lead.id);
      if (r.success) {
        setVentas((r.data || []).filter(v => v.id !== currentConversionId));
      }
    } catch {
      toast({ title: 'Error al cargar las ventas del alumno', variant: 'destructive' });
    } finally {
      setLoadingVentas(false);
    }
  }

  async function handleMove() {
    if (!payment || !selectedVenta) {
      toast({ title: 'Selecciona la venta destino', description: 'Busca el alumno y elige a qué venta se mueve el cobro.', variant: 'destructive' });
      return;
    }
    if (comment.trim().length < 3) {
      toast({ title: 'Comentario obligatorio', description: 'Mínimo 3 caracteres explicando por qué se mueve este cobro.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const res = await conversionsApi.movePayment(payment.id, selectedVenta.id);
      if (res.success) {
        toast({
          title: 'Cobro movido',
          description: `El cobro de ${Number(payment.importe).toFixed(2)} € ahora es de la venta #${selectedVenta.id}.`,
        });
        onMoved?.(res.data);
        onClose();
      } else {
        toast({ title: 'Error al mover el cobro', description: 'Respuesta inesperada del servidor', variant: 'destructive' });
      }
    } catch (err: any) {
      toast({ title: 'Error al mover el cobro', description: err?.data?.error || err?.message || 'fallo desconocido', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  if (!open || !payment) return null;

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" className="relative bg-card sm:rounded-lg border border-border w-full max-w-xl flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-border flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-info-soft text-info flex items-center justify-center flex-shrink-0">
            <ArrowsLeftRight size={18} weight="regular" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-base">Unir cobro a otra venta</h3>
            <p className="text-xs text-muted-foreground truncate">
              Cobro de <strong>{Number(payment.importe).toFixed(2)} €</strong> — se quitará de esta venta
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="bg-warning-soft border border-warning/30 rounded-md p-3 text-[11px] text-warning flex gap-2">
            <Warning size={14} weight="duotone" className="flex-shrink-0 mt-0.5" />
            <span>El cobro pasará a contar para la venta destino (se recalcula lo cobrado en las dos ventas). Si el cobro ya tiene factura o está enlazado a una cuota ya cobrada, no se podrá mover.</span>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Buscar el alumno de la venta destino</label>
            <div className="relative">
              <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ej: vito o victoriano@email.com"
                className="w-full h-10 pl-9 pr-3 rounded-md border border-border bg-muted/40 text-sm"
                autoFocus
              />
            </div>
            {loading && <p className="text-[11px] text-muted-foreground mt-1">Buscando…</p>}
          </div>

          {results.length > 0 && !selectedLead && (
            <div className="border border-border rounded-md max-h-48 overflow-y-auto divide-y divide-border">
              {results.map(r => (
                <button
                  key={r.id} type="button"
                  onClick={() => pickLead(r)}
                  className="w-full text-left px-3 py-2 text-sm hover:bg-muted"
                >
                  <p className="font-semibold">{r.nombre} <span className="text-[10px] text-muted-foreground">#{r.id}</span></p>
                  <p className="text-[11px] text-muted-foreground">{r.email || 'Sin email'} · {r.status || ''}</p>
                </button>
              ))}
            </div>
          )}

          {selectedLead && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Ventas de {selectedLead.nombre}</label>
                <button type="button" onClick={() => { setSelectedLead(null); setVentas([]); setSelectedVenta(null); }}
                  className="text-[11px] text-info hover:underline">Cambiar alumno</button>
              </div>
              {loadingVentas && <p className="text-[11px] text-muted-foreground">Cargando ventas…</p>}
              {!loadingVentas && ventas.length === 0 && (
                <p className="text-[11px] text-muted-foreground">Este alumno no tiene otras ventas.</p>
              )}
              {ventas.length > 0 && (
                <div className="border border-border rounded-md max-h-48 overflow-y-auto divide-y divide-border">
                  {ventas.map(v => (
                    <button
                      key={v.id} type="button"
                      onClick={() => setSelectedVenta(v)}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-muted ${selectedVenta?.id === v.id ? 'bg-primary/10' : ''}`}
                    >
                      <p className="font-semibold">{v.producto_contratado} <span className="text-[10px] text-muted-foreground">#{v.id}</span></p>
                      <p className="text-[11px] text-muted-foreground">
                        {v.fecha_conversion} · Total {Number(v.importe_total).toFixed(2)} € · Cobrado {Number(v.importe_pagado).toFixed(2)} €
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedVenta && (
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Comentario (obligatorio)</label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={3}
                placeholder="Ej: El alumno pagó en la venta equivocada, es el mismo curso con otra matrícula."
                className="w-full px-3 py-2 rounded-md border border-border bg-card text-sm resize-none"
                minLength={3}
                required
              />
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-border bg-muted/20">
          <button onClick={onClose} disabled={saving}
            className="h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50">
            Cancelar
          </button>
          <button
            onClick={handleMove}
            disabled={saving || !selectedVenta || comment.trim().length < 3}
            className="h-9 px-4 rounded-md bg-info text-info-foreground text-sm font-semibold hover:bg-info/90 disabled:opacity-50 inline-flex items-center gap-2"
          >
            <ArrowsLeftRight size={14} weight="bold" />
            {saving ? 'Moviendo…' : 'Mover cobro'}
          </button>
        </div>
      </div>
    </div>
  );
}  