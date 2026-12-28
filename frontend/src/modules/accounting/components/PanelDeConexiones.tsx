import { useEffect, useMemo, useState, type ReactNode } from 'react';
import client from '@/shared/api/client';

/**
 * PANEL DE CONEXIONES (Diego, 04/12/2026: «el panel de conexiones e integraciones
 * no es nada amigable»). Lo primero que se ve en Integraciones: todas las
 * conexiones agrupadas por para qué sirven, cada una con UN estado claro, y un
 * botón que lleva a su tarjeta para conectarla. Con varios campus a la vista
 * (el 360 con «Todos» o una empresa), además, una tabla de campus por conexión
 * en la que pulsar un estado lleva a conectarlo en ESE campus.
 *
 * Los datos salen de `GET /integrations/conexiones` (`integrations/conexiones.js`):
 * solo estados, nunca una clave. El mismo fichero en el 360 y en ISEIE.
 */

export type Seccion = 'stripe' | 'links-pago' | 'paypal' | 'moodle' | 'brevo' | 'ga4' | 'gsc' | 'google-ads' | 'supabase' | 'monitask' | 'zadarma';
type Clave = 'stripe' | 'stripe_links' | 'paypal' | 'moodle' | 'brevo' | 'ga4' | 'gsc' | 'google_ads' | 'supabase' | 'zadarma';
type Estado = 'ok' | 'error' | 'sin_probar' | 'sin' | 'apagado';

interface Conexion { provider: string; has_secret: boolean; last_test_status: 'success' | 'error' | null; last_test_at: string | null }
interface Campus { id: number; nombre: string; type?: string; integraciones: Conexion[]; stripe_prestado_de?: { id: number; nombre?: string } | null }
interface Datos {
  campus: Campus[];
  disponibles: { stripe_links: boolean; paypal: boolean; supabase: boolean; google_ads: boolean; zadarma?: boolean };
  globales: { monitask: { activo: boolean; conectada: boolean } | null };
}

interface Def {
  clave: Clave; seccion: Seccion; grupo: string; nombre: string; frase: string;
  /** Si este CRM o este servidor la tiene; si no, «Apagada» o ni sale. */
  disponible?: (d: Datos['disponibles']) => boolean;
  /** Sin servidor que la encienda, ni sale (Google Ads en ISEIE, Supabase fuera de pruebas). */
  oculta?: (d: Datos['disponibles']) => boolean;
  /** Solo en los campus de IA. */
  soloIA?: boolean;
}

/**
 * Lo que llega, con lo que falte rellenado: una respuesta rara (o un servidor que
 * aún no tiene la ruta) no puede tumbar la pantalla de Integraciones entera.
 */
export function normalizar(d: unknown): Datos {
  const x = (d && typeof d === 'object' && !Array.isArray(d) ? d : {}) as Partial<Datos>;
  return {
    campus: Array.isArray(x.campus) ? x.campus : [],
    disponibles: { stripe_links: false, paypal: false, supabase: false, google_ads: false, ...(x.disponibles || {}) },
    globales: { monitask: x.globales?.monitask ?? null },
  };
}

export const CONEXIONES: Def[] = [
  { clave: 'stripe', seccion: 'stripe', grupo: 'Cobros', nombre: 'Stripe', frase: 'Los cobros con tarjeta, en su venta.' },
  { clave: 'stripe_links', seccion: 'links-pago', grupo: 'Cobros', nombre: 'Links de pago', frase: 'Crear links y cobrar las cuotas solas.', disponible: (d) => d.stripe_links },
  { clave: 'paypal', seccion: 'paypal', grupo: 'Cobros', nombre: 'PayPal', frase: 'Los cobros de PayPal, en su venta.', disponible: (d) => d.paypal },
  { clave: 'moodle', seccion: 'moodle', grupo: 'Campus', nombre: 'Campus (Moodle)', frase: 'Alumnos, tutores, consultas y notas.' },
  { clave: 'brevo', seccion: 'brevo', grupo: 'Correo', nombre: 'Correo de avisos (Brevo)', frase: 'Avisos, recordatorios y facturas.' },
  { clave: 'zadarma', seccion: 'zadarma', grupo: 'Llamadas', nombre: 'Zadarma (centralita)', frase: 'Llama desde la ficha y lo apunta.', oculta: (d) => !d.zadarma },
  { clave: 'ga4', seccion: 'ga4', grupo: 'Web y publicidad', nombre: 'Google Analytics', frase: 'Visitas por día, canal y página.' },
  { clave: 'gsc', seccion: 'gsc', grupo: 'Web y publicidad', nombre: 'Search Console', frase: 'Búsquedas que traen gente a la web.' },
  { clave: 'google_ads', seccion: 'google-ads', grupo: 'Web y publicidad', nombre: 'Google Ads', frase: 'Campañas, gasto y coste por venta.', oculta: (d) => !d.google_ads },
  { clave: 'supabase', seccion: 'supabase', grupo: 'Apps de IA', nombre: 'Supabase', frase: 'Usuarios y suscripciones de la app.', oculta: (d) => !d.supabase, soloIA: true },
];

