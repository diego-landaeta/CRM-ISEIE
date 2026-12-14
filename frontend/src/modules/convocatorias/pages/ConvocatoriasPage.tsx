import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { WarningCircle, Plus, CaretRight } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Button } from '@/shared/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
// En ISEIE no hay `shared/lib/fechas`: el mismo `formatFecha` vive aquí.
import { formatFecha } from '@/modules/leads/lib/leadFormat';
import {
  traerConvocatorias, crearConvocatoria, editarConvocatoria, traerEmbudo, traerPendientes,
  type Convocatoria, type Embudo, type Pendiente,
} from '../api/convocatorias.api';
import { tramosDelEmbudo, hayEmbudo } from '../lib/ofrecimiento';
import usePermission from '@/shared/hooks/usePermission';
// El recorrido guiado de la pantalla (#619, tanda G).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/**
 * Convocatorias: las campañas, el embudo y a quién hay que contestarle hoy (#86).
 *
 * Tres preguntas distintas, en el orden en que se hacen:
 *
 *   1. ¿a quién le debo una respuesta?   — lo urgente, arriba del todo
 *   2. ¿esto cierra ventas o entretiene? — el embudo
 *   3. ¿qué campañas hay?                — la administración, abajo
 *
 * «Le dije que te contesto el 24» y no contestar es peor que no haber ofrecido
 * nada, así que eso va primero aunque sea lo que menos filas ocupa.
 */

const fecha = (iso?: string | null) => formatFecha(iso) ?? '—';

// Rediseño CRM#1441: los campos con la medida de los de Cobros.
const campo = 'h-8 max-w-full rounded-[7px] border border-border bg-card px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

/**
 * Un bloque de la pantalla, con la forma de `Seccion` (rediseño CRM#1441), pero con
 * su `aria-label` propio: el nombre de la región no es el título (el de los
 * pendientes lleva la cuenta) y las pruebas la buscan por ese nombre.
 */
function Bloque({ etiqueta, titulo, accion, sinRelleno = false, 'data-recorrido': recorrido, children }: {
  etiqueta: string;
  titulo: ReactNode;
  accion?: ReactNode;
  sinRelleno?: boolean;
  'data-recorrido'?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={etiqueta} data-recorrido={recorrido} className="border-b border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pb-2 pt-4 lg:px-6">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">{titulo}</h2>
        {accion && <div className="flex flex-shrink-0 flex-wrap items-center gap-3 text-[13px]">{accion}</div>}
      </div>
      <div className={sinRelleno ? undefined : 'px-4 pb-4 lg:px-6'}>{children}</div>
    </section>
  );
}

export default function ConvocatoriasPage() {
  const { activeProject, user } = useAuth();
  const projectId = activeProject?.id ?? null;
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const esAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  const [campanas, setCampanas] = useState<Convocatoria[]>([]);
  const [embudo, setEmbudo] = useState<Embudo | null>(null);
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [elegida, setElegida] = useState<number | ''>('');
  const [verInactivas, setVerInactivas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [nueva, setNueva] = useState({ nombre: '', tope_nueva: '40', tope_habilitada: '70', descripcion: '' });

  const cargar = useCallback(async () => {
    setCargando(true);
    const [c, e, p] = await Promise.all([
      traerConvocatorias({ projectId, incluirInactivas: verInactivas }).catch(() => []),
      traerEmbudo({ projectId, convocatoriaId: elegida === '' ? null : elegida }).catch(() => null),
      traerPendientes({ projectId }).catch(() => []),
    ]);
    setCampanas(c);
    setEmbudo(e);
    setPendientes(p);
    setCargando(false);
  }, [projectId, verInactivas, elegida]);

  useEffect(() => { cargar(); }, [cargar]);

  async function crear() {
    setFallo(null);
    const nombre = nueva.nombre.trim();
    if (nombre.length < 2) { setFallo('La convocatoria necesita un nombre.'); return; }
    try {
      await crearConvocatoria({
        nombre,
        descripcion: nueva.descripcion.trim() || undefined,
        tope_nueva: Number(nueva.tope_nueva),
        tope_habilitada: Number(nueva.tope_habilitada),
      }, projectId);
      setCreando(false);
      setNueva({ nombre: '', tope_nueva: '40', tope_habilitada: '70', descripcion: '' });
      await cargar();
    } catch (e: unknown) {
      const err = e as { status?: number; message?: string };
      setFallo(err?.status === 403 ? 'Crear convocatorias es cosa de un administrador.' : (err?.message || 'No se ha podido crear.'));
    }
  }

  async function cambiarActiva(c: Convocatoria) {
    setFallo(null);
    try {
      await editarConvocatoria(c.id, { activa: !c.activa }, projectId);
      await cargar();
    } catch (e: unknown) {
      const err = e as { message?: string };
      setFallo(err?.message || 'No se ha podido cambiar.');
    }
  }

  const tramos = tramosDelEmbudo(embudo);

  return (
    /* De borde a borde, sin tarjetas (rediseño CRM#1441). Pantalla ya pone el margen
       de scroll de lo que señala el recorrido (#619, tanda G); en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Convocatorias"
        subtitle="Las becas que se ofrecen, a quién se le ofrecieron y en qué acabaron."
        actions={(
          <>
            <VerRecorrido id="convocatorias" listo={!cargando} />
            <label data-recorrido="convocatorias-filtro" className="flex items-center gap-2 text-[13px]">
              <span className="text-muted-foreground max-sm:sr-only">Convocatoria</span>
              <select
                className={campo} value={elegida}
                aria-label="Filtrar por convocatoria"
                onChange={(e) => setElegida(e.target.value === '' ? '' : Number(e.target.value))}
              >
                <option value="">— Todas —</option>
                {campanas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
          </>
        )}
      />

      {fallo && (
        <p role="alert" className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">{fallo}</p>
      )}

      {/* 1 · Lo urgente. Ofrecer una beca, prometer respuesta para el 24 y no
          contestar es peor que no haberla ofrecido. */}
      <Bloque
        data-recorrido="convocatorias-pendientes"
        etiqueta="Le debemos respuesta"
        sinRelleno={!cargando && pendientes.length > 0}
        titulo={(
          <>
            <WarningCircle size={16} weight="regular" aria-hidden="true" className="text-warning" />
            Le debemos respuesta hoy
            {pendientes.length > 0 && (
              <span className="rounded bg-warning-soft px-1.5 py-0.5 text-xs font-medium tabular-nums text-warning-soft-foreground">
                {pendientes.length}
              </span>
            )}
          </>
        )}
      >
        {cargando ? (
          <div className="h-10 animate-pulse rounded-[7px] bg-muted/40" />
        ) : pendientes.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Nadie espera respuesta. Es la única cifra de esta pantalla que se quiere en cero.
          </p>
        ) : (
          <ul>
            {pendientes.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-2.5 text-sm lg:px-6">
                <Link to={`/leads/${p.lead_id}`} className="font-medium text-primary hover:underline">
                  {p.lead_nombre || `Prospecto ${p.lead_id}`}
                </Link>
                <span className="text-muted-foreground">{p.convocatoria}</span>
                <span className="text-[12.5px] text-muted-foreground">
                  prometido para el {fecha(p.fecha_resultado)}
                </span>
                {/* Hoy todavía se está a tiempo; ayer ya se rompió lo
                    prometido. Pintar los dos del mismo color hace que el que
                    de verdad urge no se distinga del que solo toca. */}
                <span className={`ml-auto rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ${
                  p.dias_de_retraso === 0
                    ? 'bg-warning-soft text-warning-soft-foreground'
                    : 'bg-destructive-soft text-destructive-soft-foreground'
                }`}>
                  {p.dias_de_retraso === 0
                    ? 'le toca hoy'
                    : `${p.dias_de_retraso} ${p.dias_de_retraso === 1 ? 'día' : 'días'} de retraso`}
                </span>
                {p.gestora && <span className="text-[12.5px] text-muted-foreground">{p.gestora}</span>}
              </li>
            ))}
          </ul>
        )}
      </Bloque>

      {/* 2 · El embudo. Las cifras, en franja: sin tarjetas. */}
      <Bloque
        data-recorrido="convocatorias-embudo"
        etiqueta="El embudo"
        titulo="De ofrecerla a venderla"
        sinRelleno={cargando || hayEmbudo(embudo)}
      >
        {cargando ? (
          <div className="h-[74px] animate-pulse border-t border-border/60 bg-muted/40" aria-busy="true" />
        ) : !hayEmbudo(embudo) ? (
          // Cuatro ceros en fila se leen como «la beca no funciona», y lo que
          // pasa es que nadie la ha ofrecido. No es lo mismo.
          <p className="text-[13px] text-muted-foreground">
            Todavía no se ha ofrecido ninguna. Cuando se ofrezca la primera, aquí saldrá cuántas
            llenaron la solicitud y cuántas acabaron en venta.
          </p>
        ) : (
          <>
            <FranjaCifras etiqueta="Del ofrecimiento a la venta" className="border-t border-border/60">
              {tramos.map((t) => (
                <CifraFranja
                  key={t.clave}
                  titulo={t.etiqueta}
                  cifra={String(t.valor)}
                  detalle={t.pct == null ? undefined : `${t.pct} % de las ofrecidas`}
                />
              ))}
            </FranjaCifras>
            <FranjaCifras etiqueta="Lo que dice el embudo" className="border-b-0">
              <CifraFranja
                titulo="De los que la pidieron, compraron"
                cifra={`${embudo!.pct_compraron_de_los_que_llenaron} %`}
                detalle="la cifra que dice si la beca cierra ventas"
              />
              <CifraFranja
                titulo="Descuento medio"
                cifra={embudo!.descuento_medio == null ? '—' : `${embudo!.descuento_medio} %`}
                detalle={embudo!.descuento_maximo == null ? undefined : `el mayor, ${embudo!.descuento_maximo} %`}
              />
              <CifraFranja titulo="No la llenaron" cifra={String(embudo!.no_llenaron)} />
              {/* «Sin preguntar» no es un cero disfrazado: es trabajo que
                  queda por hacer, y contarlo como un no haría que el embudo
                  pareciera peor de lo que es. */}
              <CifraFranja
                titulo="Sin preguntar todavía"
                cifra={String(embudo!.sin_saber)}
                detalle="ni sí ni no: falta preguntárselo"
              />
            </FranjaCifras>
          </>
        )}
      </Bloque>

      {/* 3 · Las campañas. */}
      <Bloque
        data-recorrido="convocatorias-lista"
        etiqueta="Las convocatorias"
        titulo="Las convocatorias"
        sinRelleno={creando || (!cargando && campanas.length > 0)}
        accion={(
          <>
            <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)}
                className="h-4 w-4 rounded border-border text-primary focus:ring-2 focus:ring-ring/40" />
              Ver también las cerradas
            </label>
            {esAdmin && can('convocatorias.create') && !creando && (
              <Button variant="outline" size="sm" data-recorrido="convocatorias-nueva" onClick={() => { setCreando(true); setFallo(null); }}>
                <Plus size={14} aria-hidden="true" /> Nueva
              </Button>
            )}
          </>
        )}
      >
        {creando && (
          <div className="border-t border-border/60 bg-muted/30 px-4 py-3 lg:px-6">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[12.5px] text-muted-foreground">Nombre</span>
                <input className={campo} value={nueva.nombre} placeholder="Convocatoria CETLAT"
                  onChange={(e) => setNueva((n) => ({ ...n, nombre: e.target.value }))} />
              </label>
              {/* La convocatoria NO lleva descuento: «son aleatorias porque el
                  proceso de venta decide cuánto dar». Lo que lleva son los
                  topes, que es hasta dónde se puede llegar. */}
              <label className="flex flex-col gap-1">
                <span className="text-[12.5px] text-muted-foreground">Tope formación nueva</span>
                <input type="number" min={0} max={100} className={campo} value={nueva.tope_nueva}
                  onChange={(e) => setNueva((n) => ({ ...n, tope_nueva: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[12.5px] text-muted-foreground">Tope si ya está habilitada</span>
                <input type="number" min={0} max={100} className={campo} value={nueva.tope_habilitada}
                  onChange={(e) => setNueva((n) => ({ ...n, tope_habilitada: e.target.value }))} />
              </label>
              <label className="flex flex-col gap-1 sm:col-span-4">
                <span className="text-[12.5px] text-muted-foreground">Descripción</span>
                <input className={campo} value={nueva.descripcion}
                  onChange={(e) => setNueva((n) => ({ ...n, descripcion: e.target.value }))} />
              </label>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Button onClick={crear}>Crear</Button>
              <Button variant="ghost" onClick={() => setCreando(false)}>Cancelar</Button>
            </div>
          </div>
        )}

        {cargando ? (
          <div className={creando ? 'px-4 py-3 lg:px-6' : undefined}>
            <div className="h-16 animate-pulse rounded-[7px] bg-muted/40" />
          </div>
        ) : campanas.length === 0 ? (
          <p className={`text-[13px] text-muted-foreground${creando ? ' px-4 py-3 lg:px-6' : ''}`}>
            No hay ninguna convocatoria. {esAdmin ? 'Crea la primera con «Nueva».' : 'Pídele a un administrador que cree la primera.'}
          </p>
        ) : (
          <ul>
            {campanas.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-2.5 lg:px-6">
                <span className="text-sm font-medium">{c.nombre}</span>
                {!c.activa && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">cerrada</span>
                )}
                <span className="text-[12.5px] text-muted-foreground">
                  topes {c.tope_nueva} % · {c.tope_habilitada} %
                </span>
                {c.ofrecimientos != null && (
                  <span className="text-[12.5px] tabular-nums text-muted-foreground">
                    ofrecida {c.ofrecimientos} {c.ofrecimientos === 1 ? 'vez' : 'veces'}
                  </span>
                )}
                {esAdmin && (
                  <Button variant="outline" size="sm" className="ml-auto" onClick={() => cambiarActiva(c)}>
                    {c.activa ? 'Cerrar' : 'Reabrir'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Bloque>

      <p className="px-4 py-3 lg:px-6">
        <Link to="/leads/cola" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
          Ver la cola del día <CaretRight size={12} weight="bold" aria-hidden="true" />
        </Link>
      </p>
    </Pantalla>
  );
}
