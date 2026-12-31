import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DownloadSimple, X } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda K).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Button } from '@/shared/components/ui/button';
import Pestanas from '@/shared/components/ui/Pestanas';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import RangoRapido from '@/shared/components/ui/RangoRapido';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import { rangoEnNombre } from '@/shared/lib/csv';
import {
  traerPanel, traerLista, exportarRespuestas, type PanelFeedback, type FilaFeedback,
} from '../api/feedback.api';

/**
 * El panel de feedback (#170): qué contestan los que no compran.
 *
 * Arriba, antes que los motivos, lo que pidió Diego el 28/09: CUÁNTOS ENVIADOS
 * y CUÁNTOS RESPONDIDOS. Sin esos dos, «40 dijeron precio» no dice nada.
 *
 * Cada número abre las personas que tiene detrás. Saber que hubo 40 no ayuda si
 * no se puede ver a quién.
 *
 * «No me contestaron a tiempo» va aparte y junto a cada gestora: es el único
 * motivo que depende de nosotros, y si aparece el arreglo no es de marketing,
 * es de la cola del día.
 */

type Detalle = { titulo: string; params: Record<string, string>; total?: number };

// Con coma, como se escribe en español: «3,5 %» y no «3.5 %».
const pct = (a: number, b: number) => (b ? `${(Math.round((a * 1000) / b) / 10).toLocaleString('es-ES')} %` : '—');
// Las personas que se piden para la lista de un número. El servidor da hasta 5000.
const LIMITE_LISTA = 2000;
const fecha = (s: string | null) => (s ? new Date(s).toLocaleDateString('es-ES') : '—');
const MES = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return new Date(y, mm - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
};

