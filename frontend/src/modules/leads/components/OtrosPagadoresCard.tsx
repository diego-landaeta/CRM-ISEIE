import { useCallback, useEffect, useId, useState } from 'react';
import { Users, Trash, CreditCard, CheckCircle, X } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { formatCurrency, formatDate } from '@/shared/lib/format';

/*
  QUIÉN MÁS PAGA POR ESTE ALUMNO (CRM#1438).

  Un familiar o la empresa paga con su tarjeta y su correo: el pago de Stripe
  llegaba con un correo que no era el de la ficha y se quedaba sin asociar, y
  el alumno salía con la cuota «vencida». Aquí se apuntan esos correos; desde
  entonces sus pagos se asocian solos (y los de antes, al guardarlo).

  Debajo, los pagos sin asociar que el CRM cree que son de una venta de esta
  ficha (el aviso a la comercial): se apuntan con un clic o se dice que no.
*/

export interface Pagador { id: number; email: string; nota: string | null; creado_por: string | null }
export interface Sugerido { id: number; importe: number; fecha: string; titular: string | null; correo: string | null; conversion_id: number; programa: string | null }
interface Datos { pagadores: Pagador[]; sugeridos: Sugerido[] }

const FORMA_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Lo que llega del servidor, con listas siempre (aunque falte alguna). */
const listas = (d: Partial<Datos> | null | undefined): Datos => ({
  pagadores: Array.isArray(d?.pagadores) ? d!.pagadores : [],
  sugeridos: Array.isArray(d?.sugeridos) ? d!.sugeridos : [],
});

const errorDe = (e: unknown, def: string) => {
  const err = e as { status?: number; data?: { error?: string } };
  if (!err?.status || err.status >= 500) return 'El servidor no ha respondido.';
  return err?.data?.error || def;
};

