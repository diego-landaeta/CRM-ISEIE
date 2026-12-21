import { useCallback, useEffect, useState } from 'react';
import { ArrowCounterClockwise, ArrowsClockwise, FloppyDisk, Gauge } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { inputClass } from '@/shared/lib/ui';
import { ritmoMoodleApi, type AjusteDelRitmo, type EstadoDelRitmo, type RitmoDeMoodle } from '../api/ritmoMoodle.api';

/**
 * Integraciones › Moodle › «Ritmo de llamadas» (CRM-ISEIE#868, gemela de CRM#1244).
 *
 * El freno común a las llamadas del CRM a los Moodle de los campus, sin `.env`: cuántas
 * salen por segundo y a la vez, cuánto se espera turno, las repeticiones cuando el campus
 * rechaza la conexión y el desfase de las tareas. Es de TODO el CRM, no de un campus.
 * Lo de esta pantalla manda; el `.env` del servidor queda como valor de serie.
 *
 * Arriba, de solo lectura, lo que está pasando: llamadas en la última hora, la cola y los
 * «Database connection failed». Cambiarlo pide «Cambiar el ritmo de llamadas a los campus»
 * (`integrations.moodle_ritmo`); sin él, todo se ve pero en gris.
 */

const SIN_PERMISO = 'Hace falta «Cambiar el ritmo de llamadas a los campus»';

const mensajeDe = (e: unknown) =>
  (e as { data?: { error?: string }; message?: string })?.data?.error || (e as Error)?.message || 'Error de red';

const numero = (n: number) => n.toLocaleString('es-ES');
const fechaHora = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

/** «4 por segundo», «30 s», «sin tope». */
const conUnidad = (a: AjusteDelRitmo, n: number | null) => (n === null ? '—' : n === 0 ? a.cero : `${numero(n)} ${a.unidad}`);

/** Lo que llega, con forma segura: una respuesta a medias (un servidor viejo) no rompe la tarjeta. */
function normalizar(d: Partial<RitmoDeMoodle> | null | undefined): RitmoDeMoodle | null {
  if (!d || typeof d !== 'object' || !Array.isArray(d.grupos)) return null;
  const e = (d.estado || {}) as Partial<EstadoDelRitmo>;
  return {
    grupos: d.grupos.filter((g) => g && Array.isArray(g.ajustes)),
    estado: {
      llamadasUltimaHora: Number(e.llamadasUltimaHora) || 0,
      dbconnectionfailedUltimaHora: Number(e.dbconnectionfailedUltimaHora) || 0,
      ocupadoUltimaHora: Number(e.ocupadoUltimaHora) || 0,
      ultimoDbconnectionfailed: e.ultimoDbconnectionfailed || null,
      enCola: { personas: Number(e.enCola?.personas) || 0, tareas: Number(e.enCola?.tareas) || 0 },
      enCurso: Number(e.enCurso) || 0,
      desde: e.desde || '',
    },
  };
}

/** El borrador de cada campo: lo que se ve escrito (texto, para poder dejarlo vacío mientras se teclea). */
const borradorDe = (d: RitmoDeMoodle | null) =>
  Object.fromEntries((d?.grupos ?? []).flatMap((g) => g.ajustes).map((a) => [a.clave, String(a.valor)]));

/** Lo escrito → número válido, o el motivo por el que no vale (la misma regla que el servidor). */
function leerCampo(a: AjusteDelRitmo, texto: string): { valor: number } | { error: string } {
  const t = texto.trim();
  if (!/^\d+$/.test(t)) return { error: 'Un número entero, sin decimales.' };
  const n = Number(t);
  if (n !== 0 && (n < a.min || n > a.max)) return { error: `Entre ${numero(a.min)} y ${numero(a.max)}, o 0 para «${a.cero}».` };
  return { valor: n };
}

function DeDondeSale({ a }: { a: AjusteDelRitmo }) {
  const serie = a.servidor !== null ? `${conUnidad(a, a.servidor)}, del servidor` : `${conUnidad(a, a.defecto)}, el de siempre`;
  if (a.origen === 'pantalla') {
    const quien = a.cambiadoPor ? ` por ${a.cambiadoPor}` : '';
    const cuando = a.cambiadoAt ? ` el ${fechaHora(a.cambiadoAt)}` : '';
    return <>Elegido en esta pantalla{quien}{cuando}. De serie: {serie}.</>;
  }
  if (a.origen === 'servidor') return <>Del servidor (valor de serie). Si lo cambias aquí, manda lo de aquí.</>;
  return <>El de siempre (el servidor no dice nada).</>;
}