const GRUPOS = ['Cobros', 'Campus', 'Correo', 'Llamadas', 'Web y publicidad', 'Apps de IA', 'Equipo'];

/** La misma lectura que la tarjeta de cada conexión. */
export function estadoDe(c: Conexion | undefined): Exclude<Estado, 'apagado'> {
  if (!c?.has_secret) return 'sin';
  if (c.last_test_status === 'success') return 'ok';
  if (c.last_test_status === 'error') return 'error';
  return 'sin_probar';
}

export function estadoEnCampus(def: Def, c: Campus, disp: Datos['disponibles']): Estado | null {
  if (def.soloIA && c.type !== 'ia') return null;
  if (def.disponible && !def.disponible(disp)) return 'apagado';
  // Stripe prestado de otro campus (322): si este no tiene clave propia, cuenta como conectado.
  if ((def.clave === 'stripe' || def.clave === 'stripe_links') && c.stripe_prestado_de) {
    const propio = estadoDe(c.integraciones.find((i) => i.provider === def.clave));
    if (propio === 'sin') return 'ok';
  }
  return estadoDe(c.integraciones.find((i) => i.provider === def.clave));
}

const TEXTO: Record<Estado, string> = {
  ok: 'Conectado', error: 'Con error', sin_probar: 'Guardado, sin probar', sin: 'Falta conectar', apagado: 'Apagado',
};
const AYUDA: Record<Estado, string> = {
  ok: 'Funciona: la última prueba fue bien.',
  error: 'Está guardado, pero la última prueba falló. Entra a ver qué dice y cómo arreglarlo.',
  sin_probar: 'Está guardado, pero nadie lo ha probado todavía.',
  sin: 'Todavía no está conectado.',
  apagado: 'Este servidor lo tiene apagado. Pídeselo a Diego.',
};

export function Pastilla({ estado, compacta = false, texto }: { estado: Estado; compacta?: boolean; texto?: string }) {
  const base = `inline-flex items-center gap-1 font-medium rounded-full whitespace-nowrap ${compacta ? 'text-[11px] px-2 py-px' : 'text-xs px-2.5 py-0.5'}`;
  if (estado === 'ok') return <span className={`${base} bg-success-soft text-success-soft-foreground`}>{texto ?? TEXTO.ok}</span>;
  if (estado === 'error') return <span className={`${base} bg-destructive-soft text-destructive-soft-foreground`}>{texto ?? TEXTO.error}</span>;
  if (estado === 'sin_probar') return <span className={`${base} bg-info-soft text-info-soft-foreground`}>{texto ?? TEXTO.sin_probar}</span>;
  if (estado === 'apagado') return <span className={`${base} bg-muted text-muted-foreground`}>{texto ?? TEXTO.apagado}</span>;
  return <span className={`${base} bg-warning-soft text-warning-soft-foreground`}>{texto ?? TEXTO.sin}</span>;
}

/** El resumen de una conexión: con un campus, su estado; con varios, «Conectado en 3 de 5». */
export function resumen(estados: Estado[]): { estado: Estado; texto: string } {
  const n = estados.length;
  if (n === 1) return { estado: estados[0], texto: TEXTO[estados[0]] };
  const ok = estados.filter((e) => e === 'ok').length;
  const error = estados.filter((e) => e === 'error').length;
  const sinProbar = estados.filter((e) => e === 'sin_probar').length;
  if (n && estados.every((e) => e === 'apagado')) return { estado: 'apagado', texto: 'Apagado en este servidor' };
  if (error) return { estado: 'error', texto: `Con error en ${error} de ${n} campus` };
  if (ok === n) return { estado: 'ok', texto: `Conectado en los ${n} campus` };
  if (ok + sinProbar === n) return { estado: 'sin_probar', texto: `Guardado en los ${n} campus; ${sinProbar} sin probar` };
  if (ok === 0 && sinProbar === 0) return { estado: 'sin', texto: `Falta en los ${n} campus` };
  return { estado: 'sin', texto: `Conectado en ${ok + sinProbar} de ${n} campus` };
}

