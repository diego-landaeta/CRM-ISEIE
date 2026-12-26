import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, WarningCircle, GearSix, MagnifyingGlass } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';
import Chip from '@/shared/components/ui/Chip';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { apostillasApi, type Apostilla, type AjusteApostillas } from '../api/apostillas.api';
import { ESTADOS, PASOS, textoDelEstado, queToca, estaAtascada, diasTexto, eur, type EstadoApostilla } from '../lib/apostillas';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import BarraDePasos from '../components/BarraDePasos';
import ApostillaDialog from '../components/ApostillaDialog';
import CifrasApostillas from '../components/CifrasApostillas';
import { buttonVariants } from '@/shared/components/ui/button';

/*
  Clientes › Apostillas de La Haya (CRM#1130 / CRM-ISEIE#786).

  Diego, 25/11/2026: la ven todos los que entran al CRM (no tutores,
  colaboradores ni redactoras), es un producto propio que se mide (cuántas,
  cuánto dinero, por campus, mes y estado) y «que se vea simple»: cada
  apostilla con su barra de pasos y, si lleva los días del aviso en el mismo
  paso, en amarillo (y el aviso en la campana de su gestora).

  Dos pestañas: «Todas» y «Sin asociar» (cobros de un link de Stripe que no se
  sabe de quién son). La ficha se abre también con ?id= (el enlace de la
  campana). Qué puede cambiar cada uno lo dice el servidor en cada fila.
*/

type Pestana = 'todas' | 'sin_asociar';
const LIMITE = 50;