function Cifra({ titulo, valor, detalle, aviso = false, testid }: { titulo: string; valor: string; detalle?: string; aviso?: boolean; testid: string }) {
  return (
    <div className={`rounded-md border p-3 ${aviso ? 'border-warning/40 bg-warning-soft' : 'border-border bg-muted/30'}`} data-testid={testid}>
      <dt className="text-[11px] font-semibold text-muted-foreground">{titulo}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${aviso ? 'text-warning-soft-foreground' : ''}`}>{valor}</dd>
      {detalle && <dd className="text-[11px] text-muted-foreground">{detalle}</dd>}
    </div>
  );
}

export default function RitmoDeLlamadasMoodle() {
  const { can } = usePermission();
  const puedeEditar = can('integrations.moodle_ritmo');
  const [datos, setDatos] = useState<RitmoDeMoodle | null>(null);
  const [borrador, setBorrador] = useState<Record<string, string>>({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const aplicar = useCallback((bruto: RitmoDeMoodle | null | undefined) => {
    const d = normalizar(bruto);
    setDatos(d);
    setBorrador(borradorDe(d));
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await ritmoMoodleApi.ver();
      aplicar(r?.data);
    } catch (e) {
      setError(mensajeDe(e));
    } finally { setCargando(false); }
  }, [aplicar]);
  useEffect(() => { cargar(); }, [cargar]);

  const ajustes = (datos?.grupos ?? []).flatMap((g) => g.ajustes);
  const lecturas = Object.fromEntries(ajustes.map((a) => [a.clave, leerCampo(a, borrador[a.clave] ?? '')]));
  const conError = ajustes.filter((a) => 'error' in lecturas[a.clave]);
  // Solo se manda lo que ha cambiado respecto a lo de hoy.
  const cambios: Record<string, number> = {};
  for (const a of ajustes) {
    const l = lecturas[a.clave];
    if ('valor' in l && l.valor !== a.valor) cambios[a.clave] = l.valor;
  }
  const hayCambios = Object.keys(cambios).length > 0;
  const bloqueado = !puedeEditar || guardando;

  async function guardar(lo: Record<string, number | null>, aviso: { title: string; description: string }) {
    setGuardando(true);
    try {
      const r = await ritmoMoodleApi.guardar(lo);
      aplicar(r?.data);
      toast(aviso);
    } catch (e) {
      toast({ title: 'No se ha podido guardar el ritmo', description: mensajeDe(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const estado = datos?.estado;
  const ultimoBd = estado?.ultimoDbconnectionfailed;

  return (
    <section className="bg-card border border-border rounded-lg overflow-hidden" data-testid="moodle-ritmo" aria-labelledby="moodle-ritmo-titulo">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-info-soft text-info-soft-foreground flex items-center justify-center flex-shrink-0">
          <Gauge size={22} weight="duotone" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 id="moodle-ritmo-titulo" className="font-semibold text-base">Ritmo de llamadas a los campus (Moodle)</h3>
          <p className="text-xs text-muted-foreground">Vale para todos los campus de este CRM a la vez, no solo para el elegido arriba.</p>
        </div>
        <button type="button" onClick={cargar} disabled={cargando}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
          <ArrowsClockwise size={12} weight="bold" aria-hidden="true" /> {cargando ? 'Leyendo…' : 'Actualizar'}
        </button>
      </div>

      <div className="p-5 space-y-4">
        <p className="text-xs text-muted-foreground">
          Cada llamada del CRM a un Moodle abre una conexión nueva a la base de datos del campus. Los campus del hosting compartido
          tienen un tope de conexiones para toda la cuenta: el 07/12 rechazaban conexiones («Operation not permitted») cuando les
          llegaban muchas peticiones a la vez, y el campus contestaba «Database connection failed», también a quien estaba dentro.
          Con un ritmo más bajo el hosting respira; con uno más alto, Mi campus y las tareas van más rápido. Lo que pide una persona
          pasa siempre delante de lo que piden las tareas.
        </p>

        {cargando && !datos && <p className="text-xs text-muted-foreground">Cargando el ritmo…</p>}
        {error && !datos && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs text-destructive" role="alert">No se ha podido leer el ritmo: {error}</p>
            <button type="button" onClick={cargar} disabled={cargando}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
              <ArrowsClockwise size={12} weight="bold" aria-hidden="true" /> Reintentar
            </button>
          </div>
        )}

        {datos && estado && (
          <>
            <div className="space-y-1.5">
              <h4 className="text-sm font-semibold">Ahora, en este servidor</h4>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Cifra testid="moodle-ritmo-llamadas" titulo="Llamadas en la última hora" valor={numero(estado.llamadasUltimaHora)}
                  detalle={estado.ocupadoUltimaHora ? `${numero(estado.ocupadoUltimaHora)} se cansaron de esperar turno` : undefined} />
                <Cifra testid="moodle-ritmo-cola" titulo="En cola ahora" valor={numero(estado.enCola.personas + estado.enCola.tareas)}
                  detalle={`${numero(estado.enCola.personas)} de personas, ${numero(estado.enCola.tareas)} de tareas · ${numero(estado.enCurso)} en curso`} />
                <Cifra testid="moodle-ritmo-bd" titulo="«Database connection failed» en la última hora"
                  valor={numero(estado.dbconnectionfailedUltimaHora)} aviso={estado.dbconnectionfailedUltimaHora > 0}
                  detalle={ultimoBd ? `El último, ${fechaHora(ultimoBd.at)}${ultimoBd.campus ? ` en ${ultimoBd.campus}` : ''}` : 'Ninguno desde que arrancó'} />
              </dl>
              <p className="text-[11px] text-muted-foreground">
                Cuenta desde que arrancó este servidor{estado.desde ? ` (${fechaHora(estado.desde)})` : ''}. Pruebas y producción llevan cada uno la suya,
                y lo que le llega al hosting es la suma de todos los CRM.
              </p>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); if (hayCambios && !conError.length) guardar(cambios, { title: 'Ritmo guardado', description: 'Vale ya, desde la siguiente llamada a un campus.' }); }}
              className="space-y-4">
              {datos.grupos.map((g) => (
                <fieldset key={g.clave} className="space-y-3" disabled={bloqueado} title={puedeEditar ? undefined : SIN_PERMISO}>
                  <legend className="text-sm font-semibold mb-2">{g.titulo}</legend>
                  {g.ajustes.map((a) => {
                    const l = lecturas[a.clave];
                    const mal = 'error' in l ? l.error : null;
                    const id = `moodle-ritmo-${a.clave}`;
                    return (
                      <div key={a.clave} className="grid gap-1 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:gap-x-4" data-testid={id}>
                        <label htmlFor={id} className="text-sm font-medium sm:pt-2">{a.etiqueta}</label>
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <input id={id} type="number" inputMode="numeric" min={0} max={a.max} step={1}
                              value={borrador[a.clave] ?? ''} disabled={bloqueado}
                              onChange={(e) => setBorrador((b) => ({ ...b, [a.clave]: e.target.value }))}
                              aria-invalid={mal ? true : undefined}
                              aria-describedby={`${id}-ayuda${mal ? ` ${id}-error` : ''}`}
                              className={`${inputClass} w-28 tabular-nums disabled:opacity-60 disabled:cursor-not-allowed`} />
                            <span className="text-xs text-muted-foreground">{a.unidad}</span>
                            {a.origen === 'pantalla' && (
                              <button type="button" disabled={bloqueado}
                                onClick={() => guardar({ [a.clave]: null }, { title: 'Vuelve el valor de serie', description: `${a.etiqueta}: lo que diga el servidor.` })}
                                title={puedeEditar ? 'Borra lo elegido aquí y vuelve a lo que diga el servidor' : SIN_PERMISO}
                                className="inline-flex items-center gap-1 h-8 px-2 rounded-md text-xs font-semibold text-primary hover:bg-muted disabled:opacity-50">
                                <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" /> Volver al valor de serie
                              </button>
                            )}
                          </div>
                          {mal && <p id={`${id}-error`} className="text-xs text-destructive" role="alert">{mal}</p>}
                          <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
                            {a.ayuda} <span className="whitespace-nowrap">0 = {a.cero}.</span>
                          </p>
                          <p className="text-[11px] text-muted-foreground" data-testid={`${id}-origen`}><DeDondeSale a={a} /></p>
                        </div>
                      </div>
                    );
                  })}
                </fieldset>
              ))}

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                <button type="submit" disabled={bloqueado || !hayCambios || conError.length > 0}
                  title={puedeEditar ? undefined : SIN_PERMISO}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
                  <FloppyDisk size={14} weight="bold" aria-hidden="true" /> {guardando ? 'Guardando…' : 'Guardar ritmo'}
                </button>
                {hayCambios && puedeEditar && (
                  <button type="button" onClick={() => setBorrador(borradorDe(datos))} disabled={guardando}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
                    Deshacer
                  </button>
                )}
                {!puedeEditar && <p className="text-xs text-muted-foreground">Solo lo cambia quien tiene «Cambiar el ritmo de llamadas a los campus».</p>}
              </div>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
