import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowsClockwise, ChartLineUp, Info, MagnifyingGlass, PlugsConnected, Warning, Lightbulb, FileX,
} from '@phosphor-icons/react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import Chip from '@/shared/components/ui/Chip';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import {
  searchConsoleApi, LIMITE_CONSULTAS, LIMITE_PAGINAS, type EstadoCampus, type DiaGsc, type Totales,
} from '../api/searchConsole.api';
import { useOrganicTraffic, PRESET_PERIODS, type Preset } from '../hooks/useOrganicTraffic';
import { LineaSemana, useSemanaGsc } from '../components/LineaSemana';
import { BotonCsv, consultasEnCsv, paginasEnCsv, nombreFichero } from '../components/ExportarCsvGsc';

/**
 * Tráfico orgánico (CRM#36): lo que pasa en Google antes de la visita, de UN
 * campus (cada uno tiene su propiedad de Search Console).
 *
 * Lo que pidió Carlos (tarea 222): clics, impresiones, CTR y posición
 * comparando con el periodo anterior; las páginas con muchas impresiones y CTR
 * bajo, para que Julián mejore títulos y descripciones; y el aviso de las
 * páginas de formación que Google no tiene indexadas.
 */

const num = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat('es-ES').format(n));
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`);
const pos = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const diaCorto = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const cuando = (s: string | null) => (s ? new Date(s).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : 'nunca');

/**
 * La variación respecto al periodo anterior. En la posición, bajar es mejorar
 * (la 3 es mejor que la 8), así que se mira al revés.
 */
function Variacion({ ahora, antes, menosEsMejor = false, enPuntos = false }: {
  ahora: number | null; antes: number | null; menosEsMejor?: boolean; enPuntos?: boolean;
}) {
  if (ahora == null || antes == null) return <span className="text-muted-foreground">sin periodo anterior</span>;
  const dif = enPuntos ? ahora - antes : (antes === 0 ? null : ((ahora - antes) / antes) * 100);
  if (dif == null) return <span className="text-muted-foreground">antes: 0</span>;
  if (Math.abs(dif) < 0.05) return <span className="text-muted-foreground">igual que antes</span>;
  const mejora = menosEsMejor ? dif < 0 : dif > 0;
  const texto = enPuntos
    ? `${dif > 0 ? '+' : '−'}${Math.abs(dif).toLocaleString('es-ES', { maximumFractionDigits: 1 })}`
    : `${dif > 0 ? '+' : '−'}${Math.abs(dif).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`;
  return <span className={mejora ? 'text-success' : 'text-destructive'}>{texto} vs. periodo anterior</span>;
}

function TooltipDia({ active, payload }: { active?: boolean; payload?: Array<{ payload: DiaGsc }> }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-semibold mb-1">{diaCorto(d.fecha)}</p>
      {d.clics == null ? <p>Sin datos de Search Console</p> : (
        <>
          <p>Clics: <span className="tabular-nums font-semibold">{num(d.clics)}</span></p>
          <p>Impresiones: <span className="tabular-nums font-semibold">{num(d.impresiones)}</span></p>
          <p>CTR: <span className="tabular-nums font-semibold">{pct(d.ctr)}</span></p>
          <p>Posición: <span className="tabular-nums font-semibold">{pos(d.posicion)}</span></p>
        </>
      )}
    </div>
  );
}

function Posicion({ value }: { value: number | null }) {
  const v = Number(value || 0);
  let color = 'bg-muted text-muted-foreground';
  if (v > 0 && v <= 3) color = 'bg-success-soft text-success-soft-foreground';
  else if (v > 0 && v <= 10) color = 'bg-info-soft text-info-soft-foreground';
  else if (v > 0 && v <= 20) color = 'bg-warning-soft text-warning-soft-foreground';
  else if (v > 20) color = 'bg-destructive-soft text-destructive-soft-foreground';
  return <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium tabular-nums ${color}`}>{pos(value)}</span>;
}

