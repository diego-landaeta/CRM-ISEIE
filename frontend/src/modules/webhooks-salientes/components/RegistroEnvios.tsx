import { Fragment, useCallback, useEffect, useState } from 'react';
import { ArrowClockwise, PaperPlaneTilt, CaretDown, CaretRight } from '@phosphor-icons/react';
import Select from '@/shared/components/ui/Select';
import { toast } from '@/shared/hooks/useToast';
import { lista } from '@/shared/lib/lista';
import { cn } from '@/shared/lib/utils';
import {
  webhooksSalientesApi, type EnvioWebhook, type EstadoEnvio, type WebhookSaliente,
} from '../api/webhooksSalientes.api';
import { Fila, Tabla, Td, Th } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';

/**
 * Los últimos envíos: a qué webhook, qué cobro, cómo acabó, con qué código y
 * cuántos intentos. Uno fallido se puede reenviar (con su misma clave, así que
 * quien recibe no lo cuenta dos veces si en realidad le llegó).
 */

const ESTADOS: Record<EstadoEnvio, { texto: string; clase: string }> = {
  enviado: { texto: 'Enviado', clase: 'bg-success-soft text-success-soft-foreground' },
  pendiente: { texto: 'Reintentará', clase: 'bg-warning-soft text-warning-soft-foreground' },
  enviando: { texto: 'Enviando', clase: 'bg-info-soft text-info-soft-foreground' },
  fallido: { texto: 'Fallido', clase: 'bg-destructive-soft text-destructive-soft-foreground' },
};

const fecha = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '—');

interface Props {
  webhooks: WebhookSaliente[];
  /** Cambia cuando hay que releer (una prueba, un webhook nuevo…). */
  version: number;
  /** El webhook elegido desde su tarjeta («Ver envíos»). */
  webhookId: number | null;
  onWebhookId: (id: number | null) => void;
  /** El ámbito elegido arriba: solo los envíos de esa empresa o ese campus (21/10). */
  projectId?: number | null;
  issuerId?: number | null;
}

