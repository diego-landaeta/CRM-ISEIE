import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowsClockwise, ArrowRight, ChartLineUp, FileCsv, Info, MagnifyingGlass, PlugsConnected, Warning,
} from '@phosphor-icons/react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import {
  googleAnalyticsApi, type Embudo, type EstadoCampus, type PaginaGA,
} from '../api/googleAnalytics.api';

/**
 * Google Analytics: lo que pasa antes del lead (CRM#55).
 *
 * Arriba, el embudo del periodo en una línea: sesiones → prospectos → ventas.
 * Debajo, las sesiones por día (una sola serie: sesiones y prospectos tienen
 * escalas muy distintas y no comparten eje; los prospectos del día van en el
 * tooltip), el reparto por canal de GA4 y, lo que pide la issue, cada página de
 * entrada con sus visitas y sus prospectos: separa «nadie entra» de «entran y
 * no piden».
 *
 * Es de UN campus (cada uno tiene su propiedad de GA4), como Meta Ads.
 */

const num = (n: number | null | undefined) => (n == null ? '—' : new Intl.NumberFormat('es-ES').format(n));
const pct = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const hace = (dias: number) => iso(new Date(Date.now() - dias * 86400000));
const diaCorto = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const cuando = (s: string | null) => (s ? new Date(s).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : 'nunca');

// Los nombres de canal de GA4 (sessionDefaultChannelGroup), en español.
const CANAL: Record<string, string> = {
  'Organic Search': 'Búsqueda orgánica', 'Paid Search': 'Búsqueda de pago', Direct: 'Directo',
  'Organic Social': 'Redes (orgánico)', 'Paid Social': 'Redes (pago)', Referral: 'Referidos',
  Email: 'Email', 'Organic Video': 'Vídeo (orgánico)', 'Paid Video': 'Vídeo (pago)', Display: 'Display',
  'Cross-network': 'Varias redes', 'Organic Shopping': 'Shopping (orgánico)', 'Paid Shopping': 'Shopping (pago)',
  Affiliates: 'Afiliados', 'SMS': 'SMS', 'Mobile Push Notifications': 'Notificaciones', Unassigned: 'Sin asignar',
  'Paid Other': 'Otros de pago', '(not set)': 'Sin dato',
};
const canal = (c: string) => CANAL[c] || c;

/**
 * El diagnóstico de una página. Umbrales deliberadamente prudentes: con pocas
 * visitas no se dice nada, porque 0 prospectos de 12 visitas no prueba nada.
 */
const MIN_SESIONES = 100;
type Diagnostico = { texto: string; tono: 'bien' | 'aviso' | 'neutro'; por: string };
function diagnosticar(p: PaginaGA, media: number | null): Diagnostico | null {
  if (p.sesiones < MIN_SESIONES) {
    return p.leads > 0
      ? null
      : { texto: 'Poca visita', tono: 'neutro', por: `Menos de ${MIN_SESIONES} visitas: el problema es que no la ven (publicidad, posicionamiento).` };
  }
  if (media == null || p.lead_por_sesion == null) return null;
  if (p.lead_por_sesion < media / 2) {
    return { texto: 'Entran y no piden', tono: 'aviso', por: `Convierte ${pct(p.lead_por_sesion)}, menos de la mitad que la media del campus (${pct(media)}): el problema es la página.` };
  }
  if (p.lead_por_sesion >= media * 1.5) {
    return { texto: 'Convierte bien', tono: 'bien', por: `Convierte ${pct(p.lead_por_sesion)}, por encima de la media del campus (${pct(media)}).` };
  }
  return null;
}
const TONO = {
  bien: 'bg-success-soft text-success-soft-foreground',
  aviso: 'bg-warning-soft text-warning-soft-foreground',
  neutro: 'bg-muted text-muted-foreground',
};

function Paso({ valor, texto }: { valor: string; texto: string }) {
  return (
    <div className="flex flex-col items-center justify-center px-3 py-1 text-muted-foreground" aria-hidden="true">
      <ArrowRight size={16} className="max-sm:rotate-90" />
      <span className="text-[12px] tabular-nums font-semibold text-foreground">{valor}</span>
      <span className="text-[12px] text-tenue">{texto}</span>
    </div>
  );
}