export default function OtrosPagadoresCard({ leadId, emailDeLaFicha }: { leadId: number; emailDeLaFicha?: string | null }) {
  const { can } = usePermission();
  const puedeVer = can('leads.view');
  const puedeEditar = can('leads.edit');
  const puedeApuntar = can('stripe.apuntar_sugerido');
  const id = useId();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [quitando, setQuitando] = useState<Pagador | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await client.get<Datos>(`/stripe-payments/ficha/${leadId}/pagadores`);
      if (r?.success) setDatos(listas(r.data as Partial<Datos>));
      else setError((r as { error?: string } | undefined)?.error || 'No se pudieron cargar');
    } catch (e) { setError(errorDe(e, 'No se pudieron cargar')); }
  }, [leadId]);
  useEffect(() => { if (puedeVer) cargar(); }, [cargar, puedeVer]);

  if (!puedeVer) return null;

  const limpio = email.trim().toLowerCase();
  const correoMalo = limpio.length > 0 && !FORMA_CORREO.test(limpio);
  const esElDeLaFicha = !!limpio && limpio === (emailDeLaFicha || '').trim().toLowerCase();

  async function anadir(ev: React.FormEvent) {
    ev.preventDefault();
    if (!limpio || correoMalo || esElDeLaFicha) return;
    setGuardando(true);
    try {
      const r = await client.post<Datos & { asociados: number }>(`/stripe-payments/ficha/${leadId}/pagadores`, { email: limpio, nota: nota.trim() || null });
      if (r.success) {
        const d = r.data as Datos & { asociados: number };
        setDatos((prev) => listas({ pagadores: d.pagadores, sugeridos: prev?.sugeridos }));
        setEmail(''); setNota('');
        toast({
          title: 'Pagador apuntado',
          description: d.asociados ? `Se ha${d.asociados === 1 ? '' : 'n'} asociado ${d.asociados} pago${d.asociados === 1 ? '' : 's'} que ya había con ese correo.` : 'Sus próximos pagos se asociarán solos.',
        });
        if (d.asociados) window.dispatchEvent(new CustomEvent('ventas:cambiadas'));
      } else {
        toast({ title: 'No se pudo apuntar', description: (r as { error?: string }).error || '', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'No se pudo apuntar', description: errorDe(e, 'Revisa el correo.'), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  async function quitar() {
    if (!quitando) return;
    setGuardando(true);
    try {
      const r = await client.delete<Datos>(`/stripe-payments/ficha/${leadId}/pagadores/${quitando.id}`);
      if (r.success) {
        setDatos((prev) => listas({ pagadores: (r.data as Partial<Datos>)?.pagadores, sugeridos: prev?.sugeridos }));
        toast({ title: 'Pagador quitado', description: 'Lo que ya se asoció se queda donde está.' });
        setQuitando(null);
      }
    } catch (e) {
      toast({ title: 'No se pudo quitar', description: errorDe(e, ''), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  async function decidir(s: Sugerido, accion: 'apuntar-sugerido' | 'no-es-suyo') {
    setOcupado(s.id);
    try {
      const r = await client.post<{ sugeridos: Sugerido[] }>(`/stripe-payments/${s.id}/${accion}`, {});
      if (r.success) {
        setDatos((prev) => listas({ pagadores: prev?.pagadores, sugeridos: (r.data as Partial<Datos>)?.sugeridos }));
        toast(accion === 'apuntar-sugerido'
          ? { title: 'Pago apuntado en la venta', description: `${formatCurrency(s.importe)} · salda su cuota pendiente y queda en la cola de facturación.` }
          : { title: 'Anotado: no es de esta ficha', description: 'Administración lo verá en Conciliación.' });
        if (accion === 'apuntar-sugerido') window.dispatchEvent(new CustomEvent('ventas:cambiadas'));
      }
    } catch (e) {
      toast({ title: accion === 'apuntar-sugerido' ? 'No se pudo apuntar el pago' : 'No se pudo anotar', description: errorDe(e, ''), variant: 'destructive' });
      cargar();
    } finally { setOcupado(null); }
  }

  const sugeridos = datos?.sugeridos || [];

  return (
    <div className="bg-card p-5 rounded-lg border border-border" data-recorrido="ficha-pagadores">
      <h3 className="font-semibold mb-1 flex items-center gap-2">
        <Users size={16} weight="regular" aria-hidden="true" /> Otros pagadores
      </h3>
      <p className="text-xs text-muted-foreground mb-3">
        Correos de quien paga por este alumno (un familiar, su empresa). Sus pagos de Stripe se asocian solos a sus ventas.
      </p>

      {error && (
        <div role="alert" className="border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground rounded-md p-2 text-sm flex flex-wrap items-center gap-2 mb-3">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
        </div>
      )}
      {!datos && !error && <div className="h-10 rounded-md bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando los pagadores" />}

      {sugeridos.length > 0 && (
        <div className="mb-3 rounded-md border border-warning/40 bg-warning-soft/40 p-3 space-y-2" data-testid="pagos-sugeridos">
          <p className="text-sm font-semibold flex items-center gap-1.5">
            <CreditCard size={15} weight="bold" aria-hidden="true" />
            {sugeridos.length === 1 ? 'Un pago de Stripe parece de esta ficha' : `${sugeridos.length} pagos de Stripe parecen de esta ficha`}
          </p>
          {sugeridos.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              <div className="min-w-0 flex-1">
                <span className="font-semibold tabular-nums">{formatCurrency(s.importe)}</span>
                <span className="text-muted-foreground"> · {formatDate(s.fecha)}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {s.titular || s.correo ? `A nombre de ${[s.titular, s.correo].filter(Boolean).join(' · ')}` : 'Sin nombre ni correo en la tarjeta'}
                  {s.programa ? ` · para ${s.programa}` : ''}
                </span>
              </div>
              {puedeApuntar ? (
                <span className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => decidir(s, 'apuntar-sugerido')} disabled={ocupado === s.id}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
                    <CheckCircle size={13} weight="bold" aria-hidden="true" /> {ocupado === s.id ? 'Apuntando…' : 'Es suyo: apuntarlo'}
                  </button>
                  <button type="button" onClick={() => decidir(s, 'no-es-suyo')} disabled={ocupado === s.id}
                    className="inline-flex items-center gap-1 h-8 px-2 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
                    <X size={13} weight="bold" aria-hidden="true" /> No es suyo
                  </button>
                </span>
              ) : (
                <span className="text-[11px] text-muted-foreground">Lo apunta quien lleva la venta.</span>
              )}
            </div>
          ))}
        </div>
      )}

      {datos && (
        <>
          {datos.pagadores.length === 0 ? (
            <p className="text-sm text-muted-foreground mb-2">Ninguno: solo paga con el correo de la ficha.</p>
          ) : (
            <ul className="divide-y divide-border mb-2" aria-label="Otros pagadores">
              {datos.pagadores.map((p) => (
                <li key={p.id} className="py-1.5 flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {p.email}
                    {p.nota && <span className="text-muted-foreground"> · {p.nota}</span>}
                  </span>
                  {puedeEditar && (
                    <button type="button" onClick={() => setQuitando(p)} aria-label={`Quitar ${p.email}`}
                      className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive-soft focus:outline-none focus:ring-2 focus:ring-primary/40">
                      <Trash size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {puedeEditar && (
            <form onSubmit={anadir} className="flex flex-wrap items-start gap-2" noValidate>
              <div className="flex-1 min-w-[12rem]">
                <label htmlFor={`${id}-email`} className="sr-only">Correo del pagador</label>
                <input id={`${id}-email`} type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@del-pagador.com" autoComplete="off"
                  aria-invalid={correoMalo || esElDeLaFicha || undefined} aria-describedby={`${id}-ayuda`}
                  className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm" />
              </div>
              <div className="w-40">
                <label htmlFor={`${id}-nota`} className="sr-only">Quién es</label>
                <input id={`${id}-nota`} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={120}
                  placeholder="Quién es (opcional)" className="h-9 w-full rounded-md border border-border bg-card px-2 text-sm" />
              </div>
              <button type="submit" disabled={guardando || !limpio || correoMalo || esElDeLaFicha}
                className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
                {guardando ? 'Guardando…' : 'Añadir'}
              </button>
              <p id={`${id}-ayuda`} className={`basis-full text-xs ${correoMalo || esElDeLaFicha ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                {correoMalo ? 'Eso no parece un correo.'
                  : esElDeLaFicha ? 'Ese es el correo de la ficha: sus pagos ya se asocian solos.'
                    : 'Al añadirlo, sus pagos sin asociar de antes se asocian ya.'}
              </p>
            </form>
          )}
        </>
      )}

      <ConfirmDialog open={!!quitando} tone="destructive" loading={guardando}
        title="¿Quitar este pagador?"
        message={quitando ? `Los próximos pagos de ${quitando.email} ya no se asociarán solos a esta ficha. Lo que ya se asoció se queda donde está.` : ''}
        confirmLabel="Quitar" onConfirm={quitar} onCancel={() => setQuitando(null)} />
    </div>
  );
}