/** Los estados de cobertura de Google más habituales, en español. */
const COBERTURA: Record<string, string> = {
  'Submitted and indexed': 'Enviada e indexada',
  'Indexed, not submitted in sitemap': 'Indexada, sin estar en el sitemap',
  'Crawled - currently not indexed': 'Rastreada, sin indexar',
  'Discovered - currently not indexed': 'Descubierta, sin indexar',
  'URL is unknown to Google': 'Google no la conoce',
  'Excluded by ‘noindex’ tag': 'Excluida por «noindex»',
  'Page with redirect': 'Página con redirección',
  'Not found (404)': 'No encontrada (404)',
  'Duplicate without user-selected canonical': 'Duplicada, sin canónica elegida',
  'Duplicate, Google chose different canonical than user': 'Duplicada: Google eligió otra canónica',
  'Alternate page with proper canonical tag': 'Alternativa con su canónica',
  'Blocked by robots.txt': 'Bloqueada por robots.txt',
  'Soft 404': '404 suave',
};
const cobertura = (c: string | null) => (c ? COBERTURA[c] || c : '');
const VEREDICTO: Record<string, { texto: string; tono: string }> = {
  PASS: { texto: 'Indexada', tono: 'bg-success-soft text-success-soft-foreground' },
  PARTIAL: { texto: 'Con avisos', tono: 'bg-warning-soft text-warning-soft-foreground' },
  NEUTRAL: { texto: 'No indexada', tono: 'bg-warning-soft text-warning-soft-foreground' },
  FAIL: { texto: 'Con error', tono: 'bg-destructive-soft text-destructive-soft-foreground' },
  ERROR: { texto: 'No se pudo mirar', tono: 'bg-muted text-muted-foreground' },
};
const veredicto = (v: string) => VEREDICTO[v] || { texto: v, tono: 'bg-muted text-muted-foreground' };

