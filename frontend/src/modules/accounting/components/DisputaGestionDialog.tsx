import { useCallback, useEffect, useId, useState } from 'react';
import { ArrowSquareOut } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { Button } from '@/shared/components/ui/button';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/hooks/useToast';

/*
  LLEVAR UNA DISPUTA (CRM#1437, encargo de Carlos del 07/12).

  Quién la lleva, si ya se respondió en Stripe y las notas internas, con el
  historial de quién hizo qué. Todo esto es del CRM: a Stripe no se le manda
  nada, la respuesta se sigue dando allí (el enlace está arriba).
*/

export interface DisputaResumen {
  id: number;
  customer_name: string | null;
  customer_email: string | null;
  proyecto: string;
  importe: string;
  stripe_url: string;
}

interface Evento { id: number; tipo: string; texto: string | null; created_at: string; quien: string | null }
interface Detalle {
  id: number;
  responsable_id: number | null;
  respondida_at: string | null;
  historial: Evento[];
  candidatos: { id: number; nombre: string }[];
}

const cuando = (f: string) => new Date(f).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Una línea del historial, en castellano. */
export function textoDelEvento(e: Pick<Evento, 'tipo' | 'texto'>): string {
  if (e.tipo === 'responsable') return e.texto ? `La lleva ${e.texto}` : 'Sin responsable';
  if (e.tipo === 'respondida') return 'Marcada como respondida en Stripe';
  if (e.tipo === 'no_respondida') return 'Desmarcada: sin responder';
  return e.texto || '';
}

const errorDe = (e: unknown, def: string) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || def;
};

export default function DisputaGestionDialog({ disputa, onClose, onCambio }: {
  disputa: DisputaResumen;
  onClose: () => void;
  /** Para que la lista refresque responsable, «respondida» y notas al cerrar. */
  onCambio: () => void;
}) {
  const tituloId = useId();
  const [d, setD] = useState<Detalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [nota, setNota] = useState('');
  const [cambio, setCambio] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await client.get<Detalle>(`/stripe-payments/disputas/${disputa.id}`);
      if (r.success) setD(r.data as Detalle);
      else setError((r as { error?: string }).error || 'No se pudo cargar la disputa');
    } catch (e) { setError(errorDe(e, 'No se pudo cargar la disputa')); }
  }, [disputa.id]);
  useEffect(() => { cargar(); }, [cargar]);

  function cerrar() {
    if (cambio) onCambio();
    onClose();
  }

  async function enviar(fn: () => Promise<{ success: boolean; data?: unknown; error?: string }>, queHace: string) {
    setGuardando(true);
    try {
      const r = await fn();
      if (r.success) { setD(r.data as Detalle); setCambio(true); return true; }
      toast({ title: `No se pudo ${queHace}`, description: r.error || '', variant: 'destructive' });
    } catch (e) {
      toast({ title: `No se pudo ${queHace}`, description: errorDe(e, 'El servidor no ha respondido.'), variant: 'destructive' });
    } finally { setGuardando(false); }
    return false;
  }

  // Se ve al momento; si el servidor no lo acepta, se vuelve a lo que hay guardado.
  async function cambiar(body: { responsableId?: number | null; respondida?: boolean }, queHace: string) {
    setD((p) => (p ? {
      ...p,
      ...(body.responsableId !== undefined ? { responsable_id: body.responsableId } : {}),
      ...(body.respondida !== undefined ? { respondida_at: body.respondida ? new Date().toISOString() : null } : {}),
    } : p));
    if (!(await enviar(() => client.patch(`/stripe-payments/disputas/${disputa.id}`, body), queHace))) cargar();
  }

  async function anotar() {
    const texto = nota.trim();
    if (!texto) return;
    if (await enviar(() => client.post(`/stripe-payments/disputas/${disputa.id}/notas`, { texto }), 'guardar la nota')) setNota('');
  }

  const cliente = disputa.customer_name || disputa.customer_email || 'Cliente sin nombre';

  return (
    <Dialogo open onClose={cerrar} bloqueado={guardando} ancho="lg" titulo={`Disputa de ${cliente}`} cancelar={false}
      ayuda={(
        <>
          {disputa.importe} · {disputa.proyecto}
          <a href={disputa.stripe_url} target="_blank" rel="noopener noreferrer" className="mt-0.5 flex w-fit items-center gap-1 text-primary hover:underline">
            Responderla en Stripe <ArrowSquareOut size={12} weight="bold" />
          </a>
        </>
      )}>
          {error && (
            <div role="alert" className="border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground rounded-md p-3 text-sm flex flex-wrap items-center gap-2">
              <span>{error}</span>
              <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
            </div>
          )}
          {!d && !error && <div className="h-32 rounded-md bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando la disputa" />}

          {d && (
            <>
              <Field label="La lleva" htmlFor={`${tituloId}-lleva`}>
                <select id={`${tituloId}-lleva`} value={d.responsable_id ?? ''} disabled={guardando} data-autofocus
                  onChange={(e) => cambiar({ responsableId: e.target.value ? Number(e.target.value) : null }, 'cambiar quién la lleva')}
                  className={inputClass}>
                  <option value="">Nadie todavía</option>
                  {d.candidatos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </Field>

              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={Boolean(d.respondida_at)} disabled={guardando}
                  onChange={(e) => cambiar({ respondida: e.target.checked }, e.target.checked ? 'marcarla como respondida' : 'desmarcarla')}
                  className="mt-0.5 h-4 w-4" />
                <span>
                  <span className="font-medium">Ya respondida en Stripe</span>
                  <span className="block text-xs text-muted-foreground">Marcada, no llega el aviso de que vence. Stripe no se entera: solo es para el equipo.</span>
                </span>
              </label>

              <Field label="Nota interna" htmlFor={`${tituloId}-nota`}>
                <textarea id={`${tituloId}-nota`} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={2000} rows={3}
                  placeholder="Qué se ha hecho, qué falta, con quién se ha hablado…"
                  className={cn(inputClass, 'h-auto resize-none py-2')} />
                <div className="mt-2 flex justify-end">
                  <Button onClick={anotar} disabled={guardando || !nota.trim()}>{guardando ? 'Guardando…' : 'Añadir nota'}</Button>
                </div>
              </Field>

              <section aria-labelledby={`${tituloId}-hist`}>
                <h3 id={`${tituloId}-hist`} className="text-sm font-semibold mb-1.5">Historial</h3>
                {d.historial.length === 0
                  ? <p className="text-xs text-muted-foreground">Nadie la ha tocado todavía.</p>
                  : (
                    <ol className="space-y-2 text-sm">
                      {d.historial.map((e) => (
                        <li key={e.id} className="border-l-2 border-border pl-2">
                          <p className={e.tipo === 'nota' ? 'whitespace-pre-wrap break-words' : 'text-muted-foreground'}>{textoDelEvento(e)}</p>
                          <p className="text-xs text-muted-foreground">{e.quien || 'Alguien que ya no está'} · {cuando(e.created_at)}</p>
                        </li>
                      ))}
                    </ol>
                  )}
              </section>
            </>
          )}
    </Dialogo>
  );
}