export default function FeedbackPanelPage() {
  const { activeProject, activeIssuerId, activeIssuer, projects } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string; sociedad_emisora_id?: number | null } | null;
    activeIssuerId: number | null; activeIssuer: { nombre?: string } | null;
    projects: Array<{ id: number; sociedad_emisora_id?: number | null; sociedad_nombre?: string }> | null;
  };
  // POR EMPRESA, COMO REPORTES (Diego, 28/09: «en feedback tengo que verlo por
  // empresa, no por proyecto únicamente»). Con un campus puesto, se arranca en
  // su empresa —sus campus sumados—; «Solo este campus» lo acota. Es local a
  // esta pantalla: no cambia el ámbito del resto del CRM.
  const [soloCampus, setSoloCampus] = useState(false);
  const socDelProyecto = activeProject?.sociedad_emisora_id ? Number(activeProject.sociedad_emisora_id) : null;
  const issuerEfectivo = activeIssuerId ?? (soloCampus ? null : socDelProyecto);
  const proyectoEfectivo = issuerEfectivo && !activeIssuerId ? { id: -1 } : activeProject;
  const campusDeLaEmpresa = issuerEfectivo ? (projects || []).filter((x) => Number(x.sociedad_emisora_id) === issuerEfectivo) : [];
  const nombreAmbito = issuerEfectivo
    ? `${activeIssuer?.nombre || campusDeLaEmpresa[0]?.sociedad_nombre || 'La empresa'} · ${campusDeLaEmpresa.length} campus`
    : (activeProject?.nombre || 'Todas las empresas');
  // «Desde siempre» de entrada (#242, Manuel 06/10; Diego 02/11: «el panel de
  // feedback está fallando»). Las respuestas llegan poco a poco: con «este mes»
  // el día 2 salía 0 enviados y 0 respondidos, como si no funcionara.
  const [rango, setRango] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [datos, setDatos] = useState<PanelFeedback | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const [pestaña, setPestaña] = useState<'empresa' | 'campus' | 'gestora' | 'disparador'>('gestora');
  const [detalle, setDetalle] = useState<Detalle | null>(null);

  // El ámbito y las fechas, en un solo sitio: el panel y su lista piden lo mismo.
  const base = useMemo(() => {
    const p = ponerAmbito(new URLSearchParams(), { activeIssuerId: issuerEfectivo, activeProject: proyectoEfectivo });
    if (rango.from) p.set('desde', rango.from);
    if (rango.to) p.set('hasta', rango.to);
    return p;
  }, [issuerEfectivo, activeProject?.id, rango.from, rango.to]); // eslint-disable-line react-hooks/exhaustive-deps

  // Si falla, se dice y no se enseña nada: antes salía «Todavía no ha
  // contestado nadie» —como si no hubiera datos— o se quedaban las cifras del
  // filtro anterior bajo el nuevo (#593).
  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    traerPanel(base)
      .then((d) => { if (vivo) setDatos(d); })
      .catch((e) => { if (vivo) { setDatos(null); setError((e as Error)?.message || 'Error desconocido'); } })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [base, intento]);

  const t = datos?.totales;
  const textoMotivo = (clave: string | null) =>
    datos?.motivos.find((m) => m.clave === clave)?.texto || clave || '—';
  const totalRespuestas = (datos?.porMotivo || []).reduce((s, m) => s + m.n, 0);
  // `total`: cuántas personas dice el número que se pulsa, para avisar si la
  // lista no las trae todas.
  const abrir = (titulo: string, params: Record<string, string>, total?: number) => setDetalle({ titulo, params, total });

  // «Exportar CSV» (#1157): lo que se ve filtrado (campus y periodo), montado
  // en el servidor con el alcance de quien lo baja y sin datos de contacto.
  const { can } = usePermission();
  const puedeExportar = can('feedback.exportar') === true;
  const [exportando, setExportando] = useState(false);
  async function exportarCsv() {
    setExportando(true);
    try {
      const blob = await exportarRespuestas(base);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `feedback-respuestas-${rangoEnNombre(rango.from, rango.to)}.csv`;
      a.click();
      // Un momento después: soltarla en el acto cortaba la descarga en Firefox y Safari (#1154).
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      const n = t?.respondidos ?? 0;
      toast({ title: `${n.toLocaleString('es-ES')} ${n === 1 ? 'respuesta exportada' : 'respuestas exportadas'}` });
    } catch (err) {
      toast({ title: 'No se ha podido exportar', description: (err as Error).message, variant: 'destructive' });
    } finally { setExportando(false); }
  }

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Feedback"
        subtitle={`${nombreAmbito} · por qué no compran: lo que contestan al correo de «¿por qué has desistido?»`}
        actions={(
          <>
            <VerRecorrido id="feedback" listo={!cargando} />
            {puedeExportar && (
              <Button type="button" variant="ghost" onClick={exportarCsv} disabled={exportando || cargando || !t?.respondidos}
                title={t && !t.respondidos ? 'No hay respuestas con estos filtros' : 'Fecha, campus, gestora, motivo, puntuación y comentario'}>
                <DownloadSimple size={16} aria-hidden="true" /> <span className="max-sm:sr-only">{exportando ? 'Preparando…' : 'Exportar CSV'}</span>
              </Button>
            )}
          </>
        )}
      />

      <FilaFiltros etiqueta="Filtros del feedback" recorrido="feedback-ambito">
        {socDelProyecto && !activeIssuerId && (
          <Button type="button" variant="outline" onClick={() => setSoloCampus((v) => !v)}>
            {soloCampus ? 'Ver toda la empresa' : `Solo ${activeProject?.nombre || 'este campus'}`}
          </Button>
        )}
        <RangoRapido valor={rango} alElegir={(r) => setRango(r)} desdeSiempre />
      </FilaFiltros>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-destructive-soft px-4 py-2.5 text-sm lg:px-6">
          <span>No se han podido cargar las cifras de feedback: {error}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>
        </div>
      )}

      {/* ── Enviados · respondidos · % ─────────────────────────────── */}
      <FranjaCifras etiqueta="Envíos y respuestas" recorrido="feedback-cifras">
        <Cifra etiqueta="Enviados" valor={t?.enviados} cargando={cargando}
          onClick={() => abrir('Enviados', { que: 'enviados' }, t?.enviados)} />
        <Cifra etiqueta="Respondidos" valor={t?.respondidos} cargando={cargando}
          onClick={() => abrir('Respondidos', { que: 'respondidos' }, t?.respondidos)} />
        <Cifra etiqueta="Tasa de respuesta" valor={t ? `${Number(t.tasa).toLocaleString('es-ES')} %` : undefined} cargando={cargando} />
      </FranjaCifras>
      {t && (t.en_revision + t.bloqueados + t.sin_correo + t.fallidos) > 0 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 border-b border-border bg-card px-4 py-2 text-sm text-muted-foreground lg:px-6">
          <span>No salieron y no cuentan como enviados:</span>
          {t.en_revision > 0 && <BotonTexto onClick={() => abrir('Esperando revisión', { que: 'revision' }, t.en_revision)}>{t.en_revision} esperando revisión</BotonTexto>}
          {t.bloqueados > 0 && <BotonTexto onClick={() => abrir('Parados por el freno de pruebas', { que: 'bloqueados' }, t.bloqueados)}>{t.bloqueados} parados por el freno de pruebas</BotonTexto>}
          {t.sin_correo > 0 && <BotonTexto onClick={() => abrir('Sin correo', { que: 'sin_correo' }, t.sin_correo)}>{t.sin_correo} sin correo</BotonTexto>}
          {t.fallidos > 0 && <BotonTexto onClick={() => abrir('Fallidos', { que: 'fallidos' }, t.fallidos)}>{t.fallidos} fallidos</BotonTexto>}
        </p>
      )}

      {/* ── Por qué no compran ─────────────────────────────────────── */}
      <Seccion titulo="Por qué no compran" data-recorrido="feedback-motivos">
        {!cargando && !error && totalRespuestas === 0 && (
          <p className="text-sm text-muted-foreground">
            {rango.from || rango.to ? 'Todavía no ha contestado nadie en estas fechas.' : 'Todavía no ha contestado nadie.'}
          </p>
        )}
        <ul className="-mx-2 space-y-1">
          {(datos?.porMotivo || []).map((m) => (
            <li key={m.clave}>
              <button type="button" onClick={() => abrir(textoMotivo(m.clave), { que: 'respondidos', motivo: m.clave }, m.n)}
                className="w-full rounded-[7px] px-2 py-1.5 text-left hover:bg-muted/60 focus:outline-none focus:ring-2 focus:ring-ring/40">
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className={m.clave === 'sin_respuesta' ? 'font-semibold text-warning-soft-foreground' : ''}>
                    {textoMotivo(m.clave)}
                    {m.clave === 'sin_respuesta' && <span className="ml-2 text-xs font-normal">· depende de nosotros</span>}
                  </span>
                  <span className="flex-shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{m.n} · {pct(m.n, totalRespuestas)}</span>
                </span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary"
                    style={{ width: `${totalRespuestas ? (m.n * 100) / totalRespuestas : 0}%` }} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Seccion>

      {/* ── Pregunta a pregunta ────────────────────────────────────── */}
      {(datos?.preguntas || []).some((p) => (p.clave !== 'motivo' && p.respondieron > 0) || (p.escritos || []).length > 0) && (
        <Seccion titulo="Lo que contestaron, pregunta a pregunta" data-recorrido="feedback-preguntas">
          <div className="grid grid-cols-1 gap-4 pt-1 lg:grid-cols-2">
            {/* El motivo ya tiene sus barras arriba: aquí solo lo que escribieron en «Otro motivo». */}
            {datos!.preguntas.filter((p) => p.clave !== 'motivo' || (p.escritos || []).length > 0).map((p) => (
              <div key={p.clave} className={p.tipo === 'texto' || p.clave === 'motivo' ? 'lg:col-span-2' : ''}>
                <h3 className="text-sm font-semibold">{p.clave === 'motivo' ? 'Lo que escribieron en «Otro motivo»' : p.texto}</h3>
                <p className="text-xs text-muted-foreground">
                  {p.clave === 'motivo'
                    ? `${p.escritos_total ?? p.escritos!.length} de ${p.respondieron} ${p.respondieron === 1 ? 'respuesta' : 'respuestas'}`
                    : `${p.respondieron} ${p.respondieron === 1 ? 'respuesta' : 'respuestas'}`}
                  {/* Se ven los 40 últimos: si hay más, se dice (#593). */}
                  {(p.escritos_total ?? 0) > (p.escritos || []).length && ` · se ven los ${p.escritos!.length} últimos de ${p.escritos_total} que escribieron`}
                  {p.tipo === 'escala' && p.media != null && <> · media <strong className="text-foreground">{p.media.toLocaleString('es-ES')}</strong> de 5</>}
                  {p.tipo === 'varias' && ' · podían marcar varias'}
                </p>
                {p.tipo !== 'texto' && p.clave !== 'motivo' && (
                  <ul className="mt-2 space-y-1.5">
                    {(p.opciones || []).map((o) => (
                      <li key={o.clave} className="text-sm">
                        <span className="flex justify-between gap-3"><span>{p.tipo === 'escala' ? `${o.clave} · ${o.texto}` : o.texto}</span>
                          <span className="flex-shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">{o.n} · {pct(o.n, p.respondieron)}</span></span>
                        <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-muted">
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${p.respondieron ? (o.n * 100) / p.respondieron : 0}%` }} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {/* Lo escrito: en las de «Otro» y tras una nota baja, solo si alguien escribió. */}
                {p.tipo === 'escala' && (p.escritos || []).length > 0 && (
                  <p className="mt-3 text-xs font-semibold">Lo que escribieron al poner Regular, Mal o Muy mal</p>
                )}
                {(p.tipo === 'texto' || (p.escritos || []).length > 0) && (
                  (p.escritos || []).length === 0
                    ? <p className="mt-2 text-sm text-muted-foreground">Nadie ha escrito nada todavía.</p>
                    : (
                      <ul className="mt-2 border-t border-border/60">
                        {p.escritos!.map((e, k) => (
                          <li key={k} className="border-b border-border/60 py-2 text-sm last:border-b-0">
                            {e.nota != null && <span className="mr-1.5 font-semibold tabular-nums">{e.nota}/5</span>}
                            <span className="italic">«{e.texto}»</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              <Link to={`/leads/${e.lead_id}`} className="hover:underline">{e.lead_nombre || 'Sin nombre'}</Link>
                              {e.gestora ? ` · de ${e.gestora}` : ''} · {fecha(e.fecha)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )
                )}
              </div>
            ))}
          </div>
        </Seccion>
      )}

      {/* ── Desglose ───────────────────────────────────────────────── */}
      <Seccion titulo="Desglose" sinRelleno data-recorrido="feedback-desglose">
        {/* overflow-x-auto en Pestanas: las cuatro no caben en un móvil de 375 px. */}
        <Pestanas<typeof pestaña>
          etiqueta="Desglose"
          className="px-2 lg:px-4"
          pestanas={[
            { clave: 'empresa', texto: 'Por empresa' }, { clave: 'campus', texto: 'Por campus' },
            { clave: 'gestora', texto: 'Por gestora' }, { clave: 'disparador', texto: 'Por disparador' },
          ]}
          activa={pestaña}
          onCambiar={setPestaña}
        />
        <Tabla className="min-w-[480px]">
          <thead>
            <tr>
              <Th>{{ gestora: 'Gestora', campus: 'Campus', empresa: 'Empresa', disparador: 'Cuándo se envió' }[pestaña]}</Th>
              <Th numero>Enviados</Th>
              <Th numero>Respondidos</Th>
              <Th numero>%</Th>
              {(pestaña === 'gestora' || pestaña === 'empresa') && <Th numero>Nota de atención</Th>}
              {pestaña === 'gestora' && <Th numero>No le contestaron a tiempo</Th>}
            </tr>
          </thead>
          <tbody>
            {pestaña === 'gestora' && (datos?.porGestora || []).map((g) => {
              // «Sin gestora» pide los que no tienen: sin esto abría los de todas (#593).
              const extra: Record<string, string> = { gestoraId: g.gestora_id ? String(g.gestora_id) : 'sin' };
              return (
                <Fila key={g.gestora_id ?? 'nadie'}>
                  <Td>{g.nombre}</Td>
                  <Num n={g.enviados} onClick={() => abrir(`Enviados · ${g.nombre}`, { que: 'enviados', ...extra }, g.enviados)} />
                  <Num n={g.respondidos} onClick={() => abrir(`Respondidos · ${g.nombre}`, { que: 'respondidos', ...extra }, g.respondidos)} />
                  <Td numero>{pct(g.respondidos, g.enviados)}</Td>
                  <Td numero>
                    {g.notas > 0 ? <>{Number(g.nota_atencion).toLocaleString('es-ES')} <span className="text-xs text-muted-foreground">de 5 · {g.notas}</span></> : <span className="text-muted-foreground">—</span>}
                  </Td>
                  <Num n={g.no_le_contestaron} aviso
                    onClick={() => abrir(`No le contestaron a tiempo · ${g.nombre}`, { que: 'respondidos', motivo: 'sin_respuesta', ...extra }, g.no_le_contestaron)} />
                </Fila>
              );
            })}
            {pestaña === 'empresa' && (datos?.porEmpresa || []).map((e) => {
              // Una empresa abre su lista por empresa; un campus suelto, por campus.
              const donde: Record<string, string> = e.issuer_id ? { soloEmpresa: String(e.issuer_id) } : { soloCampus: String(e.project_id) };
              return (
                <Fila key={`${e.issuer_id}-${e.project_id}`}>
                  <Td>{e.nombre}{e.issuer_id ? <span className="ml-1 text-xs text-muted-foreground">· {e.campus} campus con envíos</span> : null}</Td>
                  <Num n={e.enviados} onClick={() => abrir(`Enviados · ${e.nombre}`, { que: 'enviados', ...donde }, e.enviados)} />
                  <Num n={e.respondidos} onClick={() => abrir(`Respondidos · ${e.nombre}`, { que: 'respondidos', ...donde }, e.respondidos)} />
                  <Td numero>{pct(e.respondidos, e.enviados)}</Td>
                  <Td numero>{e.nota_atencion != null ? <>{Number(e.nota_atencion).toLocaleString('es-ES')} <span className="text-xs text-muted-foreground">de 5</span></> : <span className="text-muted-foreground">—</span>}</Td>
                </Fila>
              );
            })}
            {pestaña === 'campus' && (datos?.porCampus || []).map((c) => (
              <Fila key={c.project_id}>
                <Td>{c.nombre}</Td>
                <Num n={c.enviados} onClick={() => abrir(`Enviados · ${c.nombre}`, { que: 'enviados', soloCampus: String(c.project_id) }, c.enviados)} />
                <Num n={c.respondidos} onClick={() => abrir(`Respondidos · ${c.nombre}`, { que: 'respondidos', soloCampus: String(c.project_id) }, c.respondidos)} />
                <Td numero>{pct(c.respondidos, c.enviados)}</Td>
              </Fila>
            ))}
            {pestaña === 'disparador' && (datos?.porDisparador || []).map((d) => (
              <Fila key={d.clave}>
                <Td>{datos?.disparadores[d.clave] || d.clave}</Td>
                <Num n={d.enviados} onClick={() => abrir(`Enviados · ${datos?.disparadores[d.clave]}`, { que: 'enviados', disparador: d.clave }, d.enviados)} />
                <Num n={d.respondidos} onClick={() => abrir(`Respondidos · ${datos?.disparadores[d.clave]}`, { que: 'respondidos', disparador: d.clave }, d.respondidos)} />
                <Td numero>{pct(d.respondidos, d.enviados)}</Td>
              </Fila>
            ))}
          </tbody>
        </Tabla>
      </Seccion>

      {/* ── Mes a mes ──────────────────────────────────────────────── */}
      {(datos?.porMes || []).length > 0 && (
        <Seccion titulo="Mes a mes" sinRelleno data-recorrido="feedback-meses">
          <Tabla>
            <thead>
              <tr><Th>Mes</Th><Th numero>Enviados</Th><Th numero>Respondidos</Th><Th numero>%</Th></tr>
            </thead>
            <tbody>
              {datos!.porMes.map((m) => (
                <Fila key={m.mes}>
                  <Td className="capitalize">{MES(m.mes)}</Td>
                  {/* Cada número abre quiénes son, de ese mes y dentro del rango de arriba. */}
                  <Num n={m.enviados} onClick={() => abrir(`Enviados · ${MES(m.mes)}`, { que: 'enviados', ...delMes(m.mes, rango) }, m.enviados)} />
                  <Num n={m.respondidos} onClick={() => abrir(`Respondidos · ${MES(m.mes)}`, { que: 'respondidos', ...delMes(m.mes, rango) }, m.respondidos)} />
                  <Td numero>{pct(m.respondidos, m.enviados)}</Td>
                </Fila>
              ))}
            </tbody>
          </Tabla>
        </Seccion>
      )}

      {detalle && <ListaDeDetras detalle={detalle} base={base} textoMotivo={textoMotivo}
        disparadores={datos?.disparadores || {}} onCerrar={() => setDetalle(null)} />}
    </Pantalla>
  );
}

/** Una cifra de la franja; si tiene detrás personas, se pulsa y las abre. */
function Cifra({ etiqueta, valor, cargando, onClick }: {
  etiqueta: string; valor: number | string | undefined; cargando: boolean; onClick?: () => void;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick}
      className={`min-w-0 px-4 py-3 text-left lg:px-6 ${onClick ? 'hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring' : ''}`}>
      <span className="block truncate text-xs text-muted-foreground">{etiqueta}</span>
      <span className="mt-0.5 block text-xl font-semibold tabular-nums leading-[1.45] tracking-[-0.01em]">{cargando ? '…' : (valor ?? '—')}</span>
    </Tag>
  );
}

/** Del 1 al último día de ese mes («2026-09»), recortado al rango elegido arriba. */
function delMes(mes: string, rango: { from?: string; to?: string }) {
  const [a, m] = mes.split('-').map(Number);
  const inicio = `${mes}-01`;
  const fin = `${mes}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`;
  return {
    desde: rango.from && rango.from > inicio ? rango.from : inicio,
    hasta: rango.to && rango.to < fin ? rango.to : fin,
  };
}

function Num({ n, onClick, aviso = false }: { n: number; onClick: () => void; aviso?: boolean }) {
  return (
    <Td numero>
      {n > 0
        ? <button type="button" onClick={onClick}
            className={`underline-offset-2 hover:underline ${aviso ? 'font-semibold text-warning-soft-foreground' : ''}`}>{n}</button>
        : <span className="text-muted-foreground">0</span>}
    </Td>
  );
}

function BotonTexto({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className="underline underline-offset-2 hover:text-foreground">{children}</button>;
}

/** Las personas detrás de un número. Con el mismo recorte que el panel. */
function ListaDeDetras({ detalle, base, textoMotivo, disparadores, onCerrar }: {
  detalle: Detalle; base: URLSearchParams; textoMotivo: (c: string | null) => string;
  disparadores: Record<string, string>; onCerrar: () => void;
}) {
  const [filas, setFilas] = useState<FilaFeedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams(base);
    const { soloCampus, soloEmpresa, ...resto } = detalle.params;
    // Una empresa concreta desde el desglose: su sociedad, en vez del ámbito de arriba.
    if (soloEmpresa) { p.delete('projectId'); p.set('issuerId', soloEmpresa); }
    // Un campus concreto desde el desglose: sustituye a la empresa, no se suma.
    if (soloCampus) { p.delete('issuerId'); p.set('projectId', soloCampus); }
    Object.entries(resto).forEach(([k, v]) => p.set(k, v));
    p.set('limite', String(LIMITE_LISTA));
    setFilas(null);
    setError(null);
    // Si falla, se dice: antes se quedaba en «Cargando…» para siempre (#593).
    traerLista(p)
      .then((f) => { if (vivo) setFilas(f); })
      .catch((e) => { if (vivo) setError((e as Error)?.message || 'Error desconocido'); });
    return () => { vivo = false; };
  }, [detalle, base]);

  // Escape cierra, como cualquier ventana.
  useEffect(() => {
    const alPulsar = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [onCerrar]);

  const faltan = filas && detalle.total != null && filas.length < detalle.total;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onClick={onCerrar}>
      <div role="dialog" aria-modal="true" aria-label={detalle.titulo}
        className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-t-xl bg-card sm:rounded-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h3 className="font-semibold">{detalle.titulo}{filas ? ` · ${detalle.total ?? filas.length}` : ''}</h3>
          <Button type="button" onClick={onCerrar} aria-label="Cerrar" variant="ghost" size="icon" className="h-7 w-7"><X size={16} /></Button>
        </div>
        <div className="max-h-[70vh] overflow-auto">
          {/* Si la lista no las trae todas, se dice cuántas enseña (#593). */}
          {faltan && (
            <p className="border-b border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
              Se ven las {filas!.length} más recientes de {detalle.total}.
            </p>
          )}
          {error && <p role="alert" className="p-4 text-sm text-destructive">No se ha podido cargar la lista: {error}</p>}
          {!filas && !error && <p className="p-4 text-sm text-muted-foreground">Cargando…</p>}
          {filas && filas.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nadie.</p>}
          {filas && filas.length > 0 && (
            <Tabla envolver={false} className="min-w-[640px]">
              <thead className="sticky top-0">
                <tr>
                  <Th>Persona</Th>
                  <Th>Campus · gestora</Th>
                  <Th>Enviado</Th>
                  <Th>Contestó</Th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <Fila key={f.id}>
                    <Td className="py-1.5">
                      <Link to={`/leads/${f.lead_id}`} className="font-medium hover:underline">{f.lead_nombre || 'Sin nombre'}</Link>
                      <span className="block text-xs text-muted-foreground">{f.email || 'Sin correo'}</span>
                    </Td>
                    <Td className="py-1.5">
                      {f.proyecto || '—'}
                      <span className="block text-xs text-muted-foreground">{f.gestora || 'Sin gestora'}</span>
                    </Td>
                    <Td className="py-1.5">
                      {fecha(f.enviado_at)}
                      <span className="block text-xs text-muted-foreground">{disparadores[f.disparador] || f.disparador}</span>
                      {f.nota_envio && f.estado !== 'enviado' && <span className="block text-xs text-muted-foreground">{f.nota_envio}</span>}
                    </Td>
                    <Td className="max-w-[20rem] py-1.5">
                      {f.respondido_at
                        ? <>{textoMotivo(f.motivo)}<span className="block whitespace-normal text-xs text-muted-foreground">{fecha(f.respondido_at)}{f.comentario ? ` · «${f.comentario}»` : ''}</span></>
                        : <span className="text-muted-foreground">—</span>}
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          )}
        </div>
      </div>
    </div>
  );
}
