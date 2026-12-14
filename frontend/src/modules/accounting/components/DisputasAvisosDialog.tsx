import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { toast } from '@/shared/hooks/useToast';

/*
  A QUIÉN AVISAN LAS DISPUTAS (CRM#1437).

  Los admins de cada empresa reciben siempre el aviso de las disputas de sus
  campus (campana y, si está encendido, correo). Aquí dirección añade los
  correos que lo reciben de TODAS las empresas. Lo ven quienes llevan
  disputas; lo cambia quien tiene «Avisos de disputas a dirección».

  El correo en sí se enciende en Configuración › Módulos y tareas programadas
  («Disputas: aviso por correo»): aquí solo se dice cómo está.
*/

interface Ajustes {
  correos: string[];
  cambiadoPor: string | null;
  cambiadoAt: string | null;
  correoActivo: boolean;
  diasDelSegundoAviso: number;
}

const FORMA_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Una línea por correo (también vale separar con comas o espacios). Devuelve los buenos y los que no lo parecen. */
export function leerCorreos(texto: string): { buenos: string[]; malos: string[] } {
  const trozos = texto.split(/[\s,;]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const buenos: string[] = [];
  const malos: string[] = [];
  for (const t of trozos) {
    if (!FORMA_CORREO.test(t)) malos.push(t);
    else if (!buenos.includes(t)) buenos.push(t);
  }
  return { buenos, malos };
}

const errorDe = (e: unknown, def: string) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || def;
};

export default function DisputasAvisosDialog({ puedeCambiar, onClose }: { puedeCambiar: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  const [a, setA] = useState<Ajustes | null>(null);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  useModalAccesible(ref, { onClose, bloqueado: guardando });

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await client.get<Ajustes>('/stripe-payments/disputas/ajustes');
      if (r.success) { setA(r.data as Ajustes); setTexto((r.data as Ajustes).correos.join('\n')); }
      else setError((r as { error?: string }).error || 'No se pudieron cargar los avisos');
    } catch (e) { setError(errorDe(e, 'No se pudieron cargar los avisos')); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const { buenos, malos } = leerCorreos(texto);
  const sinCambios = a ? buenos.join(',') === a.correos.join(',') : true;

  async function guardar() {
    if (malos.length) return;
    setGuardando(true);
    try {
      const r = await client.put<Ajustes>('/stripe-payments/disputas/ajustes', { correos: buenos });
      if (r.success) {
        setA(r.data as Ajustes);
        setTexto((r.data as Ajustes).correos.join('\n'));
        toast({ title: 'Avisos guardados', description: buenos.length ? `${buenos.length} correo${buenos.length === 1 ? '' : 's'} de dirección` : 'Sin correos de dirección' });
      } else {
        toast({ title: 'No se pudieron guardar', description: (r as { error?: string }).error || '', variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'No se pudieron guardar', description: errorDe(e, 'El servidor no ha respondido.'), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-end sm:items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !guardando && onClose()} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tituloId}
        className="relative bg-card sm:rounded-lg border border-border w-full max-w-lg max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-border">
          <div>
            <h2 id={tituloId} className="text-base font-semibold">A quién avisan las disputas</h2>
            <p className="text-xs text-muted-foreground">Al entrar una, cuando quedan pocos días sin responder y al resolverse.</p>
          </div>
          <button type="button" onClick={onClose} disabled={guardando} aria-label="Cerrar"
            className="p-1 rounded-md hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary/40">
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-3 space-y-4 text-sm">
          {error && (
            <div role="alert" className="border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground rounded-md p-3 flex flex-wrap items-center gap-2">
              <span>{error}</span>
              <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
            </div>
          )}
          {!a && !error && <div className="h-32 rounded-md bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando los avisos" />}

          {a && (
            <>
              <p>
                Siempre: <strong>los admins de cada empresa</strong>, de las disputas de sus campus, en la campana{a.correoActivo ? ' y por correo' : ''}.
                El segundo aviso sale a {a.diasDelSegundoAviso} días del vencimiento si nadie la ha marcado como respondida.
              </p>

              <p className={`rounded-md p-2 ${a.correoActivo ? 'bg-success-soft text-success-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}>
                {a.correoActivo
                  ? 'El correo de las disputas está encendido.'
                  : 'El correo de las disputas está apagado: de momento solo sale la campana. '}
                {' '}Se cambia en{' '}
                <Link to="/configuracion/tareas-programadas" className="underline font-semibold">Configuración › Módulos y tareas programadas</Link>
                {' '}(«Disputas: aviso por correo»).
              </p>

              <div>
                <label htmlFor={`${tituloId}-correos`} className="font-medium">Dirección: correos que reciben las de todas las empresas</label>
                <textarea id={`${tituloId}-correos`} value={texto} onChange={(e) => setTexto(e.target.value)} rows={4}
                  readOnly={!puedeCambiar} data-autofocus aria-describedby={`${tituloId}-ayuda`}
                  aria-invalid={malos.length > 0 || undefined}
                  placeholder={puedeCambiar ? 'Uno por línea' : 'Ninguno'}
                  className="mt-1 block w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm read-only:bg-muted/40" />
                <p id={`${tituloId}-ayuda`} className={`text-xs mt-1 ${malos.length ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                  {malos.length
                    ? `No parece${malos.length === 1 ? '' : 'n'} un correo: ${malos.join(', ')}`
                    : puedeCambiar
                      ? 'Uno por línea. Si alguno ya es admin de la empresa, no le llega dos veces.'
                      : 'Solo dirección puede cambiarlos.'}
                </p>
                {a.cambiadoPor && (
                  <p className="text-[11px] text-muted-foreground mt-1">Cambiado por {a.cambiadoPor}{a.cambiadoAt ? ` el ${new Date(a.cambiadoAt).toLocaleDateString('es-ES')}` : ''}.</p>
                )}
              </div>
            </>
          )}
        </div>

        {a && puedeCambiar && (
          <div className="flex justify-end gap-2 px-4 py-3 border-t border-border">
            <button type="button" onClick={onClose} disabled={guardando}
              className="h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">Cerrar</button>
            <button type="button" onClick={guardar} disabled={guardando || sinCambios || malos.length > 0}
              className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