export default function ApostillasPage() {
  const { can } = usePermission();
  const { activeProject, activeIssuerId, projects } = useProjectContext() as {
    activeProject: { id: number | null } | null; activeIssuerId: number | null;
    projects: Array<{ id: number; nombre: string; type?: string }>;
  };
  const ambito = useMemo(() => ambitoComoObjeto({ activeIssuerId, activeProject }) as Record<string, number>,
    [activeIssuerId, activeProject]);
  const [params, setParams] = useSearchParams();
  const abierta = Number(params.get('id')) || null;

  const [pestana, setPestana] = useState<Pestana>('todas');
  const [estado, setEstado] = useState<EstadoApostilla | ''>('');
  const [q, setQ] = useState('');
  const [mias, setMias] = useState(false);
  const [atascadas, setAtascadas] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [filas, setFilas] = useState<Apostilla[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [nueva, setNueva] = useState<{ projectId: string; leadId: string; formacion: string } | null>(null);
  const [ajustes, setAjustes] = useState<AjusteApostillas[] | null>(null);

  const puedeGestionar = can('apostillas.edit');
  const puedeAsociar = can('apostillas.asociar');
  const puedeConfigurar = can('apostillas.config');
  const clave = JSON.stringify(ambito);

  const cargar = useCallback(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    apostillasApi.listar({
      estado, q: q.trim() || undefined, mias, atascadas, sinAsociar: pestana === 'sin_asociar', page: pagina, limit: LIMITE,
    }, ambito)
      .then((r) => { if (!vivo) return; setFilas(r?.data || []); setTotal(r?.pagination?.total || 0); })
      .catch((e: { data?: { error?: string }; message?: string }) => { if (vivo) setError(e?.data?.error || e?.message || 'No se pudieron cargar'); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, q, mias, atascadas, pestana, pagina, clave]);

  useEffect(() => cargar(), [cargar, recarga]);
  useEffect(() => { setPagina(1); }, [estado, q, mias, atascadas, pestana, clave]);

  function abrir(id: number | null) {
    const p = new URLSearchParams(params);
    if (id) p.set('id', String(id)); else p.delete('id');
    setParams(p, { replace: true });
  }

  async function crear() {
    if (!nueva) return;
    const projectId = Number(nueva.projectId || (activeProject?.id && activeProject.id > 0 ? activeProject.id : 0));
    if (!projectId) { toast({ title: 'Elige el campus', variant: 'destructive' }); return; }
    try {
      const r = await apostillasApi.crear({
        projectId, leadId: nueva.leadId ? Number(nueva.leadId) : null, formacion: nueva.formacion.trim() || null,
      });
      setNueva(null);
      setRecarga((n) => n + 1);
      if (r?.data?.id) abrir(r.data.id);
      toast({ title: 'Apostilla creada' });
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo crear', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  async function verAjustes() {
    if (ajustes) { setAjustes(null); return; }
    try { setAjustes((await apostillasApi.ajustes())?.data || []); } catch { setAjustes([]); }
  }

  async function guardarDias(projectId: number, dias: number) {
    try {
      await apostillasApi.guardarAjustes(projectId, dias);
      setAjustes((xs) => (xs || []).map((x) => (x.project_id === projectId ? { ...x, dias_aviso: dias } : x)));
      toast({ title: `El aviso salta a los ${dias} días` });
      setRecarga((n) => n + 1);
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo guardar', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  const campusElegibles = (projects || []).filter((p) => p.id > 0 && p.type !== 'ia');
  const paginas = Math.max(1, Math.ceil(total / LIMITE));
  // La clase del campo vive en un solo sitio (#106): aquí solo se ajusta el alto y el ancho.
  const campo = cn(inputClass, 'h-8 px-2 w-auto');

  return (
    // Rediseño #1441: de borde a borde, sin tarjetas. Ajustes y alta como bloques con
    // su línea, filtros en una barra con Chip y la lista con Tabla.
    <Pantalla>
      <PageHeader
        title="Apostillas de La Haya"
        subtitle="Cada apostilla vendida, en qué paso va y quién la lleva. Al alumno no se le escribe nada: los avisos son para el equipo."
        actions={(
          <>
            <VerRecorrido id="apostillas" listo={!cargando} />
            {puedeConfigurar && (
              <Button variant="outline" onClick={verAjustes} data-recorrido="apostillas-aviso">
                <GearSix size={16} aria-hidden="true" /> <span className="max-sm:sr-only">Aviso de atascadas</span>
              </Button>
            )}
            {puedeAsociar && (
              <Button data-recorrido="apostillas-nueva" onClick={() => setNueva(nueva ? null : { projectId: '', leadId: '', formacion: '' })}>
                <Plus size={14} weight="bold" aria-hidden="true" /> Nueva<span className="max-sm:sr-only"> apostilla</span>
              </Button>
            )}
          </>
        )}
      />

      {ajustes && (
        <section className="space-y-2 border-b border-border bg-card px-4 py-3 text-sm lg:px-6" aria-label="Aviso de atascadas">
          <p className="text-xs text-muted-foreground">
            Si una apostilla lleva estos días en el mismo paso (sin contar Entregada ni Cancelada), le llega un aviso en la campana a su gestora
            (o a los admins si no tiene), y otro cada tantos días mientras siga igual.
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {ajustes.map((x) => (
              <li key={x.project_id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{x.campus}</span>
                <select className={campo} value={x.dias_aviso} aria-label={`Días del aviso en ${x.campus}`}
                  onChange={(e) => guardarDias(x.project_id, Number(e.target.value))}>
                  {[3, 5, 7, 10, 14, 21, 30].concat([x.dias_aviso]).filter((v, i, a) => a.indexOf(v) === i).sort((m, n) => m - n)
                    .map((d) => <option key={d} value={d}>{d} días</option>)}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}

      {nueva && (
        <section className="space-y-2 border-b border-border bg-card px-4 py-3 text-sm lg:px-6" aria-label="Nueva apostilla">
          <p className="text-xs text-muted-foreground">
            Para una apostilla cuyo cobro no está en el CRM. Las que se venden en la venta («Adicionales») se crean solas.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="text-xs"><span className="text-muted-foreground">Campus</span>
              <select className={cn(campo, 'mt-1 block w-full')} value={nueva.projectId} onChange={(e) => setNueva({ ...nueva, projectId: e.target.value })}>
                <option value="">{activeProject?.id && activeProject.id > 0 ? 'El campus de arriba' : 'Elige…'}</option>
                {campusElegibles.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select></label>
            <label className="text-xs"><span className="text-muted-foreground">N.º de ficha del cliente (opcional)</span>
              <input className={cn(campo, 'mt-1 block w-full')} inputMode="numeric" value={nueva.leadId} onChange={(e) => setNueva({ ...nueva, leadId: e.target.value })} /></label>
            <label className="text-xs"><span className="text-muted-foreground">Título que se apostilla</span>
              <input className={cn(campo, 'mt-1 block w-full')} maxLength={500} value={nueva.formacion} onChange={(e) => setNueva({ ...nueva, formacion: e.target.value })} /></label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNueva(null)}>Cancelar</Button>
            <Button onClick={crear}>Crear</Button>
          </div>
        </section>
      )}

      {/* CÓMO FUNCIONA (CRM#1298): de dónde sale cada apostilla y qué toca en cada paso. */}
      <details className="border-b border-border bg-card px-4 py-3 text-sm lg:px-6" data-recorrido="apostillas-como">
        <summary className="cursor-pointer text-sm font-semibold">Cómo funciona</summary>
        <div className="mt-2 space-y-2 text-sm">
          <p className="text-muted-foreground">
            La apostilla se vende en la venta: en «Adicionales» se marca «Apostilla de La Haya» con su precio, o se añade luego
            desde la ficha de la venta. Cuenta en la venta (total, cobrado y comisión) y sale como línea aparte en la factura.
            Al guardar, aparece aquí sola. Después se avanza paso a paso desde su ficha:
          </p>
          <ol className="space-y-1">
            {PASOS.map((p, i) => (
              <li key={p.clave} className="flex gap-2">
                <span className="tabular-nums font-semibold w-4 shrink-0">{i + 1}.</span>
                <span><span className="font-semibold">{p.texto}.</span> <span className="text-muted-foreground">{p.toca}</span></span>
              </li>
            ))}
          </ol>
        </div>
      </details>

      <div data-recorrido="apostillas-cifras" className="border-b border-border bg-card px-4 py-3 empty:hidden lg:px-6">
        <CifrasApostillas ambito={ambito} recarga={recarga} />
      </div>

      <div className="fila-desliza flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6" data-recorrido="apostillas-filtros">
        <div role="tablist" aria-label="Qué apostillas" className="flex items-center gap-1.5">
          {([['todas', 'Todas'], ['sin_asociar', 'Sin asociar']] as const).map(([k, t]) => (
            <Chip key={k} role="tab" aria-selected={pestana === k} activo={pestana === k} onClick={() => setPestana(k)}>
              {t}
            </Chip>
          ))}
        </div>
        <select className={campo} value={estado} aria-label="Paso" onChange={(e) => setEstado(e.target.value as EstadoApostilla | '')}>
          <option value="">Todos los pasos</option>
          {ESTADOS.map((e) => <option key={e.clave} value={e.clave}>{e.texto}</option>)}
        </select>
        <label className="relative min-w-0 flex-[1_1_10rem] sm:max-w-xs">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input className={cn(campo, 'w-full pl-8')} placeholder="Cliente, correo o título" aria-label="Buscar"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        {puedeGestionar && (
          <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <input type="checkbox" checked={mias} onChange={(e) => setMias(e.target.checked)} /> Solo las que gestiono
          </label>
        )}
        <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" checked={atascadas} onChange={(e) => setAtascadas(e.target.checked)} /> Solo atascadas
        </label>
      </div>

      {error && <p className="border-b border-border bg-destructive-soft px-4 py-2 text-sm text-destructive-soft-foreground lg:px-6">{error}</p>}
      <div className="border-b border-border bg-card" data-recorrido="apostillas-lista">
        <Tabla>
          <thead>
            <tr>
              <Th>Cliente</Th>
              <Th>Campus</Th>
              <Th>Paso y qué toca ahora</Th>
              <Th>En el paso</Th>
              <Th numero>Importe</Th>
              <Th>Pagada</Th>
              <Th>La lleva</Th>
            </tr>
          </thead>
          <tbody>
            {!cargando && filas.length === 0 && (
              <tr><Td colSpan={7} className="py-6 text-center text-muted-foreground"><span className="block max-sm:sticky max-sm:left-4 max-sm:w-[calc(100vw-2rem)]">
                {pestana === 'sin_asociar' ? 'Ninguna sin asociar.' : 'Todavía no hay apostillas con estos filtros.'}
              </span></Td></tr>
            )}
            {filas.map((a) => {
              const atascada = estaAtascada(a);
              return (
                <Fila key={a.id} className="cursor-pointer align-top" onClick={() => abrir(a.id)}>
                  <Td className="whitespace-normal py-2">
                    <button type="button" className="text-left font-medium hover:underline" onClick={(e) => { e.stopPropagation(); abrir(a.id); }}>
                      {a.cliente || <span className="text-muted-foreground">Sin asociar{a.cobro_email ? ` · ${a.cobro_email}` : ''}</span>}
                    </button>
                    {a.formacion && <span className="block max-w-[16rem] truncate text-xs text-tenue">{a.formacion}</span>}
                  </Td>
                  <Td className="py-2 text-sm">{a.campus}</Td>
                  <Td className="whitespace-normal py-2">
                    <span className="mb-1 block text-sm">{textoDelEstado(a.estado)}</span>
                    <BarraDePasos estado={a.estado} diasEnEstado={a.dias_en_estado} atascada={atascada} compacta />
                    <span className="mt-1 block max-w-[18rem] text-xs text-tenue">{queToca(a.estado)}</span>
                  </Td>
                  <Td className={cn('py-2 text-sm', atascada && 'text-warning-soft-foreground font-semibold')}>
                    {atascada && <WarningCircle size={12} weight="bold" className="inline mr-1 text-warning" aria-hidden="true" />}
                    {diasTexto(a.dias_en_estado)}
                  </Td>
                  <Td numero className="py-2 text-sm">{eur(a.importe)}</Td>
                  <Td className="py-2 text-sm">{a.pagada ? 'Sí' : `${eur(a.cobrado)} cobrado`}</Td>
                  <Td className="py-2 text-sm">{a.responsable || a.gestora || '—'}</Td>
                </Fila>
              );
            })}
          </tbody>
        </Tabla>
      </div>
      {paginas > 1 && (
        <div className="flex items-center justify-end gap-2 px-4 py-3 text-sm lg:px-6">
          <Button variant="ghost" disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}>Anterior</Button>
          <span className="tabular-nums text-muted-foreground">{pagina} de {paginas} · {total} apostillas</span>
          <Button variant="ghost" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)}>Siguiente</Button>
        </div>
      )}

      {abierta && <ApostillaDialog id={abierta} onCerrar={() => abrir(null)} onCambio={() => setRecarga((n) => n + 1)} />}
    </Pantalla>
  );
}