function TooltipDia({ active, payload }: { active?: boolean; payload?: Array<{ payload: Embudo['dias'][number] }> }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="font-semibold mb-1">{diaCorto(d.fecha)}</p>
      <p>Sesiones: <span className="tabular-nums font-semibold">{d.sesiones == null ? 'sin dato de GA4' : num(d.sesiones)}</span></p>
      <p>Prospectos: <span className="tabular-nums font-semibold">{num(d.leads)}</span></p>
      <p>Ventas: <span className="tabular-nums font-semibold">{num(d.ventas)}</span></p>
    </div>
  );
}

export default function GoogleAnalyticsPage() {
  const campus = useCampusDeLaPantalla();
  const projectId = campus.id;
  const { can } = usePermission();
  const puedeSincronizar = can('google_analytics.edit');

  const [desde, setDesde] = useState(hace(30));
  const [hasta, setHasta] = useState(hace(1));
  const [estados, setEstados] = useState<EstadoCampus[] | null>(null);
  const [syncActivo, setSyncActivo] = useState(false);
  const [embudo, setEmbudo] = useState<Embudo | null>(null);
  const [paginas, setPaginas] = useState<PaginaGA[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [filtro, setFiltro] = useState('');

  const cargarEstado = useCallback(() => {
    googleAnalyticsApi.estado()
      .then((e) => { setEstados(e?.campus || []); setSyncActivo(Boolean(e?.activo)); })
      .catch(() => setEstados([]));
  }, []);
  useEffect(() => { cargarEstado(); }, [cargarEstado]);

  const estado = useMemo(() => estados?.find((e) => e.project_id === projectId) || null, [estados, projectId]);
  const conectado = Boolean(estado);

  useEffect(() => {
    if (!projectId || !conectado || desde > hasta) return undefined;
    let vivo = true;
    setCargando(true); setError(null);
    Promise.all([
      googleAnalyticsApi.embudo(projectId, desde, hasta),
      googleAnalyticsApi.paginas(projectId, desde, hasta),
    ])
      .then(([e, p]) => { if (vivo) { setEmbudo(e); setPaginas(p || []); } })
      .catch((err: { data?: { error?: string }; message?: string }) => {
        if (vivo) setError(err?.data?.error || err?.message || 'No se pudo cargar');
      })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [projectId, conectado, desde, hasta, estado?.last_synced_at]);

  async function sincronizar() {
    if (!projectId) return;
    setSincronizando(true);
    try {
      const r = await googleAnalyticsApi.sincronizar(projectId);
      toast({ title: 'Google Analytics al día', description: `Traídos los últimos ${r?.dias ?? ''} días.` });
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo sincronizar', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally {
      setSincronizando(false);
      cargarEstado();
    }
  }

  const media = embudo?.total.lead_por_sesion ?? null;
  const filas = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    return f ? paginas.filter((p) => p.pagina.includes(f)) : paginas;
  }, [paginas, filtro]);
  const totalSesionesCanal = useMemo(() => (embudo?.canales || []).reduce((t, c) => t + c.sesiones, 0), [embudo]);

  function descargar() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const cab = ['Página', 'Sesiones', 'Usuarios', 'Eventos clave (GA4)', 'Prospectos', 'Ventas', '% prospecto por sesión', 'Diagnóstico'];
    const lineas = [cab.map(esc).join(';')];
    for (const p of filas) {
      const d = diagnosticar(p, media);
      lineas.push([p.pagina, p.sesiones, p.usuarios, p.eventos_clave, p.leads, p.ventas,
        p.lead_por_sesion == null ? '' : String(p.lead_por_sesion).replace('.', ','), d?.texto || ''].map(esc).join(';'));
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`﻿${lineas.join('\n')}`], { type: 'text/csv;charset=utf-8;' }));
    a.download = `paginas-ga4-${campus.nombre || projectId}-${desde}_${hasta}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas. El campus y el periodo, en
  // barras; el embudo, en una franja; cada bloque, en su sección.
  // La banda solo cuando de verdad hay que elegir (lo mismo que mira ElegirCampus).
  const selector = !campus.fijo && campus.opciones.length > 0 && (
    <div className="border-b border-border px-4 py-2.5 lg:px-6">
      <ElegirCampus campus={campus} que="sus visitas" />
    </div>
  );
  const cabecera = <PageHeader title="Google Analytics" subtitle="Lo que pasa antes del lead" />;

  if (!projectId) {
    return (
      <Pantalla>
        {cabecera}
        {selector}
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Elige un campus para ver sus visitas.</p>
      </Pantalla>
    );
  }
  if (estados === null) {
    return (
      <Pantalla>
        {cabecera}
        {selector}
        <div className="h-40 animate-pulse border-b border-border bg-muted/40" aria-busy="true" />
      </Pantalla>
    );
  }

  if (!conectado) {
    return (
      <Pantalla>
        {cabecera}
        {selector}
        <Seccion titulo={<span className="flex items-center gap-2"><PlugsConnected size={16} /> {campus.nombre || 'Este campus'} no tiene Google Analytics conectado</span>}>
          <ol className="max-w-2xl list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>En Google Cloud, crea una cuenta de servicio y descarga su clave en JSON.</li>
            <li>En GA4, en <em>Administrar › Gestión del acceso a la propiedad</em>, da a su correo el rol <strong>Lector</strong>.</li>
            {/* CRM-ISEIE#899: en ISEIE no hay «Configuración › Claves»; la clave se pone en la
                tarjeta del campus de Integraciones, que lleva el paso a paso entero. */}
            <li>En <Link to="/accounting/integrations" className="text-primary underline">Configuración › Integraciones</Link>, tarjeta <strong>Google Analytics 4</strong> de este campus: sube el JSON, escribe el ID de la propiedad (solo números, no el «G-…» de la web) y guarda. Se prueba solo.</li>
          </ol>
        </Seccion>
      </Pantalla>
    );
  }

  const t = embudo?.total;
  const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-[13px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  return (
    <Pantalla>
      {cabecera}
      {selector}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 lg:px-6">
        <div className="min-w-0">
          <p className="text-[12.5px] text-muted-foreground">
            Propiedad {estado?.property_id || '—'} · Última sincronización: {cuando(estado?.last_synced_at || null)}
            {!syncActivo && ' · la sincronización automática está apagada'}
          </p>
          {estado?.last_status === 'error' && (
            <p className="mt-1 flex items-start gap-1.5 text-[12.5px] text-destructive" role="alert">
              <Warning size={14} weight="bold" className="mt-0.5 shrink-0" /> La última vez falló: {estado.last_error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)}
            aria-label="Desde" className={campo} />
          <span className="hidden text-[13px] text-tenue sm:inline">hasta</span>
          <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)}
            aria-label="Hasta" className={campo} />
          {puedeSincronizar && (
            <Button variant="outline" onClick={sincronizar} disabled={sincronizando}>
              <ArrowsClockwise size={14} weight="bold" className={sincronizando ? 'animate-spin' : ''} />
              {sincronizando ? 'Sincronizando…' : 'Sincronizar ahora'}
            </Button>
          )}
        </div>
      </div>

      {error ? (
        <p className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive lg:px-6">{error}</p>
      ) : cargando && !embudo ? (
        <div className="h-64 animate-pulse border-b border-border bg-muted/40" aria-busy="true" />
      ) : embudo && t ? (
        <>
          {/* El embudo en una línea (subfase 4): las cifras de la franja, con el paso entre ellas. */}
          <section aria-label="El embudo del periodo"
            className="grid grid-cols-1 items-center border-b border-border bg-card sm:grid-cols-[1fr_auto_1fr_auto_1fr]">
            <CifraFranja titulo="Sesiones" cifra={num(t.sesiones)} detalle={t.sesiones == null ? 'GA4 no tiene datos de este periodo' : 'Visitas a la web, de GA4'} />
            <Paso valor={pct(t.lead_por_sesion)} texto="piden información" />
            <CifraFranja titulo="Prospectos" cifra={num(t.leads)} detalle="Entraron en el CRM en el periodo" />
            <Paso valor={pct(t.venta_por_lead)} texto="compran" />
            <CifraFranja titulo="Ventas" cifra={num(t.ventas)} detalle="De esos prospectos, con algún cobro" />
          </section>

          {/* Sesiones por día */}
          <Seccion
            titulo={<span className="flex items-center gap-2"><ChartLineUp size={16} /> Sesiones por día</span>}
            detalle="Pasa el ratón por un día para ver sus prospectos y ventas. Un hueco es un día sin dato de GA4, no un cero."
          >
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={embudo.dias} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="2 4" vertical={false} />
                  <XAxis dataKey="fecha" tickFormatter={diaCorto} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip content={<TooltipDia />} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3' }} />
                  <Line type="monotone" dataKey="sesiones" name="Sesiones" stroke="hsl(var(--primary))" strokeWidth={2}
                    dot={false} activeDot={{ r: 5, stroke: 'hsl(var(--card))', strokeWidth: 2 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Seccion>

          {/* Canal (un tercio) y páginas (dos tercios) lado a lado en pantallas anchas, con una línea entre ellas. */}
          <div className="grid border-b border-border xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] [&>section]:border-b-0 [&>section]:border-border max-xl:[&>section+section]:border-t xl:[&>section+section]:border-l">
            {/* Por canal */}
            <Seccion titulo="Por dónde llegan" detalle="Canal de la sesión según GA4." className="min-w-0">
              {embudo.canales.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin sesiones en el periodo.</p>
              ) : (
                <ul className="space-y-2 pt-1">
                  {embudo.canales.map((c) => (
                    <li key={c.canal} className="text-[13px]">
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{canal(c.canal)}</span>
                        <span className="tabular-nums text-muted-foreground">{num(c.sesiones)}</span>
                      </div>
                      <span className="mt-1 block h-1.5 rounded-full bg-primary/70"
                        style={{ width: `${Math.max(2, (c.sesiones / Math.max(1, totalSesionesCanal)) * 100)}%` }} />
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            {/* Por página (subfase 3) */}
            <Seccion
              titulo="Por página de entrada"
              sinRelleno
              className="min-w-0"
              detalle={<span className="block max-w-xl">
                Si un curso no vende: ¿nadie entra en su página o entran y no piden información? Los prospectos se
                cuentan por la página por la que llegaron al formulario.
              </span>}
              accion={
                <Button variant="ghost" size="sm" onClick={descargar} disabled={!filas.length}>
                  <FileCsv size={14} weight="bold" /> CSV
                </Button>
              }
            >
              <div className="flex flex-wrap items-center gap-2 border-y border-border/60 px-4 py-2.5 lg:px-6">
                <label className="relative">
                  <span className="sr-only">Buscar página</span>
                  <MagnifyingGlass size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="/curso/…"
                    className={`${campo} w-48 pl-8`} />
                </label>
              </div>
              {filas.length === 0 ? (
                <p className="px-4 py-3 text-sm text-muted-foreground lg:px-6">No hay páginas en el periodo.</p>
              ) : (
                <Tabla>
                  <thead>
                    <tr>
                      <Th>Página</Th>
                      <Th numero>Sesiones</Th>
                      <Th numero>Prospectos</Th>
                      <Th numero title="Prospectos por cada 100 sesiones">% piden</Th>
                      <Th numero>Ventas</Th>
                      <Th>Diagnóstico</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((p) => {
                      const d = diagnosticar(p, media);
                      return (
                        <Fila key={p.pagina}>
                          <Td className="max-w-[280px] truncate font-mono text-[12.5px]" title={p.pagina}>{p.pagina}</Td>
                          <Td numero>{num(p.sesiones)}</Td>
                          <Td numero>{num(p.leads)}</Td>
                          <Td numero>{pct(p.lead_por_sesion)}</Td>
                          <Td numero>{num(p.ventas)}</Td>
                          <Td>
                            {d && <span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium ${TONO[d.tono]}`} title={d.por}>{d.texto}</span>}
                          </Td>
                        </Fila>
                      );
                    })}
                  </tbody>
                </Tabla>
              )}
              <p className="flex items-start gap-1.5 px-4 py-2.5 text-[12px] text-muted-foreground lg:px-6">
                <Info size={12} className="mt-0.5 shrink-0" />
                El diagnóstico compara con la media del campus ({pct(media)}) y solo opina con {MIN_SESIONES} sesiones o más.
              </p>
            </Seccion>
          </div>
        </>
      ) : null}
    </Pantalla>
  );
}