export interface PanelProps {
  /** Lo que acota los campus, como en el resto de Integraciones. */
  params?: Record<string, unknown>;
  /** Llevar a la tarjeta de esa conexión, en ese campus (null = la de todo el CRM o el campus actual). */
  alElegir: (campusId: number | null, seccion: Seccion) => void;
  /** Para el 360: los campus agrupados por empresa en la tabla. */
  agrupar?: (campus: Campus[]) => Array<{ id: number | null; nombre: string; campus: Campus[] }>;
  /** Para no pedir lo mismo dos veces al guardar en una tarjeta. */
  recarga?: number;
}

export default function PanelDeConexiones({ params, alElegir, agrupar, recarga = 0 }: PanelProps) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState(false);
  const clave = JSON.stringify(params || {});

  useEffect(() => {
    let vivo = true;
    setError(false);
    client.get<{ data?: Datos } & Datos>('/integrations/conexiones', { params })
      .then((r) => { if (vivo) setDatos(normalizar(r.data?.data ?? r.data)); })
      .catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, recarga]);

  const defs = useMemo(() => (datos ? CONEXIONES.filter((d) => !d.oculta?.(datos.disponibles)) : []), [datos]);

  if (error) return <div className="py-6 text-sm text-destructive">No se pudo cargar el estado de las conexiones. Vuelve a intentarlo en un momento.</div>;
  if (!datos) return <div className="py-6 text-sm text-muted-foreground">Cargando las conexiones…</div>;

  const campus = datos.campus || [];
  const varios = campus.length > 1;
  const uno = campus.length === 1 ? campus[0] : null;
  const monitask = datos.globales?.monitask ?? null;

  const tarjetas = defs.map((def) => {
    const estados = campus.map((c) => estadoEnCampus(def, c, datos.disponibles)).filter((e): e is Estado => e !== null);
    return { def, estados, ...resumen(estados) };
  }).filter((t) => t.estados.length > 0);

  const porGrupo = GRUPOS.map((g) => ({
    grupo: g,
    items: tarjetas.filter((t) => t.def.grupo === g),
  }));
  const equipo = monitask
    ? [{ nombre: 'Monitask', frase: 'La actividad y las horas del equipo.', estado: (!monitask.activo ? 'apagado' : monitask.conectada ? 'ok' : 'sin') as Estado }]
    : [];

  const faltan = tarjetas.filter((t) => t.estado === 'sin' || t.estado === 'error').length
    + equipo.filter((e) => e.estado === 'sin').length;

  const conError = tarjetas.filter((t) => t.estado === 'error').length;

  // Rediseño #1441: una sola lista. El grupo va en su columna, a la izquierda, y no como un título
  // suelto por cada servicio; estado y botón tienen su ancho, así que quedan en línea de arriba abajo.
  return (
    <section aria-labelledby="panel-conexiones-titulo" className="space-y-4" data-testid="panel-conexiones">
      <div>
        <h2 id="panel-conexiones-titulo" className="text-base font-semibold">Tus conexiones</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          <span className="font-medium text-foreground" data-testid="panel-conexiones-faltan">
            {faltan === 0 ? 'Todo lo que se puede conectar está conectado.' : faltan === 1 ? 'Falta 1 conexión por hacer.' : `Faltan ${faltan} conexiones por hacer.`}
          </span>
          {conError > 0 && <span className="font-medium text-destructive"> {conError === 1 ? '1 con error.' : `${conError} con error.`}</span>}
          {varios && ' Pulsa un estado en la tabla de abajo para conectarlo en ese campus.'}
        </p>
      </div>

      <div className="border-y border-border">
        {porGrupo.filter((g) => g.items.length).map(({ grupo, items }) => (
          <Grupo key={grupo} nombre={grupo}>
            {items.map(({ def, estado, texto }) => (
              <Servicio key={def.clave} nombre={def.nombre} frase={def.frase} estado={estado} texto={varios ? texto : undefined} ancho={varios}
                alPulsar={!varios && uno && estado !== 'apagado' ? () => alElegir(uno.id, def.seccion) : undefined} />
            ))}
          </Grupo>
        ))}
        {equipo.length > 0 && (
          <Grupo nombre="Equipo" nota="De todo el CRM">
            {equipo.map((e) => (
              <Servicio key={e.nombre} nombre={e.nombre} frase={e.frase} estado={e.estado} ancho={varios}
                alPulsar={e.estado !== 'apagado' ? () => alElegir(null, 'monitask') : undefined} />
            ))}
          </Grupo>
        )}
      </div>

      {varios && (
        <TablaDeCampus campus={campus} defs={tarjetas.map((t) => t.def)} disponibles={datos.disponibles} alElegir={alElegir} agrupar={agrupar} />
      )}
    </section>
  );
}

