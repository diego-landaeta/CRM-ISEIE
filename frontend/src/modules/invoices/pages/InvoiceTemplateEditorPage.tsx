import { useEffect, useRef, useState, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Buildings, Trash, TextAlignLeft, TextAlignCenter, TextAlignRight, TextB } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import Chip from '@/shared/components/ui/Chip';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/utils';
import { invoicesApi } from '../api/invoices.api';
import type { InvoiceTemplate, TemplateBlock, Issuer } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';

// A4 @96dpi
const A4_W = 794;
const A4_H = 1123;

const BLOCK_LABELS: Record<TemplateBlock['type'], string> = {
  logo: 'Logo', emisor: 'Datos emisor', cliente: 'Datos cliente', meta: 'Nº / Fecha',
  items: 'Tabla de ítems', totales: 'Totales / IVA', pie: 'Pie de pago', texto: 'Texto libre',
  coletilla: 'Coletilla legal',
};

const PALETTE: TemplateBlock['type'][] = ['logo', 'emisor', 'cliente', 'meta', 'items', 'totales', 'coletilla', 'pie', 'texto'];

const CONDICION_LABEL: Record<string, string> = {
  todos: 'Todos los clientes', espana: 'Clientes de España', extranjero: 'Clientes extranjeros',
};

const CAMPO = 'h-8 rounded-md border border-border bg-card px-2.5 text-[13px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/40';
const ICONO = 'grid h-8 w-8 flex-none place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ALINEAR = { left: 'Alinear a la izquierda', center: 'Centrar', right: 'Alinear a la derecha' };

const uid = () => `b${Math.random().toString(36).slice(2, 9)}`;

function seedLayout(): TemplateBlock[] {
  return [
    { id: uid(), type: 'logo', x: 40, y: 40, w: 180, h: 70 },
    { id: uid(), type: 'emisor', x: 470, y: 40, w: 284, h: 100, align: 'right', fontSize: 11 },
    { id: uid(), type: 'meta', x: 470, y: 155, w: 284, h: 55, align: 'right', fontSize: 12, bold: true },
    { id: uid(), type: 'cliente', x: 40, y: 160, w: 380, h: 110, fontSize: 11 },
    { id: uid(), type: 'items', x: 40, y: 300, w: 714, h: 320, fontSize: 11 },
    { id: uid(), type: 'totales', x: 470, y: 640, w: 284, h: 120, align: 'right', fontSize: 12 },
    { id: uid(), type: 'coletilla', x: 40, y: 640, w: 400, h: 60, fontSize: 9, color: '#666666' },
    { id: uid(), type: 'pie', x: 40, y: 800, w: 714, h: 140, fontSize: 10, color: '#666666' },
  ];
}

// Preset minimalista: menos bloques, más limpio.
function seedMinimal(): TemplateBlock[] {
  return [
    { id: uid(), type: 'emisor', x: 40, y: 40, w: 360, h: 90, fontSize: 11, bold: true },
    { id: uid(), type: 'meta', x: 470, y: 40, w: 284, h: 55, align: 'right', fontSize: 12, bold: true },
    { id: uid(), type: 'cliente', x: 40, y: 170, w: 380, h: 100, fontSize: 11 },
    { id: uid(), type: 'items', x: 40, y: 300, w: 714, h: 320, fontSize: 11 },
    { id: uid(), type: 'totales', x: 470, y: 640, w: 284, h: 110, align: 'right', fontSize: 12 },
  ];
}

// Preset para cliente extranjero: incluye un texto de leyenda (inversión del sujeto pasivo / exenta).
function seedExtranjero(): TemplateBlock[] {
  return [
    { id: uid(), type: 'logo', x: 40, y: 40, w: 180, h: 70 },
    { id: uid(), type: 'emisor', x: 470, y: 40, w: 284, h: 100, align: 'right', fontSize: 11 },
    { id: uid(), type: 'meta', x: 470, y: 155, w: 284, h: 55, align: 'right', fontSize: 12, bold: true },
    { id: uid(), type: 'cliente', x: 40, y: 160, w: 380, h: 110, fontSize: 11 },
    { id: uid(), type: 'items', x: 40, y: 300, w: 714, h: 300, fontSize: 11 },
    { id: uid(), type: 'totales', x: 470, y: 620, w: 284, h: 110, align: 'right', fontSize: 12 },
    { id: uid(), type: 'texto', x: 40, y: 620, w: 380, h: 80, fontSize: 9, color: '#666666', text: 'Operación no sujeta / exenta de IVA español. Inversión del sujeto pasivo (art. 84 LIVA) cuando proceda.' },
    { id: uid(), type: 'pie', x: 40, y: 800, w: 714, h: 140, fontSize: 10, color: '#666666' },
  ];
}

