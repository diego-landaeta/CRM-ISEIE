import { Fragment, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import client from '@/shared/api/client';
import { Eye, ArrowsClockwise } from '@phosphor-icons/react';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';

interface WebhookEvent {
  id: number;
  source: string;
  payload: Record<string, unknown>;
  status: 'success' | 'error' | 'duplicate' | 'sample_captured' | string;
  result_type: string | null;
  result_id: number | null;
  error_message: string | null;
  ip_address: string | null;
  created_at: string;
}

/** Cada estado con su nombre y su color; uno que no se conozca sale tal cual, en gris. */
const ESTADOS: Record<string, { texto: string; tono: 'exito' | 'destructive' | 'aviso' | 'default' }> = {
  success: { texto: 'Correcto', tono: 'exito' },
  error: { texto: 'Error', tono: 'destructive' },
  duplicate: { texto: 'Duplicado', tono: 'aviso' },
  sample_captured: { texto: 'Prueba', tono: 'default' },
};
const RESULTADOS: Record<string, string> = { lead: 'Prospecto', matricula: 'Solicitud' };

export default function EventsHistory({ webhookId }: { webhookId: number }) {
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<number | null>(null);

  async function load() {
    // Sin id no se pide nada: saldría `/forms//events`, que el servidor no conoce.
    if (!webhookId) { setLoading(false); return; }
    setLoading(true);
    try {
      const res = await client.get(`/forms/${webhookId}/events?limit=50`);
      if (res.success) setEvents((res.data as WebhookEvent[]) || []);
    } catch { /* */ }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [webhookId]);

  return (
    <section aria-label="Historial de envíos">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 lg:px-6">
        <h3 className="text-sm font-semibold">Historial de envíos</h3>
        <Button type="button" variant="ghost" size="sm" onClick={load}>
          <ArrowsClockwise size={16} aria-hidden="true" /> Actualizar
        </Button>
      </div>

      {loading ? (
        <p className="px-4 pb-4 text-xs text-muted-foreground lg:px-6">Cargando…</p>
      ) : events.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-muted-foreground lg:px-6">Aún no ha llegado ningún envío a este webhook.</p>
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th className="max-lg:first:pl-4">Fecha</Th>
              <Th>Origen</Th>
              <Th>Estado</Th>
              <Th>Resultado</Th>
              <Th>IP</Th>
              <Th><span className="sr-only">Ver</span></Th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <Fragment key={e.id}>
                <Fila>
                  <Td className="tabular-nums max-lg:first:pl-4">
                    {new Date(e.created_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                  </Td>
                  <Td className="text-muted-foreground">{e.source}</Td>
                  <Td><Badge variant={ESTADOS[e.status]?.tono || 'secondary'}>{ESTADOS[e.status]?.texto || e.status}</Badge></Td>
                  <Td className="py-1.5">
                    {e.result_id ? (
                      // La ficha del prospecto tiene su dirección; la solicitud de admisión no,
                      // y se lleva a la lista (su «/:id» daba «Página no encontrada»).
                      <Link to={e.result_type === 'lead' ? `/leads/${e.result_id}` : '/matriculas'} className="text-primary hover:underline">
                        {RESULTADOS[e.result_type || ''] || e.result_type} #{e.result_id}
                      </Link>
                    ) : e.error_message ? (
                      <span className="block max-w-xs truncate text-destructive" title={e.error_message}>{e.error_message}</span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </Td>
                  <Td className="tabular-nums text-muted-foreground">{e.ip_address || '—'}</Td>
                  <Td className="text-right">
                    <Button type="button" variant="ghost" size="icon" title="Ver lo que llegó" aria-label={`Ver el envío ${e.id}`}
                      aria-expanded={expanded === e.id} onClick={() => setExpanded(expanded === e.id ? null : e.id)}>
                      <Eye size={16} />
                    </Button>
                  </Td>
                </Fila>
                {expanded === e.id && (
                  <tr>
                    <td colSpan={6} className="border-b border-border/60 bg-muted/40 px-4 py-3 lg:px-6">
                      <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(e.payload, null, 2)}</pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </Tabla>
      )}
    </section>
  );
}