/** Un grupo de la lista: su nombre a la izquierda (encima, en el móvil) y sus servicios al lado. */
function Grupo({ nombre, nota, children }: { nombre: string; nota?: string; children: ReactNode }) {
  return (
    <div className="grid border-b border-border last:border-b-0 md:grid-cols-[150px_minmax(0,1fr)] md:gap-x-4" data-testid={`grupo-${nombre}`}>
      <h3 className="pt-3 text-sm font-medium text-muted-foreground max-md:pb-0.5">
        {nombre}
        {nota && <span className="block text-xs font-normal max-md:ml-1.5 max-md:inline">{nota}</span>}
      </h3>
      <ul className="divide-y divide-border">{children}</ul>
    </div>
  );
}

/** Lo que toca hacer con cada estado. Con error ya está conectado: no se conecta, se arregla. */
const ACCION: Record<Exclude<Estado, 'apagado'>, string> = { ok: 'Revisar', error: 'Arreglar', sin_probar: 'Probar', sin: 'Conectar' };

function Servicio({ nombre, frase, estado, texto, ancho, alPulsar }: {
  nombre: string; frase: string; estado: Estado; texto?: string; ancho: boolean; alPulsar?: () => void;
}) {
  const accion = estado === 'apagado' ? null : ACCION[estado];
  return (
    <li className={`grid min-h-[56px] items-center gap-x-4 gap-y-1.5 py-2.5 max-sm:grid-cols-[minmax(0,1fr)_auto] ${ancho ? 'sm:grid-cols-[minmax(0,1fr)_230px]' : 'sm:grid-cols-[minmax(0,1fr)_150px_88px]'}`}>
      <div className="min-w-0">
        <p className="text-sm font-semibold">{nombre}</p>
        <p className="text-sm text-muted-foreground">{frase}</p>
      </div>
      <span className="flex max-sm:col-start-1 max-sm:row-start-2" title={AYUDA[estado]}>
        <Pastilla estado={estado} compacta texto={texto} />
      </span>
      {alPulsar && accion && (
        <button type="button" onClick={alPulsar} aria-label={`${accion} ${nombre}`}
          className="inline-flex h-8 w-[88px] items-center justify-center rounded-[7px] border border-border bg-card text-sm font-medium text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1">
          {accion}
        </button>
      )}
    </li>
  );
}

function TablaDeCampus({ campus, defs, disponibles, alElegir, agrupar }: {
  campus: Campus[]; defs: Def[]; disponibles: Datos['disponibles'];
  alElegir: PanelProps['alElegir']; agrupar?: PanelProps['agrupar'];
}) {
  const grupos = agrupar ? agrupar(campus) : [{ id: null, nombre: '', campus }];
  const conEmpresas = grupos.some((g) => g.id !== null);
  const fila = (c: Campus) => (
    <tr key={c.id} className="border-b border-border last:border-0">
      <th scope="row" className={`${conEmpresas ? 'pl-8' : 'pl-4'} pr-3 py-2 text-left font-medium whitespace-nowrap`}>{c.nombre}</th>
      {defs.map((def) => {
        const e = estadoEnCampus(def, c, disponibles);
        return (
          <td key={def.clave} className="px-2 py-2">
            {e === null ? <span className="text-muted-foreground">—</span>
              : e === 'apagado' ? <Pastilla estado="apagado" compacta />
                : (
                  <button type="button" onClick={() => alElegir(c.id, def.seccion)} title={AYUDA[e]}
                    className="rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                    aria-label={`${def.nombre} en ${c.nombre}: ${TEXTO[e]}. ${ACCION[e]}`}>
                    <Pastilla estado={e} compacta />
                  </button>
                )}
          </td>
        );
      })}
    </tr>
  );
  return (
    <div className="overflow-hidden border-y border-border" data-testid="tabla-conexiones">
      <div className="py-3 border-b border-border">
        <h3 className="text-sm font-semibold">Cada campus, conexión por conexión</h3>
        <p className="text-xs text-muted-foreground mt-0.5">Pulsa un estado para abrir ese campus justo en esa conexión.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" aria-label="Conexiones de cada campus">
          <thead>
            <tr className="text-left text-xs text-muted-foreground border-b border-border">
              <th className="pl-4 pr-3 py-2 font-semibold">Campus</th>
              {defs.map((d) => <th key={d.clave} className="px-2 py-2 font-semibold whitespace-nowrap">{d.nombre}</th>)}
            </tr>
          </thead>
          {conEmpresas ? grupos.map((g) => (
            <tbody key={g.id ?? 'sin'}>
              <tr className="bg-muted/40 border-b border-border">
                <th scope="colgroup" colSpan={defs.length + 1} className="px-4 py-1.5 text-left text-xs font-semibold text-muted-foreground">{g.nombre}</th>
              </tr>
              {g.campus.map(fila)}
            </tbody>
          )) : <tbody>{campus.map(fila)}</tbody>}
        </table>
      </div>
    </div>
  );
}
