import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoHaCargado from '../components/NoHaCargado';
import Select from '@/shared/components/ui/Select';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { consultasApi, haceCuanto, type Metricas, type MediaMediana, type FilaRanking } from '../api/consultas.api';
import ConsultasNav, { useQuienSoy, useVista, VistaMiasTodas, mensajeDeError, fechaCorta, useUltimaPeticion } from '../components/ConsultasNav';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';

/*
  Métricas de las consultas (#189, sección 7 de la especificación). La
  principal es la primera respuesta. Media y mediana: la mediana no se deja
  arrastrar por un caso suelto. Cada tutor ve las suyas; administración ve
  las de su ámbito (selector de arriba) y el ranking de tutores y de campus.
*/

const horas = (h: number | null) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toLocaleString('es-ES')} h`);
const dias = (d: number | null) => (d == null ? '—' : `${d.toLocaleString('es-ES')} días`);
const pct = (p: number | null) => (p == null ? '—' : `${p} %`);

// Rediseño CRM#1441: cada cifra va en una franja, sin tarjetas.
function Cifra({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: string }) {
  return <CifraFranja titulo={titulo} cifra={valor} detalle={detalle} />;
}

const mm = (m: MediaMediana, f: (n: number | null) => string) => ({ valor: f(m.mediana), detalle: `Mediana · media ${f(m.media)}` });

function Ranking({ titulo, filas }: { titulo: string; filas: FilaRanking[] }) {
  return (
    <Seccion titulo={titulo} sinRelleno={filas.length > 0}>
      {filas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin consultas en estas fechas.</p>
      ) : (
        <Tabla>
          <thead>
            <tr>
              <Th>#</Th>
              <Th>Nombre</Th>
              <Th numero>Consultas</Th>
              <Th numero>1.ª respuesta (mediana)</Th>
              <Th numero>Media</Th>
              <Th numero>En plazo</Th>
              <Th numero>Pendientes</Th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) => (
              <Fila key={f.id}>
                <Td className="tabular-nums text-tenue">{i + 1}</Td>
                <Td className="font-medium">{f.nombre}</Td>
                <Td numero>{f.consultas}</Td>
                <Td numero>{horas(f.primeraRespuestaHoras.mediana)}</Td>
                <Td numero>{horas(f.primeraRespuestaHoras.media)}</Td>
                <Td numero>{pct(f.enPlazoPct)}</Td>
                <Td numero>{f.pendientes}</Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      )}
    </Seccion>
  );
}

export default function MetricasConsultasPage() {
  const { esTutor, esAdmin, puedeVer } = useQuienSoy();
  const { activeProject, activeIssuerId } = useProjectContext() as unknown as {
    activeProject: { id?: number | null; nombre?: string } | null; activeIssuerId: number | null;
  };
  const [vista, setVista] = useVista(esTutor);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [tutorId, setTutorId] = useState<number | null>(null);
  const [tutores, setTutores] = useState<Array<{ id: number; nombre: string }>>([]);
  const [m, setM] = useState<Metricas | null>(null);
  const [cargando, setCargando] = useState(true);
  // El motivo si la última carga ha fallado: entonces no se enseña el estado vacío.
  const [fallo, setFallo] = useState<string | null>(null);

  const ambito = useMemo(() => ({ projectId: activeIssuerId ? null : activeProject?.id ?? null, issuerId: activeIssuerId }),
    [activeProject?.id, activeIssuerId]);
  const deTodos = vista === 'todas';

  // Los tutores del ámbito, para el filtro.
  useEffect(() => {
    if (!deTodos || !puedeVer) return;
    consultasApi.panelDeTutores(ambito)
      .then((r) => setTutores((r.data?.tutores || []).map((t) => ({ id: t.id, nombre: t.nombre }))))
      .catch(() => setTutores([]));
  }, [deTodos, puedeVer, ambito]);

  // Otra empresa o campus arriba: el tutor elegido puede no estar ya en la lista.
  useEffect(() => { setTutorId(null); }, [ambito]);

  const nueva = useUltimaPeticion();
  const cargar = useCallback(async () => {
    const vale = nueva();
    setCargando(true);
    try {
      const f = { desde: desde || undefined, hasta: hasta || undefined, tutorId };
      const r = await consultasApi.metricas(f, deTodos ? ambito : undefined);
      if (!vale()) return;
      if (r.success && r.data) { setM(r.data); setFallo(null); }
    } catch (e) {
      if (!vale()) return;
      // Sin cifras del ámbito anterior debajo de la cabecera nueva.
      setM(null);
      setFallo(mensajeDeError(e) || 'Inténtalo de nuevo en un momento.');
      toast({ title: 'No se han podido cargar las métricas', description: mensajeDeError(e), variant: 'destructive' });
    } finally { if (vale()) setCargando(false); }
  }, [desde, hasta, tutorId, deTodos, ambito, nueva]);

  useEffect(() => { if (puedeVer) cargar(); else setCargando(false); }, [cargar, puedeVer]);

  const c = m?.consultas;
  const a = m?.alumnos;
  const maxDia = Math.max(1, ...(c?.porDia || []).map((d) => d.n));

  // Los campos, con las medidas de los filtros (rediseño CRM#1441).
  const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  return (
    <>
      <ConsultasNav />
      {/* Rediseño CRM#1441: de borde a borde, sin tarjetas. `Pantalla` deshace el
          relleno del contenido y el margen de debajo de las pestañas, y pone el
          margen de scroll de lo que señala el recorrido (#941); en el móvil, más. */}
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader title="Métricas"
          subtitle={deTodos
            ? 'Cómo se atienden las consultas en la empresa o el campus elegido arriba.'
            : 'Cómo atiendes tus consultas y a tus alumnos.'}
          actions={<VerRecorrido id="consultas-metricas" listo={!cargando} />} />

        {/* Una barra: de quién y las fechas (y el tutor, en «De todos»). */}
        <div className="fila-desliza flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
          {esTutor && esAdmin && <div data-recorrido="consultas-metricas-vista"><VistaMiasTodas vista={vista} onChange={(v) => { setVista(v); setTutorId(null); }} textoMias="Las mías" /></div>}

          <div data-recorrido="consultas-metricas-filtros" className="flex flex-wrap items-center gap-2">
            <SelectorPeriodo id="metricas" valor={{ from: desde, to: hasta }}
              alElegir={(r) => { setDesde(r.from); setHasta(r.to); }} />
            {deTodos && (
              <Select<number | null> ariaLabel="Tutor" value={tutorId} onChange={setTutorId} className="w-56"
                options={[{ value: null, label: 'Todos los tutores' }, ...tutores.map((t) => ({ value: t.id, label: t.nombre }))]} />
            )}
          </div>
        </div>

        {cargando && !m ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>
        ) : fallo ? (
          <NoHaCargado titulo="No se han podido cargar las métricas" motivo={fallo} onReintentar={cargar} />
        ) : c && a && m ? (
          <>
            <Seccion titulo="Consultas" data-recorrido="consultas-metricas-cifras" sinRelleno>
              <FranjaCifras etiqueta="Consultas" className="border-b-0 border-t border-t-border/60">
                <Cifra titulo="Primera respuesta" {...mm(c.primeraRespuestaHoras, horas)} />
                <Cifra titulo="Resolución (hasta el cierre)" {...mm(c.resolucionHoras, horas)} />
                <Cifra titulo={`En plazo (${m.plazoHoras} h)`} valor={pct(c.enPlazoPct)} detalle={`${c.respondidas} respondidas de ${c.volumen}`} />
                <Cifra titulo="Pendientes" valor={String(c.pendientes.total)}
                  detalle={c.pendientes.total ? `Media ${horas(c.pendientes.mediaHoras)} · la más antigua ${horas(c.pendientes.maximaHoras)}` : 'Ninguna esperando'} />
              </FranjaCifras>
            </Seccion>

            {/* A mano y no con `Seccion`: así se queda su `aria-label`. Las mismas medidas. */}
            <section aria-label="Volumen" className="border-b border-border bg-card">
              <h2 className="px-4 pb-2 pt-4 text-sm font-semibold lg:px-6">Volumen: {c.volumen} {c.volumen === 1 ? 'consulta' : 'consultas'}</h2>
              <div className="px-4 pb-4 lg:px-6">
                {c.porDia.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin consultas en estas fechas.</p>
                ) : (
                  <ul className="max-w-3xl space-y-1" aria-label="Consultas por día">
                    {c.porDia.map((d) => (
                      <li key={d.dia} className="flex items-center gap-2 text-xs">
                        <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{fechaCorta(d.dia)}</span>
                        <span className="h-3 rounded bg-primary" style={{ width: `${(d.n / maxDia) * 100}%`, minWidth: '0.25rem' }} aria-hidden="true" />
                        <span className="tabular-nums">{d.n}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section aria-label="Fuera de plazo" data-recorrido="consultas-metricas-fuera" className="border-b border-border bg-card">
              <h2 className="px-4 pb-2 pt-4 text-sm font-semibold lg:px-6">Fuera de plazo ({c.fueraDePlazo.length})</h2>
              {c.fueraDePlazo.length === 0 ? (
                <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-6">Todas respondidas a tiempo.</p>
              ) : (
                <ul>
                  {c.fueraDePlazo.map((f) => (
                    <li key={f.id}>
                      <Link to={`/consultas/${f.id}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2.5 text-sm transition-colors hover:bg-muted/40 lg:px-6">
                        <span>
                          <span className="font-medium">{f.alumno_nombre || 'Alumno sin nombre'}</span>
                          <span className="text-xs text-muted-foreground"> · {f.campus}{deTodos ? ` · ${f.tutor || 'Sin tutor'}` : ''}</span>
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {f.estado === 'abierta' ? `Sin responder, ${haceCuanto(f.horas)}` : `Respondida a las ${horas(f.horas)}`}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <Seccion titulo="Alumnos" data-recorrido="consultas-metricas-alumnos" sinRelleno>
              <FranjaCifras etiqueta="Alumnos" className="border-b-0 border-t border-t-border/60">
                <Cifra titulo="Alumnos activos" valor={String(a.total)} />
                <Cifra titulo="Sin mensajes" valor={String(a.sinMensajes)}
                  detalle={a.sinMensajes ? `Llevan de media ${dias(a.sinMensajesDiasMedia)}` : undefined} />
                <Cifra titulo="Contactados" valor={pct(a.contactadosPct)} />
                <Cifra titulo="Hasta el primer contacto" {...mm(a.primerContactoDias, dias)} />
              </FranjaCifras>
              {a.matriculaAproximada && (
                <p className="border-t border-border/60 px-4 py-2 text-xs text-muted-foreground lg:px-6">
                  La fecha de matrícula es aproximada: el día que el CRM vio al alumno en el campus por primera vez.
                </p>
              )}
            </Seccion>

            {deTodos && m.ranking && (
              // Una debajo de otra: con siete columnas, lado a lado no caben sin scroll.
              <div data-recorrido="consultas-metricas-ranking">
                <Ranking titulo="Ranking de tutores" filas={m.ranking.tutores} />
                <Ranking titulo="Ranking de campus" filas={m.ranking.campus} />
              </div>
            )}
          </>
        ) : null}
      </Pantalla>
    </>
  );
}
