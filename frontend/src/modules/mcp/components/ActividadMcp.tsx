import { useCallback, useEffect, useState } from 'react';
import { ClockCounterClockwise, CaretLeft, CaretRight, ArrowClockwise } from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
import { mcpApi, type McpActividad, type McpFiltrosActividad } from '../api/mcp.api';
import { nombreDelCliente } from '../lib/cliente';

/**
 * Conexión → MCP → Actividad (#195): quién consultó qué con Claude, cuándo, con
 * qué herramienta y con qué resultado. Sale de `mcp_auditoria`.
 *
 * Solo super admin y admin; un admin ve lo de las personas de sus empresas (lo
 * filtra el servidor, no esta pantalla).
 */

const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-ES', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
});


/** {"texto":"ana","proyecto_id":2} → «texto: ana · proyecto_id: 2». */
function queConsulto(p: Record<string, unknown> | null): string {
  if (!p || !Object.keys(p).length) return '—';
  return Object.entries(p).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ');
}

const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

export default function ActividadMcp() {
  const [filtros, setFiltros] = useState<McpFiltrosActividad>({ pagina: 1 });
  const [datos, setDatos] = useState<McpActividad | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await mcpApi.actividad(filtros);
      setDatos(r.data as McpActividad);
    } catch (e) {
      toast({ title: 'No se pudo cargar la actividad', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [filtros]);

  useEffect(() => { cargar(); }, [cargar]);

  // Cambiar un filtro vuelve a la página 1.
  const poner = (k: keyof McpFiltrosActividad, v: string) => setFiltros((f) => ({ ...f, [k]: v || undefined, pagina: 1 }));
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / datos.limite)) : 1;

  return (
    // Rediseño CRM#1441: un bloque de borde a borde; los filtros en su barra y la tabla al borde.
    <div id="actividad" className="border-b border-border bg-card">
      <div className="flex items-start gap-2 px-4 pb-1.5 pt-4 lg:px-6">
        <ClockCounterClockwise size={16} weight="bold" className="mt-0.5 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Actividad</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Cada consulta que se ha hecho al CRM desde Claude: quién, qué, cuándo, desde dónde y con qué resultado.</p>
        </div>
        <button onClick={cargar} aria-label="Recargar" className="inline-flex h-8 w-8 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground">
          <ArrowClockwise size={14} weight="bold" />
        </button>
      </div>
      <div className="border-b border-border/60 px-4 py-2.5 lg:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <select className={campo} value={filtros.persona || ''} onChange={(e) => poner('persona', e.target.value)} aria-label="Persona">
            <option value="">Todas las personas</option>
            {datos?.opciones.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          <select className={campo} value={filtros.conexion || ''} onChange={(e) => poner('conexion', e.target.value)} aria-label="Conexión">
            <option value="">Todas las conexiones</option>
            <option value="personal">URLs personales</option>
            {datos?.opciones.conexiones.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <select className={campo} value={filtros.herramienta || ''} onChange={(e) => poner('herramienta', e.target.value)} aria-label="Herramienta">
            <option value="">Todas las consultas</option>
            {datos?.opciones.herramientas.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
          <select className={campo} value={filtros.resultado || ''} onChange={(e) => poner('resultado', e.target.value)} aria-label="Resultado">
            <option value="">Cualquier resultado</option>
            <option value="ok">Correctas</option>
            <option value="error">Rechazadas o con error</option>
          </select>
          <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">Desde
            <input type="date" className={campo} value={filtros.desde || ''} onChange={(e) => poner('desde', e.target.value)} />
          </label>
          <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">Hasta
            <input type="date" className={campo} value={filtros.hasta || ''} onChange={(e) => poner('hasta', e.target.value)} />
          </label>
        </div>
      </div>

      {!datos?.filas.length ? (
        <EmptyState icon={ClockCounterClockwise} title={cargando ? 'Cargando…' : 'Sin actividad'}
          description={cargando ? '' : 'No hay consultas con estos filtros.'} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Cuándo</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Quién</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Conexión</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Consulta</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Qué pidió</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Resultado</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Desde</th>
              </tr>
            </thead>
            <tbody>
              {datos.filas.map((f) => (
                <tr key={f.id} className="align-top transition-colors hover:bg-muted/40">
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 whitespace-nowrap text-muted-foreground">{fechaHora(f.created_at)}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">{f.persona || <span className="text-muted-foreground">usuario borrado</span>}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">
                    {f.conexion ? `Conexión: ${f.conexion}` : f.url_nombre ? `${f.url_nombre} (${f.prefijo}…)` : '—'}
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6"><code className="text-[12px]">{f.herramienta}</code></td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-[12.5px] text-muted-foreground max-w-[280px] break-words">{queConsulto(f.parametros)}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-[12.5px]">
                    {f.ok
                      ? <span className="font-medium text-success">Correcta</span>
                      : <span className="text-destructive" title={f.error || ''}>{(f.error || 'Error').slice(0, 70)}</span>}
                    {f.duracion_ms != null && <span className="block text-muted-foreground">{f.duracion_ms} ms</span>}
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-[12.5px] text-muted-foreground whitespace-nowrap">
                    {nombreDelCliente(f.cliente)}{f.ip && <span className="block">{f.ip}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {datos && datos.total > 0 && (
        <div className="flex items-center justify-between px-4 py-2.5 text-[12.5px] text-muted-foreground lg:px-6">
          <span>{datos.total} consultas</span>
          <div className="flex items-center gap-2">
            <button disabled={datos.pagina <= 1} onClick={() => setFiltros((f) => ({ ...f, pagina: (f.pagina || 1) - 1 }))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] border border-border bg-card hover:bg-muted disabled:opacity-40" aria-label="Página anterior">
              <CaretLeft size={12} weight="bold" /></button>
            <span>Página {datos.pagina} de {paginas}</span>
            <button disabled={datos.pagina >= paginas} onClick={() => setFiltros((f) => ({ ...f, pagina: (f.pagina || 1) + 1 }))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] border border-border bg-card hover:bg-muted disabled:opacity-40" aria-label="Página siguiente">
              <CaretRight size={12} weight="bold" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
