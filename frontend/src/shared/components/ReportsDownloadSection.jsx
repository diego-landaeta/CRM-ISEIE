// Sección de reportes descargables. Rango de fechas + una tarjeta por reporte
// con Excel/CSV. Pega a /reports/<key> y arma el archivo en el navegador.
import { useState, useEffect } from 'react';
import { DownloadSimple, FileXls, FileCsv, CalendarBlank, ChartBar, UsersThree, Receipt, ListChecks, Invoice, Trophy, Eye, X } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import { nombreDelPais, opcionesDePais } from '@/shared/lib/paises';

const ESTADO = {
  nuevo: 'Nuevo', por_contactar: 'Por contactar', contactado: 'Contactado',
  en_seguimiento: 'En seguimiento', convertido: 'Convertido', no_interesado: 'No interesado',
  proxima_convocatoria: 'Próxima convocatoria',
};

const REPORTS = [
  {
    key: 'resumen-mensual', label: 'Resumen mensual', icon: ChartBar,
    desc: 'Por mes: prospectos entrados, convertidos, tasa de conversión, ventas y cobrado.',
    cols: [
      { h: 'Mes', k: 'mes' }, { h: 'Prospectos', k: 'prospectos', t: 'number' },
      { h: 'Convertidos', k: 'convertidos', t: 'number' }, { h: 'Tasa %', k: 'tasa_conversion', t: 'number' },
      { h: 'Ventas €', k: 'ventas', t: 'number' }, { h: 'Cobrado €', k: 'cobrado', t: 'number' },
    ],
  },
  {
    key: 'prospectos', label: 'Prospectos', icon: UsersThree,
    desc: 'Prospectos por fecha de entrada, con el valor estimado del producto de interés.',
    cols: [
      { h: 'Proyecto', k: 'proyecto' }, { h: 'Nombre', k: 'nombre' }, { h: 'Teléfono', k: 'telefono' },
      { h: 'Email', k: 'email' }, { h: 'Estado', k: 'estado', t: 'estado' }, { h: 'Producto', k: 'producto' },
      { h: 'Valor estimado', k: 'valor_estimado', t: 'number' }, { h: 'Responsable', k: 'responsable' },
      { h: 'País de entrada', k: 'pais_entrada', t: 'pais' },
      { h: 'Fecha entrada', k: 'fecha_entrada', t: 'date' },
    ],
  },
  {
    key: 'ventas', label: 'Ventas (conversiones)', icon: Receipt,
    desc: 'Una fila por venta, según su fecha de conversión. No incluye cuotas ni abonos como ventas adicionales.',
    cols: [
      { h: 'Fecha venta', k: 'fecha_venta', t: 'date' }, { h: 'Cliente', k: 'cliente' },
      { h: 'Formación', k: 'formacion' }, { h: 'Venta total €', k: 'venta_total', t: 'number' },
      { h: 'Cobrado €', k: 'cobrado', t: 'number' }, { h: 'Pendiente €', k: 'pendiente', t: 'number' },
      { h: 'Estado pago', k: 'estado_pago' }, { h: 'Estado lead', k: 'estado', t: 'estado' },
      { h: 'Responsable', k: 'responsable' }, { h: 'País', k: 'pais' },
      { h: 'País de entrada', k: 'pais_entrada', t: 'pais' },
      { h: 'Método', k: 'metodo_pago' }, { h: 'Proyecto', k: 'proyecto' },
    ],
  },
  {
    key: 'general', label: 'General (todos los contactos)', icon: ListChecks,
    desc: 'Todos: prospectos y convertidos. Valor estimado en prospectos e importe real en clientes.',
    cols: [
      { h: 'Proyecto', k: 'proyecto' }, { h: 'Nombre', k: 'nombre' }, { h: 'Teléfono', k: 'telefono' },
      { h: 'Estado', k: 'estado', t: 'estado' }, { h: 'País', k: 'pais' },
      { h: 'País de entrada', k: 'pais_entrada', t: 'pais' },
      { h: 'Producto interés', k: 'producto_interes' }, { h: 'Valor estimado', k: 'valor_estimado', t: 'number' },
      { h: 'Producto contratado', k: 'producto_contratado' }, { h: 'Venta total', k: 'venta_total', t: 'number' },
      { h: 'Cobrado', k: 'venta_cobrado', t: 'number' }, { h: 'Pendiente', k: 'venta_pendiente', t: 'number' },
      { h: 'Método', k: 'metodo_pago' }, { h: 'Responsable', k: 'responsable' },
      { h: 'Fecha entrada', k: 'fecha_entrada', t: 'date' },
      { h: 'Fecha venta', k: 'fecha_venta', t: 'date' },
    ],
  },
  {
    key: 'ventas-vendedora', label: 'Ventas por vendedora', icon: Trophy,
    desc: 'Ventas agrupadas por el responsable del lead: nº de ventas, clientes, total, cobrado y pendiente.',
    cols: [
      { h: 'Vendedora', k: 'vendedora' }, { h: 'Ventas', k: 'ventas', t: 'number' },
      { h: 'Clientes', k: 'clientes', t: 'number' }, { h: 'Total €', k: 'total', t: 'number' },
      { h: 'Cobrado €', k: 'cobrado', t: 'number' }, { h: 'Pendiente €', k: 'pendiente', t: 'number' },
    ],
  },
  {
    key: 'ventas-asesora', label: 'Ventas por asesora (detalle)', icon: Trophy,
    desc: 'Una fila por venta con su asesora, la fecha, el cliente y sus datos de contacto, el importe y como va el cobro.',
    cols: [
      { h: 'Asesora', k: 'asesora' }, { h: 'Fecha venta', k: 'fecha_venta', t: 'date' },
      { h: 'Cliente', k: 'cliente' }, { h: 'Email', k: 'cliente_email' },
      { h: 'Telefono', k: 'cliente_telefono' }, { h: 'Pais', k: 'pais' },
      { h: 'País de entrada', k: 'pais_entrada', t: 'pais' },
      { h: 'Formacion', k: 'formacion' }, { h: 'Venta total EUR', k: 'venta_total', t: 'number' },
      { h: 'Cobrado EUR', k: 'cobrado', t: 'number' }, { h: 'Pendiente EUR', k: 'pendiente', t: 'number' },
      { h: 'Estado pago', k: 'estado_pago' }, { h: 'Metodo', k: 'metodo_pago' },
      { h: 'N cobros', k: 'num_cobros', t: 'number' },
      { h: 'Cuotas pendientes', k: 'cuotas_pendientes', t: 'number' },
      { h: 'N facturas', k: 'facturas', t: 'number' },
      { h: 'Estado lead', k: 'estado_lead', t: 'estado' },
      { h: 'Fecha entrada', k: 'fecha_entrada', t: 'date' }, { h: 'Proyecto', k: 'proyecto' },
    ],
  },
  {
    key: 'asesoras-mes', label: 'Asesoras por mes', icon: UsersThree,
    desc: 'Por asesora y mes: leads que le entraron, ventas cerradas, tasa de conversion, lo vendido y lo cobrado ese mes.',
    cols: [
      { h: 'Mes', k: 'mes' }, { h: 'Asesora', k: 'asesora' },
      { h: 'Leads', k: 'leads', t: 'number' }, { h: 'Ventas', k: 'ventas', t: 'number' },
      { h: 'Mensualidades cobradas', k: 'mensualidades', t: 'number' },
      { h: 'Clientes', k: 'clientes', t: 'number' },
      { h: 'Tasa conversion %', k: 'tasa_conversion', t: 'number' },
      { h: 'Vendido EUR', k: 'vendido', t: 'number' }, { h: 'Cobrado EUR', k: 'cobrado', t: 'number' },
      { h: 'Cobrado de ventas EUR', k: 'cobrado_venta', t: 'number' },
      { h: 'Cobrado de cuotas EUR', k: 'cobrado_cuotas', t: 'number' },
      { h: 'Ticket medio EUR', k: 'ticket_medio', t: 'number' },
    ],
  },
  {
    key: 'paises', label: 'Países', icon: ChartBar,
    desc: 'Ventas por país, deducido del prefijo del teléfono. La columna de país fiscal no sirve: casi todos los leads tienen España por defecto.',
    cols: [
      { h: 'País', k: 'pais' }, { h: 'Ventas', k: 'ventas', t: 'number' },
      { h: 'Clientes', k: 'clientes', t: 'number' },
      { h: 'Vendido EUR', k: 'vendido', t: 'number' },
      { h: 'Cobrado EUR', k: 'cobrado', t: 'number' },
    ],
  },
  {
    key: 'formaciones', label: 'Formaciones más vendidas', icon: ListChecks,
    desc: 'Ranking de formaciones. Cada fila dice si viene del catálogo o de texto tecleado a mano.',
    cols: [
      { h: 'Formación', k: 'formacion' }, { h: 'Origen del dato', k: 'origen' },
      { h: 'Ventas', k: 'ventas', t: 'number' }, { h: 'Clientes', k: 'clientes', t: 'number' },
      { h: 'Vendido EUR', k: 'vendido', t: 'number' },
      { h: 'Ticket medio EUR', k: 'ticket_medio', t: 'number' },
    ],
  },
  {
    key: 'general-facturacion', label: 'General + Facturación', icon: Invoice,
    desc: 'Lo mismo que el general, más lo facturado (nº de facturas e importe facturado).',
    cols: [
      { h: 'Proyecto', k: 'proyecto' }, { h: 'Nombre', k: 'nombre' }, { h: 'Teléfono', k: 'telefono' },
      { h: 'Estado', k: 'estado', t: 'estado' }, { h: 'Producto interés', k: 'producto_interes' },
      { h: 'Valor estimado', k: 'valor_estimado', t: 'number' }, { h: 'Producto contratado', k: 'producto_contratado' },
      { h: 'Venta total', k: 'venta_total', t: 'number' }, { h: 'Cobrado', k: 'venta_cobrado', t: 'number' },
      { h: 'Pendiente', k: 'venta_pendiente', t: 'number' }, { h: 'Nº facturas', k: 'num_facturas', t: 'number' },
      { h: 'Facturado', k: 'facturado', t: 'number' }, { h: 'Facturas', k: 'facturas' },
      { h: 'Responsable', k: 'responsable' },
      { h: 'Fecha entrada', k: 'fecha_entrada', t: 'date' }, { h: 'Fecha venta', k: 'fecha_venta', t: 'date' },
    ],
  },
];