// Contenido de ejemplo que muestra qué datos rellenará cada bloque.
function BlockPreview({ b }: { b: TemplateBlock }) {
  const style: React.CSSProperties = {
    fontSize: (b.fontSize || 12), textAlign: b.align || 'left',
    fontWeight: b.bold ? 700 : 400, color: b.color || '#111', width: '100%', height: '100%',
    overflow: 'hidden', lineHeight: 1.35,
  };
  switch (b.type) {
    case 'logo': return <div style={style} className="flex items-center justify-center border border-dashed border-border rounded bg-muted text-muted-foreground">Logo</div>;
    case 'emisor': return <div style={style}><b>MI EMPRESA S.L.</b><br/>NIF: B12345678<br/>Calle Ejemplo 1, Madrid<br/>28001 · España</div>;
    case 'cliente': return <div style={style}><b>Cliente</b><br/>Nombre del cliente<br/>NIF: X0000000T<br/>Dirección fiscal</div>;
    case 'meta': return <div style={style}>FACTURA Nº 2026/0001<br/>Fecha: 30/06/2026</div>;
    case 'totales': return <div style={style}>Base imponible: 100,00 €<br/>IVA (21%): 21,00 €<br/><b>TOTAL: 121,00 €</b></div>;
    case 'pie': return <div style={style}>Forma de pago: transferencia<br/>IBAN ES00 0000 0000 0000<br/>Vencimiento: 30 días</div>;
    case 'texto': return <div style={style}>{b.text || 'Texto libre…'}</div>;
    case 'coletilla': return <div style={{ ...style, fontStyle: 'italic' }} className="border border-dashed border-warning/40 bg-warning-soft/50 rounded px-1">Operación exenta de IVA conforme al art. 20.Uno.9º… <span className="not-italic text-warning">(coletilla legal según el régimen)</span></div>;
    case 'items': return (
      <div style={style}>
        <table className="tabla-cifras w-full border-collapse" style={{ fontSize: b.fontSize || 11 }}>
          <thead><tr className="border-b border-border text-left">
            <th className="py-0.5">{b.cols?.desc || 'Descripción'}</th><th className="text-center">{b.cols?.cant || 'Cant.'}</th><th className="text-right">{b.cols?.precio || 'Precio'}</th><th className="text-right">{b.cols?.total || 'Total'}</th>
          </tr></thead>
          <tbody>
            <tr className="border-b border-border"><td>Curso ejemplo</td><td className="text-center">1</td><td className="text-right">100,00</td><td className="text-right">100,00</td></tr>
            <tr className="border-b border-border"><td>…</td><td className="text-center">—</td><td className="text-right">—</td><td className="text-right">—</td></tr>
          </tbody>
        </table>
      </div>
    );
    default: return <div style={style} />;
  }
}

export default function InvoiceTemplateEditorPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number; nombre?: string } };
  const pid = activeProject?.id;
  const invBase = useLocation().pathname.split('/facturas')[0];
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<InvoiceTemplate[]>([]);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [current, setCurrent] = useState<InvoiceTemplate | null>(null);
  const [layout, setLayout] = useState<TemplateBlock[]>([]);
  const [nombre, setNombre] = useState('Plantilla');
  const [issuerId, setIssuerId] = useState<number | null>(null);
  const [esDefault, setEsDefault] = useState(false);
  const [condicion, setCondicion] = useState<'todos' | 'espana' | 'extranjero'>('todos');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const initRef = useRef(false);
  const dragRef = useRef<{ id: string; mode: 'move' | 'resize'; startX: number; startY: number; ox: number; oy: number; ow: number; oh: number } | null>(null);

  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!pid) return;
    const [t, i] = await Promise.all([
      invoicesApi.listTemplates(pid),
      invoicesApi.listIssuers(pid).catch(() => ({ success: false, data: [] as Issuer[] })),
    ]);
    const tpls = t.success ? (t.data || []) : [];
    setTemplates(tpls);
    if (i.success) setIssuers(i.data || []);
    // Init una sola vez: abrir la default (o la primera), o empezar una nueva con diseño base.
    if (!initRef.current) {
      initRef.current = true;
      const def = tpls.find((x) => x.es_default) || tpls[0];
      if (def) editTemplate(def); else newTemplate();
    }
  }, [pid]);
  const cargar = useCallback(() => { setFallo(false); load().catch(() => setFallo(true)); }, [load]);
  useEffect(() => { cargar(); }, [cargar]);

  function newTemplate(preset: 'estandar' | 'extranjero' | 'minimal' = 'estandar') {
    setCurrent(null); setIssuerId(null); setEsDefault(false); setSelectedId(null);
    if (preset === 'minimal') { setNombre('Minimalista'); setCondicion('todos'); setLayout(seedMinimal()); }
    else if (preset === 'extranjero') { setNombre('Cliente extranjero'); setCondicion('extranjero'); setLayout(seedExtranjero()); }
    else { setNombre('Estándar España'); setCondicion('espana'); setLayout(seedLayout()); }
  }
  function editTemplate(t: InvoiceTemplate) {
    setCurrent(t); setNombre(t.nombre); setIssuerId(t.issuer_id); setEsDefault(t.es_default);
    setCondicion((t.condicion_pais as 'todos' | 'espana' | 'extranjero') || 'todos');
    setLayout(Array.isArray(t.layout) ? t.layout : []); setSelectedId(null);
  }

  const selected = layout.find((b) => b.id === selectedId) || null;
  const patch = (id: string, p: Partial<TemplateBlock>) => setLayout((l) => l.map((b) => b.id === id ? { ...b, ...p } : b));

  function addBlock(type: TemplateBlock['type']) {
    const b: TemplateBlock = { id: uid(), type, x: 60, y: 60, w: type === 'items' ? 700 : 240, h: type === 'items' ? 200 : 70, fontSize: 12, align: 'left' };
    setLayout((l) => [...l, b]); setSelectedId(b.id);
  }

  // Drag & resize con pointer events (coords en espacio A4).
  function onPointerDown(e: React.PointerEvent, id: string, mode: 'move' | 'resize') {
    e.stopPropagation();
    const b = layout.find((x) => x.id === id); if (!b) return;
    setSelectedId(id);
    dragRef.current = { id, mode, startX: e.clientX, startY: e.clientY, ox: b.x, oy: b.y, ow: b.w, oh: b.h };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current; if (!d) return;
    const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
    if (d.mode === 'move') {
      patch(d.id, { x: Math.max(0, Math.min(A4_W - 20, d.ox + dx)), y: Math.max(0, Math.min(A4_H - 20, d.oy + dy)) });
    } else {
      patch(d.id, { w: Math.max(40, d.ow + dx), h: Math.max(24, d.oh + dy) });
    }
  }
  function onPointerUp() { dragRef.current = null; }

  async function save() {
    if (!pid) return;
    setSaving(true);
    try {
      const body = { projectId: pid, issuerId: issuerId || null, nombre, pageSize: 'A4', layout, esDefault, condicionPais: condicion === 'todos' ? null : condicion };
      const res = current
        ? await invoicesApi.updateTemplate(current.id, body)
        : await invoicesApi.createTemplate(body);
      if (res.success) {
        toast({ title: current ? 'Plantilla actualizada' : 'Plantilla creada' });
        if (res.data) setCurrent(res.data);
        await load();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: any) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function removeTemplate(id: number) {
    if (!confirm('¿Eliminar esta plantilla?')) return;
    await invoicesApi.deleteTemplate(id);
    if (current?.id === id) newTemplate();
    await load();
    toast({ title: 'Plantilla eliminada' });
  }

  if (!pid) {
    return (
      <Pantalla>
        <PageHeader title="Diseñador de facturas" />
        <EmptyState icon={Buildings} title="Selecciona un proyecto." />
      </Pantalla>
    );
  }

  return (
    <Pantalla className="pb-0 lg:pb-0">
      <PageHeader
        title="Diseñador de facturas"
        subtitle={`Editor visual (Canva) — ${activeProject?.nombre || ''}`}
        alVolver={() => navigate(`${invBase}/facturas/configuracion`)}
        actions={(
          <Button onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
        )}
      />

      {fallo && <NoSeHaPodidoLeer que="las plantillas" onReintentar={cargar} />}

      {/* La plantilla abierta: su nombre, a quién se aplica y si es la de siempre. */}
      <div className="fila-desliza flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre de la plantilla" aria-label="Nombre de la plantilla" className={cn(CAMPO, 'w-56 max-sm:w-full')} />
        <select value={condicion} onChange={(e) => setCondicion(e.target.value as 'todos')} title="¿A qué clientes se aplica esta plantilla?" aria-label="¿A qué clientes se aplica esta plantilla?" className={cn(CAMPO, 'max-sm:min-w-0 max-sm:flex-1')}>
          <option value="todos">Todos los clientes</option>
          <option value="espana">Clientes de España</option>
          <option value="extranjero">Clientes extranjeros</option>
        </select>
        <select value={issuerId ?? ''} onChange={(e) => setIssuerId(e.target.value ? Number(e.target.value) : null)} aria-label="Empresa" className={cn(CAMPO, 'max-w-[260px] max-sm:min-w-0 max-sm:flex-1')}>
          <option value="">Todas las empresas</option>
          {issuers.map((i) => <option key={i.id} value={i.id}>{i.razon_social}</option>)}
        </select>
        <label className="flex h-8 items-center gap-1.5 text-[13px]"><input type="checkbox" checked={esDefault} onChange={(e) => setEsDefault(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--primary))]" /> Por defecto</label>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-stretch">
        {/* Plantillas, bloques y lo del bloque elegido. En el móvil, debajo del lienzo. */}
        <div className="border-border max-lg:order-last max-lg:border-t lg:w-72 lg:shrink-0 lg:border-r">
          {selected && (
            <section aria-label={BLOCK_LABELS[selected.type]} className="space-y-3 border-b border-border px-4 py-3.5 lg:px-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13.5px] font-semibold">{BLOCK_LABELS[selected.type]}</h2>
                <Button variant="ghost" size="sm" className="-mr-2 text-destructive hover:text-destructive" onClick={() => { setLayout((l) => l.filter((b) => b.id !== selected.id)); setSelectedId(null); }}>Quitar</Button>
              </div>
              <label className="block text-[13px] text-muted-foreground">Tamaño de fuente
                <input type="number" min={6} max={48} value={selected.fontSize || 12} onChange={(e) => patch(selected.id, { fontSize: Number(e.target.value) })} className={cn(CAMPO, 'mt-1 w-full')} />
              </label>
              <div className="flex items-center gap-1">
                {(['left','center','right'] as const).map((a) => {
                  const Icon = a === 'left' ? TextAlignLeft : a === 'center' ? TextAlignCenter : TextAlignRight;
                  return (
                    <button key={a} type="button" onClick={() => patch(selected.id, { align: a })} aria-pressed={selected.align === a} aria-label={ALINEAR[a]} title={ALINEAR[a]}
                      className={cn(ICONO, selected.align === a && 'bg-muted text-foreground')}><Icon size={16} aria-hidden="true" /></button>
                  );
                })}
                <button type="button" onClick={() => patch(selected.id, { bold: !selected.bold })} aria-pressed={!!selected.bold} aria-label="Negrita" title="Negrita"
                  className={cn(ICONO, selected.bold && 'bg-muted text-foreground')}><TextB size={16} aria-hidden="true" /></button>
                <input type="color" value={selected.color || '#111111'} onChange={(e) => patch(selected.id, { color: e.target.value })} className="ml-1 h-8 w-8 rounded-md border border-border bg-card p-1" title="Color" aria-label="Color" />
              </div>
              {selected.type === 'texto' && (
                <textarea value={selected.text || ''} onChange={(e) => patch(selected.id, { text: e.target.value })} rows={3} placeholder="Texto…" aria-label="Texto del bloque" className="w-full rounded-md border border-border bg-card px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/40" />
              )}
              {selected.type === 'items' && (
                <div className="space-y-1.5">
                  <p className="text-[13px] text-muted-foreground">Encabezados de columna</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input value={selected.cols?.desc ?? ''} onChange={(e) => patch(selected.id, { cols: { ...selected.cols, desc: e.target.value } })} placeholder="Descripción" aria-label="Encabezado de la descripción" className={cn(CAMPO, 'min-w-0')} />
                    <input value={selected.cols?.cant ?? ''} onChange={(e) => patch(selected.id, { cols: { ...selected.cols, cant: e.target.value } })} placeholder="Cant." aria-label="Encabezado de la cantidad" className={cn(CAMPO, 'min-w-0')} />
                    <input value={selected.cols?.precio ?? ''} onChange={(e) => patch(selected.id, { cols: { ...selected.cols, precio: e.target.value } })} placeholder="Precio" aria-label="Encabezado del precio" className={cn(CAMPO, 'min-w-0')} />
                    <input value={selected.cols?.total ?? ''} onChange={(e) => patch(selected.id, { cols: { ...selected.cols, total: e.target.value } })} placeholder="Total" aria-label="Encabezado del total" className={cn(CAMPO, 'min-w-0')} />
                  </div>
                  <p className="text-xs text-muted-foreground">Vacío, se usa el nombre por defecto (por ejemplo, "Precio unitario").</p>
                </div>
              )}
            </section>
          )}

          <section aria-label="Añadir bloque" className="border-b border-border px-4 py-3.5 lg:px-6">
            <h2 className="mb-2 text-[13.5px] font-semibold">Añadir bloque</h2>
            <div className="flex flex-wrap gap-1.5">
              {PALETTE.map((tp) => (
                <Chip key={tp} onClick={() => addBlock(tp)}>{BLOCK_LABELS[tp]}</Chip>
              ))}
            </div>
          </section>

          <section aria-label="Plantillas" className="py-3.5">
            <h2 className="mb-1 px-4 text-[13.5px] font-semibold lg:px-6">Plantillas</h2>
            {templates.length === 0 && <p className="px-4 text-[13px] text-muted-foreground lg:px-6">Sin plantillas. Creá una nueva abajo.</p>}
            <div className="divide-y divide-border/60">
              {templates.map((t) => (
                <div key={t.id} className={cn('flex items-center gap-1 pl-4 pr-2 lg:pl-6', current?.id === t.id ? 'bg-muted/60' : 'hover:bg-muted/40')}>
                  <button type="button" aria-pressed={current?.id === t.id} className="min-w-0 flex-1 rounded py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => editTemplate(t)}>
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium">{t.nombre}</span>
                      {t.es_default && <Badge variant="secondary" className="flex-none">Por defecto</Badge>}
                    </span>
                    <span className="block truncate text-xs text-tenue">
                      {t.issuer_nombre || 'Todas las empresas'} · {CONDICION_LABEL[t.condicion_pais || 'todos']}
                    </span>
                  </button>
                  <button type="button" onClick={() => removeTemplate(t.id)} aria-label={`Eliminar la plantilla ${t.nombre}`} title="Eliminar" className={cn(ICONO, 'hover:text-destructive')}><Trash size={16} aria-hidden="true" /></button>
                </div>
              ))}
            </div>
            <p className="mb-1.5 mt-3 px-4 text-[13px] text-muted-foreground lg:px-6">Nueva desde…</p>
            <div className="flex flex-wrap gap-1.5 px-4 lg:px-6">
              <Button variant="outline" size="sm" onClick={() => newTemplate('estandar')}>Estándar (España)</Button>
              <Button variant="outline" size="sm" onClick={() => newTemplate('extranjero')}>Cliente extranjero</Button>
              <Button variant="outline" size="sm" onClick={() => newTemplate('minimal')}>Minimalista</Button>
            </div>
          </section>
        </div>

        {/* El lienzo: la hoja A4, a tamaño real. En el móvil se desliza dentro de su hueco. */}
        <div className="min-w-0 flex-1 bg-muted/40">
          <p className="border-b border-border/60 px-4 py-2 text-xs text-muted-foreground lg:px-6">Arrastra los bloques para moverlos y tira de la esquina inferior derecha para cambiar el tamaño. Los datos de ejemplo se cambian por los reales al emitir.</p>
          <div className="overflow-auto p-4 max-lg:max-h-[55dvh] lg:p-6">
            <div
              ref={canvasRef}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onClick={() => setSelectedId(null)}
              className="relative mx-auto border border-border bg-white"
              style={{ width: A4_W, height: A4_H }}
            >
              {layout.map((b) => (
                <div
                  key={b.id}
                  onPointerDown={(e) => onPointerDown(e, b.id, 'move')}
                  onClick={(e) => { e.stopPropagation(); setSelectedId(b.id); }}
                  className={`absolute cursor-move ${selectedId === b.id ? 'ring-2 ring-primary' : 'ring-1 ring-border hover:ring-muted-foreground/40'}`}
                  style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                >
                  <BlockPreview b={b} />
                  {selectedId === b.id && (
                    <div
                      onPointerDown={(e) => onPointerDown(e, b.id, 'resize')}
                      className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-primary rounded-sm cursor-se-resize"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Pantalla>
  );
}
