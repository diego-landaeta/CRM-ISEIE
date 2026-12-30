import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import client from '@/shared/api/client';
import Dialogo from '@/shared/components/ui/Dialogo';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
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
  const tituloId = useId();
  const [a, setA] = useState<Ajustes | null>(null);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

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
    <Dialogo open onClose={onClose} bloqueado={guardando} ancho="lg" titulo="A quién avisan las disputas"
      ayuda="Al entrar una, cuando quedan pocos días sin responder y al resolverse."
      cancelar={a && puedeCambiar ? 'Cancelar' : false}
      accion={a && puedeCambiar ? { texto: guardando ? 'Guardando…' : 'Guardar', onClick: guardar, disabled: guardando || sinCambios || malos.length > 0 } : undefined}>
      <div className="space-y-4 text-sm">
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

              <p className={a.correoActivo ? 'text-muted-foreground' : 'text-warning-soft-foreground'}>
                {a.correoActivo
                  ? 'El correo de las disputas está encendido.'
                  : 'El correo de las disputas está apagado: de momento solo sale la campana. '}
                {' '}Se cambia en{' '}
                <Link to="/configuracion/tareas-programadas" className="underline font-semibold">Configuración › Módulos y tareas programadas</Link>
                {' '}(«Disputas: aviso por correo»).
              </p>

              <div>
                <label htmlFor={`${tituloId}-correos`} className="mb-1.5 block text-xs text-muted-foreground">Dirección: correos que reciben las de todas las empresas</label>
                <textarea id={`${tituloId}-correos`} value={texto} onChange={(e) => setTexto(e.target.value)} rows={4}
                  readOnly={!puedeCambiar} data-autofocus aria-describedby={`${tituloId}-ayuda`}
                  aria-invalid={malos.length > 0 || undefined}
                  placeholder={puedeCambiar ? 'Uno por línea' : 'Ninguno'}
                  className={cn(inputClass, 'h-auto resize-none py-2 read-only:bg-muted/40')} />
                <p id={`${tituloId}-ayuda`} className={`text-xs mt-1 ${malos.length ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                  {malos.length
                    ? `No parece${malos.length === 1 ? '' : 'n'} un correo: ${malos.join(', ')}`
                    : puedeCambiar
                      ? 'Uno por línea. Si alguno ya es admin de la empresa, no le llega dos veces.'
                      : 'Solo dirección puede cambiarlos.'}
                </p>
                {a.cambiadoPor && (
                  <p className="text-xs text-muted-foreground mt-1">Cambiado por {a.cambiadoPor}{a.cambiadoAt ? ` el ${new Date(a.cambiadoAt).toLocaleDateString('es-ES')}` : ''}.</p>
                )}
              </div>
            </>
          )}
      </div>
    </Dialogo>
  );
}