export default function SeoPage() {
  const campus = useCampusDeLaPantalla();
  const projectId = campus.id;
  const { can } = usePermission();
  const puedeSincronizar = can('search_console.edit');
  const puedeVer = can('search_console.view');

  const [estados, setEstados] = useState<EstadoCampus[] | null>(null);
  const [syncActivo, setSyncActivo] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [buscarConsulta, setBuscarConsulta] = useState('');
  const [buscarPagina, setBuscarPagina] = useState('');
  const [soloOportunidades, setSoloOportunidades] = useState(false);

  const cargarEstado = useCallback(() => {
    searchConsoleApi.estado()
      .then((e) => { setEstados(e?.campus || []); setSyncActivo(Boolean(e?.activo)); })
      .catch(() => setEstados([]));
  }, []);
  useEffect(() => { cargarEstado(); }, [cargarEstado]);

  const estado = useMemo(() => estados?.find((e) => e.project_id === projectId) || null, [estados, projectId]);
  const conectado = Boolean(estado);
  const seo = useOrganicTraffic(projectId, conectado, estado?.last_synced_at);
  const semana = useSemanaGsc(projectId, conectado, estado?.last_synced_at);

  const consultas = useMemo(() => {
    const f = buscarConsulta.trim().toLowerCase();
    return f ? seo.consultas.filter((c) => c.consulta.toLowerCase().includes(f)) : seo.consultas;
  }, [seo.consultas, buscarConsulta]);
  const paginas = useMemo(() => {
    const f = buscarPagina.trim().toLowerCase();
    return (seo.paginas?.filas || []).filter((p) =>
      (!soloOportunidades || p.oportunidad) && (!f || `${p.host}${p.ruta}`.includes(f)));
  }, [seo.paginas, buscarPagina, soloOportunidades]);
  const oportunidades = useMemo(() => (seo.paginas?.filas || []).filter((p) => p.oportunidad).length, [seo.paginas]);
  const sinIndexar = useMemo(() => (seo.indexacion?.paginas || []).filter((p) => p.veredicto !== 'PASS'), [seo.indexacion]);

  async function sincronizar() {
    if (!projectId) return;
    setSincronizando(true);
    try {
      const r = await searchConsoleApi.sincronizar(projectId);
      toast({ title: 'Search Console al día', description: `Traídos los últimos ${r?.dias ?? ''} días.` });
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo sincronizar', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally {
      setSincronizando(false);
      cargarEstado();
    }
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas. El campus y el periodo, en
  // barras; las cifras, en una franja; cada bloque, en su sección.
  const selector = (
    <div className="border-b border-border px-4 py-2.5 empty:hidden lg:px-6">
      <ElegirCampus campus={campus} que="su tráfico orgánico" />
    </div>
  );
  const cabecera = (acciones?: ReactNode) => (
    <PageHeader title="Tráfico orgánico" subtitle="Search Console" actions={acciones} />
  );

  if (!projectId) {
    return (
      <Pantalla>
        {cabecera()}
        {selector}
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Elige un campus para ver su tráfico orgánico.</p>
      </Pantalla>
    );
  }
  if (estados === null) {
    return (
      <Pantalla>
        {cabecera()}
        {selector}
        <div className="h-40 animate-pulse border-b border-border bg-muted/40" aria-busy="true" />
      </Pantalla>
    );
  }

  if (!conectado) {
    return (
      <Pantalla>
        {cabecera()}
        {selector}
        <Seccion titulo={<span className="flex items-center gap-2"><PlugsConnected size={16} /> {campus.nombre || 'Este campus'} no tiene Search Console conectado</span>}>
          <ol className="max-w-2xl list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>En Google Cloud, activa la «Google Search Console API» y crea una cuenta de servicio con su clave en JSON (puede ser la misma de Google Analytics).</li>
            <li>En Search Console, en <em>Configuración › Usuarios y permisos</em> de la propiedad, añade el correo de la cuenta de servicio (permiso «Restringido» basta).</li>
            {/* CRM-ISEIE#899: en ISEIE no hay «Configuración › Claves»; la clave se pone en la
                tarjeta del campus de Integraciones, que lleva el paso a paso entero. */}
            <li>En <Link to="/accounting/integrations" className="text-primary underline">Configuración › Integraciones</Link>, tarjeta <strong>Search Console</strong> de este campus: sube el JSON, elige la propiedad («sc-domain:tuweb.com» o «https://tuweb.com/»; «Buscar mis propiedades» las lista) y guarda. Se prueba solo.</li>
          </ol>
        </Seccion>
      </Pantalla>
    );
  }

  const r = seo.resumen;
  const t: (Totales & { dias: number }) | undefined = r?.total;
  const a = r?.anterior;
  const conAnterior = Boolean(a && a.dias > 0);
  const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-[13px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  return (
    <Pantalla>
      {cabecera(puedeSincronizar ? (
        <Button variant="outline" onClick={sincronizar} disabled={sincronizando}>
          <ArrowsClockwise size={14} weight="bold" className={sincronizando ? 'animate-spin' : ''} />
          {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
        </Button>
      ) : undefined)}
      {selector}

      <div className="border-b border-border px-4 py-2.5 lg:px-6">
        <p className="text-[12.5px] text-muted-foreground">
          {estado?.site_url || '—'} · Última sincronización: {cuando(estado?.last_synced_at || null)}
          {r?.ultimo_dia && ` · Datos hasta el ${diaCorto(r.ultimo_dia)}`}
          {!syncActivo && ' · la sincronización automática está apagada'}
        </p>
        <div className="mt-1"><LineaSemana semana={semana} /></div>
      </div>
      {estado?.last_status === 'error' && (
        <p className="flex items-start gap-1.5 border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive lg:px-6" role="alert">
          <Warning size={14} weight="bold" className="mt-0.5 shrink-0" /> La última vez falló: {estado.last_error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Periodo">
          {Object.entries(PRESET_PERIODS).map(([k, v]) => (
            <Chip key={k}
              onClick={() => { seo.setCustomRange(null); seo.setPreset(k as Preset); }}
              activo={seo.preset === k && !seo.customRange}
              aria-pressed={seo.preset === k && !seo.customRange}>
              {v.label}
            </Chip>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input type="date" value={seo.range.fechaDesde} max={seo.range.fechaHasta}
            onChange={(e) => seo.setCustomRange({ ...seo.range, fechaDesde: e.target.value })}
            aria-label="Desde" className={campo} />
          <span className="hidden text-[13px] text-tenue sm:inline">hasta</span>
          <input type="date" value={seo.range.fechaHasta} min={seo.range.fechaDesde}
            onChange={(e) => seo.setCustomRange({ ...seo.range, fechaHasta: e.target.value })}
            aria-label="Hasta" className={campo} />
        </div>
      </div>

      {seo.error ? (
        <p className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive lg:px-6">{seo.error}</p>
      ) : seo.loading && !r ? (
        <div className="h-64 animate-pulse border-b border-border bg-muted/40" aria-busy="true" />
      ) : r && t ? (
        <>
          <FranjaCifras etiqueta="Las cifras del periodo">
            <CifraFranja titulo="Clics" cifra={num(t.clics)} detalle={<Variacion ahora={t.clics} antes={conAnterior ? a!.clics : null} />} />
            <CifraFranja titulo="Impresiones" cifra={num(t.impresiones)} detalle={<Variacion ahora={t.impresiones} antes={conAnterior ? a!.impresiones : null} />} />
            <CifraFranja titulo="CTR medio" cifra={pct(t.ctr)} detalle={<Variacion ahora={t.ctr} antes={conAnterior ? a!.ctr : null} enPuntos />} />
            <CifraFranja titulo="Posición media" cifra={pos(t.posicion)} detalle={<Variacion ahora={t.posicion} antes={conAnterior ? a!.posicion : null} menosEsMejor enPuntos />} />
          </FranjaCifras>
          {conAnterior && (
            <p className="border-b border-border px-4 py-2 text-[12px] text-muted-foreground lg:px-6">
              Periodo anterior: {diaCorto(a!.desde)} – {diaCorto(a!.hasta)}. En la posición, bajar es mejorar.
            </p>
          )}

          <Seccion
            titulo={<span className="flex items-center gap-2"><ChartLineUp size={16} /> Clics por día</span>}
            detalle="Pasa el ratón por un día para ver sus impresiones, CTR y posición. Un hueco es un día que Search Console aún no tiene, no un cero."
          >
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={r.dias} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="fecha" tickFormatter={diaCorto} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip content={<TooltipDia />} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3' }} />
                  <Line type="monotone" dataKey="clics" name="Clics" stroke="hsl(var(--primary))" strokeWidth={2}
                    dot={false} activeDot={{ r: 5, stroke: 'hsl(var(--card))', strokeWidth: 2 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Seccion>

          {/* Indexación de las páginas de formación */}
          <Seccion
            titulo={<span className="flex items-center gap-2"><FileX size={16} /> Páginas de formación sin indexar</span>}
            sinRelleno
            detalle={<>
              Google revisa una vez al día la página de cada formación (la URL de su ficha de producto).
              {seo.indexacion && ` ${num(seo.indexacion.indexadas)} indexadas · ${num(seo.indexacion.no_indexadas)} sin indexar${seo.indexacion.errores ? ` · ${num(seo.indexacion.errores)} sin poder mirar` : ''}.`}
            </>}
          >
            {!seo.indexacion || seo.indexacion.paginas.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-6">Aún no se ha revisado ninguna. Hace falta que las formaciones tengan su URL en la ficha y que sean de {estado?.site_url || 'la propiedad'}.</p>
            ) : sinIndexar.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-success lg:px-6">Todas las páginas de formación revisadas están indexadas.</p>
            ) : (
              <Tabla className="mt-1">
                <thead>
                  <tr>
                    <Th>Formación</Th>
                    <Th>Página</Th>
                    <Th>Estado</Th>
                    <Th>Por qué</Th>
                  </tr>
                </thead>
                <tbody>
                  {sinIndexar.map((p) => {
                    const v = veredicto(p.veredicto);
                    return (
                      <Fila key={p.url}>
                        <Td className="whitespace-normal">{p.producto || '—'}</Td>
                        <Td className="whitespace-normal break-all font-mono text-[12.5px]"><a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">{p.url}</a></Td>
                        <Td><span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium ${v.tono}`}>{v.texto}</span></Td>
                        <Td className="whitespace-normal text-muted-foreground">{p.error || cobertura(p.cobertura)}</Td>
                      </Fila>
                    );
                  })}
                </tbody>
              </Tabla>
            )}
          </Seccion>

          {/* Búsquedas y páginas lado a lado en pantallas anchas, con una línea entre ellas. */}
          <div className="grid border-b border-border xl:grid-cols-2 [&>section]:border-b-0 [&>section]:border-border max-xl:[&>section+section]:border-t xl:[&>section+section]:border-l">
            {/* Búsquedas */}
            <Seccion
              titulo="Búsquedas"
              sinRelleno
              className="min-w-0"
              detalle="Lo que escribe la gente en Google antes de entrar. Google oculta las poco frecuentes."
              accion={puedeVer ? <BotonCsv etiqueta="búsquedas" filas={consultas.length} tope={LIMITE_CONSULTAS}
                recortada={seo.consultas.length >= LIMITE_CONSULTAS}
                generar={() => consultasEnCsv(consultas)}
                nombre={nombreFichero('busquedas', campus.nombre || String(projectId), seo.range.fechaDesde, seo.range.fechaHasta)} /> : undefined}
            >
              <div className="flex flex-wrap items-center gap-2 border-y border-border/60 px-4 py-2.5 lg:px-6">
                <label className="relative">
                  <span className="sr-only">Buscar búsqueda</span>
                  <MagnifyingGlass size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input value={buscarConsulta} onChange={(e) => setBuscarConsulta(e.target.value)} placeholder="máster…"
                    className={`${campo} w-48 pl-8`} />
                </label>
              </div>
              {consultas.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground lg:px-6">No hay búsquedas en el periodo.</p>
              ) : (
                <div className="relative max-h-[520px] overflow-auto">
                  <Tabla envolver={false}>
                    <thead className="sticky top-0">
                      <tr>
                        <Th>Búsqueda</Th>
                        <Th numero>Clics</Th>
                        <Th numero title="Clics en el periodo anterior">Antes</Th>
                        <Th numero>Impr.</Th>
                        <Th numero>CTR</Th>
                        <Th numero>Pos.</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {consultas.map((c) => (
                        <Fila key={c.consulta}>
                          <Td className="max-w-[260px] truncate" title={c.consulta}>{c.consulta}</Td>
                          <Td numero className="font-semibold">{num(c.clics)}</Td>
                          <Td numero className="text-muted-foreground">{num(c.clics_antes)}</Td>
                          <Td numero>{num(c.impresiones)}</Td>
                          <Td numero>{pct(c.ctr)}</Td>
                          <Td numero><Posicion value={c.posicion} /></Td>
                        </Fila>
                      ))}
                    </tbody>
                  </Tabla>
                </div>
              )}
            </Seccion>

            {/* Páginas */}
            <Seccion
              titulo="Páginas"
              sinRelleno
              className="min-w-0"
              detalle={<span className="block max-w-md">
                <Lightbulb size={12} className="inline -mt-0.5 text-warning" /> <strong>Oportunidad</strong>: Google ya la enseña
                (100 impresiones o más, en las dos primeras páginas) pero se pincha menos de la mitad que la media del campus
                ({pct(seo.paginas?.ctr_medio)}): toca mejorar el título y la descripción.
              </span>}
              accion={puedeVer ? <BotonCsv etiqueta="páginas" filas={paginas.length} tope={LIMITE_PAGINAS}
                recortada={(seo.paginas?.filas.length || 0) >= LIMITE_PAGINAS}
                generar={() => paginasEnCsv(paginas)}
                nombre={nombreFichero('paginas', campus.nombre || String(projectId), seo.range.fechaDesde, seo.range.fechaHasta)} /> : undefined}
            >
              <div className="flex flex-wrap items-center gap-2 border-y border-border/60 px-4 py-2.5 lg:px-6">
                <label className="inline-flex h-8 items-center gap-1.5 text-[13px]">
                  <input type="checkbox" checked={soloOportunidades} onChange={(e) => setSoloOportunidades(e.target.checked)} />
                  Solo oportunidades ({num(oportunidades)})
                </label>
                <label className="relative">
                  <span className="sr-only">Buscar página</span>
                  <MagnifyingGlass size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input value={buscarPagina} onChange={(e) => setBuscarPagina(e.target.value)} placeholder="/curso/…"
                    className={`${campo} w-44 pl-8`} />
                </label>
              </div>
              {paginas.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground lg:px-6">{soloOportunidades ? 'Ninguna página es oportunidad en este periodo.' : 'No hay páginas en el periodo.'}</p>
              ) : (
                <div className="relative max-h-[520px] overflow-auto">
                  <Tabla envolver={false}>
                    <thead className="sticky top-0">
                      <tr>
                        <Th>Página</Th>
                        <Th numero>Clics</Th>
                        <Th numero>Impr.</Th>
                        <Th numero>CTR</Th>
                        <Th numero>Pos.</Th>
                        <Th />
                      </tr>
                    </thead>
                    <tbody>
                      {paginas.map((p) => {
                        const v = p.indexacion && p.indexacion.veredicto !== 'PASS' ? veredicto(p.indexacion.veredicto) : null;
                        return (
                          <Fila key={`${p.host}${p.ruta}`}>
                            <Td className="max-w-[240px] truncate font-mono text-[12.5px]" title={`${p.host}${p.ruta}`}>
                              <span className="text-muted-foreground">{p.host}</span>{p.ruta}
                            </Td>
                            <Td numero className="font-semibold">{num(p.clics)}</Td>
                            <Td numero>{num(p.impresiones)}</Td>
                            <Td numero>{pct(p.ctr)}</Td>
                            <Td numero><Posicion value={p.posicion} /></Td>
                            <Td className="space-x-1">
                              {p.oportunidad && <span className="inline-flex h-[22px] items-center rounded-[6px] bg-warning-soft px-2 text-[12px] font-medium text-warning-soft-foreground">Oportunidad</span>}
                              {v && <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium ${v.tono}`} title={cobertura(p.indexacion?.cobertura || null)}>{v.texto}</span>}
                            </Td>
                          </Fila>
                        );
                      })}
                    </tbody>
                  </Tabla>
                </div>
              )}
            </Seccion>
          </div>

          <p className="flex items-start gap-1.5 border-b border-border px-4 py-2.5 text-[12px] text-muted-foreground lg:px-6">
            <Info size={12} className="mt-0.5 shrink-0" />
            Los clics de Search Console no son las visitas de Google Analytics: GA4 no cuenta a quien rechaza las cookies y un clic no
            siempre abre sesión. Search Console va 2–3 días por detrás, por eso el periodo acaba hace 3 días.
          </p>
        </>
      ) : null}
    </Pantalla>
  );
}