// Fecha como texto dd/mm/aaaa (UTC) para que Excel la muestre completa y no como 'jul-26'.
function fmtDate(v) {
  if (v == null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function scalar(c, row) {
  const v = row[c.k];
  if (v == null || v === '') return SIN_ASIGNAR.has(c.k) ? 'Sin asignar' : null;
  if (c.t === 'number') { const n = Number(v); return Number.isNaN(n) ? null : n; }
  if (c.t === 'date') return fmtDate(v);
  if (c.t === 'estado') return ESTADO[v] || String(v);
  if (c.t === 'pais') return nombreDelPais(String(v));
  return String(v);
}

// Columnas donde un valor vacío significa "sin asignar" (responsable/vendedora).
const SIN_ASIGNAR = new Set(['responsable', 'vendedora']);

function csvCell(c, row) {
  const v = row[c.k];
  if (v == null || v === '') return SIN_ASIGNAR.has(c.k) ? 'Sin asignar' : '';
  if (c.t === 'estado') return ESTADO[v] || String(v);
  if (c.t === 'pais') return nombreDelPais(String(v));
  if (c.t === 'date') return fmtDate(v) || '';
  return String(v);
}

// Texto para mostrar en la vista previa (tabla en pantalla).
function cellText(c, row) {
  const v = row[c.k];
  if (v == null || v === '') return SIN_ASIGNAR.has(c.k) ? 'Sin asignar' : '—';
  if (c.t === 'estado') return ESTADO[v] || String(v);
  if (c.t === 'pais') return nombreDelPais(String(v));
  if (c.t === 'date') return fmtDate(v) || '—';
  if (c.t === 'number') { const n = Number(v); return Number.isNaN(n) ? String(v) : n.toLocaleString('es-ES'); }
  return String(v);
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsDownloadSection({ projectId, projectName, from: desdeArriba, to: hastaArriba }) {
  // El rango lo manda la cabecera de la pagina: aqui no se elige aparte.
  const from = desdeArriba || '';
  const to = hastaArriba || '';
  const [busy, setBusy] = useState(null);
  // País de entrada (#221): las descargas, solo de un país. Solo sale si algún
  // campus del ámbito tiene tabla de países.
  const { projects } = useProjectContext();
  const [paisEntrada, setPaisEntrada] = useState('');
  const opcionesPais = opcionesDePais(
    projectId && projectId > 0 ? (projects || []).filter((x) => x.id === projectId) : projects,
  );
  const [preview, setPreview] = useState(null); // { report, rows, base }
  const [bajandoTodo, setBajandoTodo] = useState(false);

  // Todo junto, una hoja por bloque. Es lo que se pide cuando alguien quiere
  // mirar los numeros fuera del CRM sin ir juntando ficheros sueltos.
  async function bajarTodo() {
    setBajandoTodo(true);
    try {
      const { descargarReportePrincipal } = await import('@/shared/lib/reportePrincipal');
      const r = await descargarReportePrincipal({ projectId, projectName, from, to });
      if (!r.nombre) { toast({ title: 'Sin datos en ese período' }); return; }
      toast({ title: 'Reporte principal descargado', description: `${r.hojas} hojas · ${r.nombre}` });
    } catch (err) {
      toast({ title: 'No se pudo generar el reporte', description: err?.message, variant: 'destructive' });
    } finally { setBajandoTodo(false); }
  }
  const ready = Boolean(from && to);

  // Trae las filas del reporte del backend (compartido por descarga y vista previa).
  async function fetchRows(report) {
    const dFrom = from && to && from > to ? to : from;
    const dTo = from && to && from > to ? from : to;
    const p = new URLSearchParams();
    if (projectId) p.set('projectId', String(projectId));
    if (dFrom) p.set('from', dFrom);
    if (dTo) p.set('to', dTo);
    if (paisEntrada) p.set('paisEntrada', paisEntrada);
    const res = await client.get(`/informes/${report.key}?${p.toString()}`);
    const rows = res.data || [];
    const sufijo = dFrom || dTo ? `${dFrom || 'inicio'}_${dTo || 'hoy'}` : 'todo';
    const dePais = paisEntrada ? `-${paisEntrada.toLowerCase()}` : '';
    return { rows, base: `${report.key}-${projectName || 'crm'}${dePais}-${sufijo}` };
  }

  async function openPreview(report) {
    setBusy(`${report.key}:preview`);
    try {
      const { rows, base } = await fetchRows(report);
      if (!rows.length) { toast({ title: 'Sin datos en ese período', description: report.label }); return; }
      setPreview({ report, rows, base });
    } catch (err) {
      toast({ title: 'No se pudo cargar la vista previa', description: err?.message, variant: 'destructive' });
    } finally { setBusy(null); }
  }

  // Descarga. Si ya hay filas (desde la vista previa) las reutiliza; si no, las trae.
  async function run(report, format, preloaded) {
    setBusy(`${report.key}:${format}`);
    try {
      const { rows, base } = preloaded || await fetchRows(report);
      if (!rows.length) { toast({ title: 'Sin datos en ese período', description: report.label }); return; }
      if (format === 'xlsx') {
        const writeXlsxFile = (await import('write-excel-file/browser')).default;
        const columns = report.cols.map((c) => ({
          width: c.t === 'date' ? 13 : c.t === 'number' ? 12 : Math.min(42, Math.max(12, c.h.length + 2)),
          header: { value: c.h, type: String, fontWeight: 'bold' },
          cell: (row) => {
            const s = scalar(c, row);
            if (s == null) return null;
            return { value: s, type: c.t === 'number' ? Number : String };
          },
        }));
        await writeXlsxFile(rows, { columns, sheet: 'Datos', dateFormat: 'yyyy-mm-dd' }).toFile(`${base}.xlsx`);
      } else {
        const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
        const head = report.cols.map((c) => esc(c.h)).join(',');
        const body = rows.map((r) => report.cols.map((c) => esc(csvCell(c, r))).join(',')).join('\n');
        downloadBlob(new Blob(['﻿' + head + '\n' + body], { type: 'text/csv;charset=utf-8;' }), `${base}.csv`);
      }
      toast({ title: 'Descarga lista', description: `${report.label}: ${rows.length} fila${rows.length === 1 ? '' : 's'}.` });
    } catch (err) {
      toast({ title: 'No se pudo generar el reporte', description: err?.message, variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="border-b border-border bg-card px-4 py-4 lg:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base font-semibold text-foreground">Reportes descargables</h2>
          <p className="text-xs text-muted-foreground">
            Usan el mismo rango de fechas que has elegido arriba. Descarga en Excel o CSV.
          </p>
        </div>
        {(opcionesPais.length > 0 || paisEntrada) && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            País de entrada
            <select
              value={paisEntrada}
              onChange={(e) => setPaisEntrada(e.target.value)}
              className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border text-foreground"
              aria-label="País de entrada de las descargas"
            >
              <option value="">Todos</option>
              {opcionesPais.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={bajarTodo}
          disabled={bajandoTodo}
          className="inline-flex items-center gap-2 bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium"
          title="Un solo Excel con resumen, evolución, asesoras, países, formaciones y el detalle de ventas"
        >
          <DownloadSimple size={16} weight="bold" />
          {bajandoTodo ? 'Generando…' : 'Descargar reporte principal'}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {REPORTS.map((r) => {
          const Icon = r.icon;
          return (
            <div key={r.key} className="flex flex-col rounded-lg border border-border bg-background/40 p-3">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon size={16} weight="regular" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">{r.label}</h3>
                  <p className="text-[12px] leading-snug text-muted-foreground">{r.desc}</p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button type="button" disabled={busy !== null || !ready} onClick={() => openPreview(r)}
                  className="inline-flex items-center gap-1.5 border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-60 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
                  <Eye size={13} weight="bold" /> {busy === `${r.key}:preview` ? 'Cargando…' : 'Vista previa'}
                </button>
                <button type="button" disabled={busy !== null || !ready} onClick={() => run(r, 'xlsx')}
                  className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
                  <FileXls size={13} weight="bold" /> {busy === `${r.key}:xlsx` ? 'Generando…' : 'Excel'}
                </button>
                <button type="button" disabled={busy !== null || !ready} onClick={() => run(r, 'csv')}
                  className="inline-flex items-center gap-1.5 border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-60 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
                  <FileCsv size={13} weight="bold" /> {busy === `${r.key}:csv` ? 'Generando…' : 'CSV'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Vista previa del reporte (primeras filas) con descarga desde el modal. */}
      {preview && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4" onClick={() => setPreview(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-xl border border-border w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 h-12 border-b border-border">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">{preview.report.label}</h3>
                <p className="text-[12px] text-muted-foreground">{preview.rows.length} fila{preview.rows.length === 1 ? '' : 's'} · mostrando las primeras {Math.min(50, preview.rows.length)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => run(preview.report, 'xlsx', preview)} disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
                  <FileXls size={13} weight="bold" /> Excel
                </button>
                <button onClick={() => run(preview.report, 'csv', preview)} disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 border border-border bg-card hover:bg-muted justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
                  <FileCsv size={13} weight="bold" /> CSV
                </button>
                <button onClick={() => setPreview(null)} className="p-1 rounded hover:bg-muted text-muted-foreground"><X size={16} weight="bold" /></button>
              </div>
            </div>
            <div className="overflow-auto">
              <table className="w-full border-collapse text-[13.5px]">
                <thead className="sticky top-0 bg-card">
                  <tr>{preview.report.cols.map((c) => <th key={c.k} className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">{c.h}</th>)}</tr>
                </thead>
                <tbody>
                  {preview.rows.slice(0, 50).map((row, i) => (
                    <tr key={i} className="transition-colors hover:bg-muted/40">
                      {preview.report.cols.map((c) => (
                        <td key={c.k} className={`h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 whitespace-nowrap ${c.t === 'number' ? 'text-right tabular-nums' : ''} ${SIN_ASIGNAR.has(c.k) && (row[c.k] == null || row[c.k] === '') ? 'text-warning italic' : ''}`}>
                          {cellText(c, row)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