export default function RegistroEnvios({ webhooks, version, webhookId, onWebhookId, projectId = null, issuerId = null }: Props) {
  const [envios, setEnvios] = useState<EnvioWebhook[]>([]);
  const [estado, setEstado] = useState<EstadoEnvio | ''>('');
  const [cargando, setCargando] = useState(false);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [reenviando, setReenviando] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await webhooksSalientesApi.envios({ webhookId, estado, limit: 50, projectId, issuerId });
      if (r.success) setEnvios(lista<EnvioWebhook>(r.data));
    } catch (e: any) {
      toast({ title: 'No se pudo cargar el registro', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [webhookId, estado, projectId, issuerId]);

  useEffect(() => { cargar(); }, [cargar, version]);

  async function reenviar(e: EnvioWebhook) {
    setReenviando(e.id);
    try {
      const r = await webhooksSalientesApi.reenviar(e.id);
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo');
      const nuevo = r.data as EnvioWebhook;
      toast(nuevo?.estado === 'enviado'
        ? { title: 'Reenviado', description: `El destino contestó ${nuevo.http_status}.` }
        : { title: 'Sigue sin entrar', description: nuevo?.error || 'Se volverá a intentar.', variant: 'destructive' });
      cargar();
    } catch (err: any) {
      toast({ title: 'No se pudo reenviar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setReenviando(null); }
  }

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Últimos envíos</h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <Select<string>
              size="sm"
              value={webhookId ? String(webhookId) : ''}
              onChange={(v) => onWebhookId(v ? Number(v) : null)}
              options={[{ value: '', label: 'Todos los webhooks' }, ...webhooks.map((w) => ({ value: String(w.id), label: w.nombre }))]}
              ariaLabel="Webhook"
            />
          </div>
          <div className="w-40">
            <Select<EstadoEnvio | ''>
              size="sm"
              value={estado}
              onChange={setEstado}
              options={[{ value: '', label: 'Cualquier estado' },
                ...(Object.keys(ESTADOS) as EstadoEnvio[]).map((k) => ({ value: k, label: ESTADOS[k].texto }))]}
              ariaLabel="Estado"
            />
          </div>
          <Button type="button" onClick={cargar} disabled={cargando} title="Actualizar"
            variant="outline">
            <ArrowClockwise size={14} className={cargando ? 'animate-spin' : ''} />
          </Button>
        </div>
      </div>

      {!envios.length ? (
        <p className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          {cargando ? 'Cargando…' : 'Todavía no hay envíos. Saldrán aquí en cuanto se apunte un cobro por transferencia o depósito, o al pulsar «Enviar prueba».'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Tabla envolver={false}>
            <thead>
              <tr>
                <Th className="w-6" />
                <Th>Cuándo</Th>
                <Th>Webhook</Th>
                <Th>Evento</Th>
                <Th>Cobro</Th>
                <Th>Estado</Th>
                <Th>HTTP</Th>
                <Th>Intentos</Th>
                <Th>Detalle</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {envios.map((e) => {
                const est = ESTADOS[e.estado] || ESTADOS.pendiente;
                const desplegado = abierto === e.id;
                return (
                  <Fragment key={e.id}>
                    <Fila>
                      <Td>
                        <button type="button" onClick={() => setAbierto(desplegado ? null : e.id)}
                          aria-label={desplegado ? 'Ocultar el payload' : 'Ver el payload'} aria-expanded={desplegado}
                          className="text-muted-foreground hover:text-foreground">
                          {desplegado ? <CaretDown size={12} /> : <CaretRight size={12} />}
                        </button>
                      </Td>
                      <Td className="tabular-nums">{fecha(e.created_at)}</Td>
                      <Td>{e.webhook_nombre || `#${e.webhook_id}`}</Td>
                      <Td className="font-mono">
                        {e.evento}
                        {e.prueba && (
                          <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium ml-1.5 bg-info-soft font-sans text-info-soft-foreground">Prueba</span>
                        )}
                      </Td>
                      <Td className="tabular-nums">{e.payment_id ? `#${e.payment_id}` : '—'}</Td>
                      <Td>
                        <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium', est.clase)}>{est.texto}</span>
                        {e.estado === 'pendiente' && e.proximo_intento_at && (
                          <span className="mt-0.5 block text-xs text-muted-foreground">a las {fecha(e.proximo_intento_at)}</span>
                        )}
                      </Td>
                      <Td className="tabular-nums">{e.http_status ?? '—'}</Td>
                      <Td className="tabular-nums">{e.intentos}</Td>
                      <Td className="max-w-[18rem]">
                        <span className="block truncate text-muted-foreground" title={e.error || e.respuesta || ''}>
                          {e.error || e.respuesta || (e.enviado_at ? `Entregado ${fecha(e.enviado_at)}` : '—')}
                        </span>
                      </Td>
                      <Td numero>
                        {e.estado === 'fallido' && (
                          <Button type="button" onClick={() => reenviar(e)} disabled={reenviando === e.id}
                            variant="outline" size="sm">
                            <PaperPlaneTilt size={12} /> {reenviando === e.id ? 'Reenviando…' : 'Reenviar'}
                          </Button>
                        )}
                      </Td>
                    </Fila>
                    {desplegado && (
                      <tr className="border-t border-border bg-muted/30">
                        <Td colSpan={10} className="px-3 py-2 whitespace-normal">
                          <p className="mb-1 text-xs text-muted-foreground">
                            Clave de idempotencia: <code>{e.idempotency_key}</code>
                            {e.reenviado_at && ` · reenviado ${fecha(e.reenviado_at)}${e.reenviado_por_nombre ? ` por ${e.reenviado_por_nombre}` : ''}`}
                          </p>
                          <pre className="max-h-72 overflow-auto rounded bg-background p-2 text-[11px] leading-snug">
                            {JSON.stringify(e.payload, null, 2)}
                          </pre>
                        </Td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Tabla>
        </div>
      )}
    </section>
  );
}
