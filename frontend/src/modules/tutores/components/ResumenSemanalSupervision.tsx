import { useCallback, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretDown, EnvelopeSimple } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/utils';
import { supervisionApi, type ResumenSemanalSupervision, type TutorConAtrasos } from '../api/tutores.api';
import { VistaPrevia } from './AvisarTutorDialog';

/*
  El resumen de los lunes al supervisor (CRM-ISEIE#877, gemela de CRM#1259), en la pestaña de Supervisión.

  Los lunes por la mañana, a quien tiene `tutores.supervisar` por su rol o por excepción,
  le llega un correo con lo atrasado de cada tutor de sus campus. Aquí se ve ese mismo
  correo con los datos de ahora (lo arma el servidor con la plantilla común) y se dice si
  le saldría y, si no, por qué: superadmin sin la excepción (ve la pantalla, pero el correo
  no le llega por serlo), apagado en «Mis preferencias», nada atrasado, el freno de correos
  a tutores o el envío apagado en Módulos y tareas programadas.

  Cerrado de serie: el servidor recorre todos los tutores de sus campus, y eso solo se
  pide al abrirlo. Solo lee.
*/

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo atrasado de un tutor, en una línea: solo lo que tiene. */
export function lineaDe(f: TutorConAtrasos, diasEntregas: number) {
  return [
    f.consultasFueraDePlazo ? plural(f.consultasFueraDePlazo, 'consulta fuera de plazo', 'consultas fuera de plazo') : null,
    f.entregasAtrasadas ? `${plural(f.entregasAtrasadas, 'entrega', 'entregas')} sin corregir hace más de ${plural(diasEntregas, 'día', 'días')}` : null,
    f.alumnosSinMensajes ? plural(f.alumnosSinMensajes, 'alumno sin mensajes', 'alumnos sin mensajes') : null,
    f.tareasVencidas ? plural(f.tareasVencidas, 'tarea vencida', 'tareas vencidas') : null,
  ].filter(Boolean).join(' · ');
}

const mensajeDe = (e: unknown) => {
  const x = e as { data?: { error?: string }; message?: string };
  return x?.data?.error || x?.message || 'No se ha podido preparar el resumen.';
};

export default function ResumenDeLosLunes({ elegir }: { elegir: (id: number) => void }) {
  const cuerpoId = useId();
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<ResumenSemanalSupervision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [verCorreo, setVerCorreo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError(null);
    try {
      const r = await supervisionApi.resumenSemanal();
      if (!r.success || !r.data) throw new Error('Respuesta sin resumen');
      setDatos(r.data);
    } catch (e) { setError(mensajeDe(e)); } finally { setCargando(false); }
  }, []);

  const alternar = () => {
    const sig = !abierto;
    setAbierto(sig);
    if (sig && !datos && !cargando) cargar();
  };

  const envio = datos?.envio;
  return (
    <section data-recorrido="supervision-resumen-semanal" className="rounded-md border border-border bg-card">
      <button type="button" onClick={alternar} aria-expanded={abierto} aria-controls={cuerpoId}
        className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <EnvelopeSimple size={16} className="shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-normal font-semibold text-foreground">El resumen de los lunes</span>
          <span className="block text-xs text-muted-foreground">El correo semanal con lo atrasado de cada tutor de tus campus. Ábrelo para ver cómo te llegaría hoy.</span>
        </span>
        <CaretDown size={14} className={cn('shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')} aria-hidden />
      </button>

      {abierto && (
        <div id={cuerpoId} className="space-y-3 border-t border-border px-3 py-3" aria-busy={cargando}>
          {cargando && !datos && <div className="h-20 animate-pulse rounded-md bg-muted" aria-label="Preparando el resumen" />}

          {error && (
            <div role="alert" className="rounded-md border border-destructive/30 bg-destructive-soft px-3 py-2 dark:bg-destructive/15">
              <p className="text-secundario text-foreground">{error}</p>
              <Button size="sm" className="mt-2 h-8" onClick={cargar}>Volver a intentarlo</Button>
            </div>
          )}

          {datos && envio && (
            <>
              <p className={cn('rounded-md px-3 py-2 text-secundario',
                envio.saldria ? 'bg-success-soft text-success-soft-foreground dark:bg-success/15' : 'bg-muted text-foreground')}>
                {envio.saldria
                  ? `Te llegaría el lunes a partir de las ${envio.hora}:00.`
                  : <>No te saldría: {envio.motivo}</>}
                {/* Sin la casilla (no le llega de serie), no hay nada que tocar en Mis preferencias. */}
                {envio.recibe && ' '}
                {envio.recibe && (envio.apagadoPorMi
                  ? <Link to="/preferencias" className="font-medium text-primary underline-offset-2 hover:underline">Encenderlo en Mis preferencias</Link>
                  : <Link to="/preferencias" className="font-medium text-primary underline-offset-2 hover:underline">«No quiero el resumen», en Mis preferencias</Link>)}
              </p>

              <p className="text-xs text-muted-foreground">
                {plural(datos.conAtrasos.length, 'tutor', 'tutores')} con algo atrasado de {datos.tutores}.
                {' '}Fuera de plazo: consultas abiertas {datos.umbrales.horasConsultas == null
                  ? 'más allá del plazo de su campus' : `hace más de ${Math.round(datos.umbrales.horasConsultas)} h`}.
                {datos.umbrales.conEntregas
                  ? ` Entregas: más de ${plural(datos.umbrales.diasEntregas, 'día', 'días')} sin nota.`
                  : ' Las entregas sin corregir no se leen de Moodle en este CRM.'}
              </p>

              {datos.conAtrasos.length > 0 && (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {datos.conAtrasos.map((f) => (
                    <li key={f.id}>
                      <button type="button" onClick={() => elegir(f.id)}
                        className="w-full px-3 py-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="block break-words text-normal font-medium text-foreground">{f.nombre}</span>
                        <span className="block text-xs text-muted-foreground">{lineaDe(f, datos.umbrales.diasEntregas)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {datos.html && (
                  <Button variant="outline" size="sm" className="h-8 text-secundario" aria-expanded={verCorreo} onClick={() => setVerCorreo((v) => !v)}>
                    {verCorreo ? 'Ocultar el correo' : 'Ver el correo'}
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="h-8 text-secundario" disabled={cargando} onClick={cargar}>
                  {cargando ? 'Preparando…' : 'Actualizar'}
                </Button>
              </div>
              {verCorreo && datos.html && (
                <div className="space-y-1">
                  <p className="break-words text-xs text-muted-foreground">Asunto: <span className="text-foreground">{datos.asunto}</span></p>
                  <VistaPrevia html={datos.html} titulo="Vista previa del resumen semanal" />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
