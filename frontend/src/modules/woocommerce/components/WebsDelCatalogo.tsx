// Las OTRAS webs del catálogo del campus, cada una con su país (migración 355).
//
// ISEIE: iseie.com es la web principal (la de arriba, en español). ie.iseie.com
// (Irlanda, inglés) y fr.iseie.com (Francia, francés) se dan de alta aquí con su
// país y se importan por la Store API pública de WooCommerce: sin claves. Sus
// programas entran en el Catálogo con la etiqueta del país, y el prospecto que
// llega por esas webs se cruza primero con el catálogo de su país
// (`backend/src/modules/leads/programa.js`).

import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash, ArrowsClockwise, FloppyDisk, Warning } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { nombreDelPais } from '@/shared/lib/paises';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { buttonVariants } from '@/shared/components/ui/button';

export interface WebCatalogo {
  id: number;
  store_url: string;
  host: string;
  pais: string | null;
  nombre: string | null;
  active: boolean;
  ultimo_estado: 'importando' | 'ok' | 'error' | null;
  ultimo_error: string | null;
  ultima_importacion_at: string | null;
  total_leidos: number;
  total_creados: number;
  total_actualizados: number;
  total_retirados: number;
  productos: number;
  pais_por_subdominio: string | null;
}

interface Respuesta { success?: boolean; data?: { web_principal: string | null; webs: WebCatalogo[] } }

const CODIGO = /^[A-Z]{2}$/;

function fecha(iso: string | null) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }); } catch { return iso; }
}

/** Aviso si la tabla «País por subdominio» del campus no da a esta web su país. */
export function avisoPaisDeEntrada(w: Pick<WebCatalogo, 'pais' | 'pais_por_subdominio' | 'host'>): string | null {
  if (!w.pais) return null;
  if (w.pais_por_subdominio === w.pais) return null;
  const prefijo = w.host.split('.').length >= 3 ? w.host.split('.')[0] : null;
  if (!prefijo) {
    return `Esta web no tiene subdominio: sus prospectos no saldrán con «País de entrada: ${nombreDelPais(w.pais)}», aunque el programa se cruzará igual con su catálogo.`;
  }
  return `En Configuración › Países por subdominio falta «${prefijo} → ${w.pais}»: sin eso el prospecto no sale con «País de entrada: ${nombreDelPais(w.pais)}». El programa se cruza igual con el catálogo de esta web.`;
}

export default function WebsDelCatalogo({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const puedeEditar = can('woocommerce.edit');
  const puedeImportar = can('woocommerce.sync');
  const [webs, setWebs] = useState<WebCatalogo[]>([]);
  const [principal, setPrincipal] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [nueva, setNueva] = useState({ store_url: '', pais: '', nombre: '' });
  const [guardando, setGuardando] = useState(false);
  const [paises, setPaises] = useState<Record<number, string>>({});

  const cargar = useCallback(async () => {
    try {
      const r = await client.get('/woocommerce/webs-catalogo', { params: { projectId } }) as Respuesta;
      if (r?.success && r.data) {
        setWebs(r.data.webs || []);
        setPrincipal(r.data.web_principal || null);
      }
    } catch {
      // Sin la migración 355 en esta base, la sección se queda vacía.
    } finally {
      setCargando(false);
    }
  }, [projectId]);

  useEffect(() => { setCargando(true); cargar(); }, [cargar]);

  // Mientras alguna se importa, se pregunta cada 4 s.
  const importando = webs.some((w) => w.ultimo_estado === 'importando');
  useEffect(() => {
    if (!importando) return undefined;
    const t = setInterval(cargar, 4000);
    return () => clearInterval(t);
  }, [importando, cargar]);

  const paisNueva = nueva.pais.trim().toUpperCase();
  const paisValido = !paisNueva || CODIGO.test(paisNueva);

  async function anadir() {
    if (!nueva.store_url.trim() || !paisValido) return;
    setGuardando(true);
    try {
      await client.post(`/woocommerce/webs-catalogo?projectId=${projectId}`, {
        store_url: nueva.store_url.trim(), pais: paisNueva || null, nombre: nueva.nombre.trim() || null,
      });
      toast({ title: 'Web añadida', description: 'Ahora pulsa «Importar ahora» para traer su catálogo.' });
      setNueva({ store_url: '', pais: '', nombre: '' });
      await cargar();
    } catch (err: any) {
      toast({ title: 'No se pudo añadir', description: err?.message || 'Error', variant: 'destructive' });
    } finally {
      setGuardando(false);
    }
  }

  async function importar(w: WebCatalogo) {
    try {
      await client.post(`/woocommerce/webs-catalogo/${w.id}/importar?projectId=${projectId}`, {});
      toast({ title: 'Importando…', description: `${w.host}: puede tardar un par de minutos.` });
      await cargar();
    } catch (err: any) {
      toast({ title: 'No se pudo importar', description: err?.message || 'Error', variant: 'destructive' });
    }
  }

  async function guardarPais(w: WebCatalogo) {
    const p = (paises[w.id] ?? w.pais ?? '').trim().toUpperCase();
    if (p && !CODIGO.test(p)) {
      toast({ title: 'País no válido', description: 'Código de dos letras: IE, FR…', variant: 'destructive' });
      return;
    }
    try {
      await client.patch(`/woocommerce/webs-catalogo/${w.id}?projectId=${projectId}`, { pais: p || null });
      toast({ title: 'País guardado', description: p ? `${w.host} → ${nombreDelPais(p)}` : `${w.host} → sin país` });
      setPaises((prev) => { const n = { ...prev }; delete n[w.id]; return n; });
      await cargar();
    } catch (err: any) {
      toast({ title: 'No se pudo guardar', description: err?.message || 'Error', variant: 'destructive' });
    }
  }

  async function quitar(w: WebCatalogo) {
    if (!confirm(`¿Quitar ${w.host}? ${Number(w.productos) === 1 ? 'Su programa pasa a inactivo (no se borra)' : `Sus ${w.productos} programas pasan a inactivos (no se borran)`}.`)) return;
    try {
      await client.delete(`/woocommerce/webs-catalogo/${w.id}?projectId=${projectId}`);
      toast({ title: 'Web quitada', description: w.host });
      await cargar();
    } catch (err: any) {
      toast({ title: 'No se pudo quitar', description: err?.message || 'Error', variant: 'destructive' });
    }
  }

  return (
    <section className="w-full space-y-4 border-b border-border bg-card px-4 py-5 lg:px-6" aria-label="Otras webs del catálogo">
      <div className="flex items-start gap-2">
        <div>
          <h3 className="text-sm font-semibold">Otras webs del catálogo (por país)</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            La web de arriba{principal ? <> (<code>{principal}</code>)</> : null} es la principal, sin país.
            Aquí van las webs del mismo campus en otros países o idiomas, para que el CRM reconozca el programa
            de sus prospectos.
          </p>
        </div>
      </div>

      <details className="text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer hover:text-foreground">Cómo añadir una web</summary>
        <ol className="ml-5 mt-2 list-decimal space-y-1">
        <li>Escribe la dirección de la web (por ejemplo <code>https://ie.iseie.com</code>) y su país en dos letras (<code>IE</code>). Tiene que ser WordPress + WooCommerce; no hace falta ninguna clave: se lee su catálogo público.</li>
        <li>Pulsa <strong>Añadir web</strong> y después <strong>Importar ahora</strong>. Sus programas entran en el Catálogo con la etiqueta del país (por ejemplo «IE»).</li>
        <li>Para que el prospecto salga con «País de entrada», en <strong>Configuración › Países por subdominio</strong> añade el prefijo (<code>ie → IE</code>). Si falta, aquí se avisa.</li>
        <li>Desde Make, manda la <code>landing_url</code> de la ficha del programa: el CRM casa primero por esa dirección y, si no, por el nombre del programa en su idioma.</li>
        <li>Vuelve a pulsar <strong>Importar ahora</strong> cuando la web tenga programas nuevos.</li>
        </ol>
      </details>

      {cargando ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : webs.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ninguna web más todavía.</p>
      ) : (
        <ul className="divide-y divide-border">
          {webs.map((w) => {
            const aviso = avisoPaisDeEntrada(w);
            const paisEditado = paises[w.id];
            return (
              <li key={w.id} className="space-y-2 py-3" data-testid={`web-catalogo-${w.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <a href={w.store_url} target="_blank" rel="noreferrer" className="font-semibold text-sm hover:underline">{w.host}</a>
                  {w.nombre && <span className="text-xs text-muted-foreground">· {w.nombre}</span>}
                  {w.pais
                    ? <span className="px-1.5 py-0.5 rounded bg-info-soft text-info-soft-foreground text-[11px] font-semibold">{w.pais} · {nombreDelPais(w.pais)}</span>
                    : <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[11px] font-semibold">Sin país</span>}
                  <span className="text-xs text-muted-foreground">{w.productos} {Number(w.productos) === 1 ? 'programa' : 'programas'}</span>
                  <span className="flex-1" />
                  {puedeImportar && (
                    <button
                      type="button"
                      onClick={() => importar(w)}
                      disabled={w.ultimo_estado === 'importando'}
                      className={buttonVariants({ variant: 'outline' })}
                    >
                      <ArrowsClockwise size={13} className={w.ultimo_estado === 'importando' ? 'animate-spin' : ''} />
                      {w.ultimo_estado === 'importando' ? 'Importando…' : 'Importar ahora'}
                    </button>
                  )}
                  {puedeEditar && (
                    <button
                      type="button"
                      onClick={() => quitar(w)}
                      aria-label={`Quitar ${w.host}`}
                      className="inline-flex items-center h-8 px-2 rounded-md border border-border text-xs text-destructive hover:bg-destructive-soft"
                    >
                      <Trash size={13} />
                    </button>
                  )}
                </div>

                <div className="text-xs text-muted-foreground">
                  {w.ultimo_estado === 'ok' && (
                    <>Última importación: {fecha(w.ultima_importacion_at)} · {w.total_leidos} leídos · {w.total_creados} nuevos · {w.total_actualizados} actualizados{w.total_retirados ? ` · ${w.total_retirados} retirados` : ''}</>
                  )}
                  {w.ultimo_estado === 'error' && <span className="text-destructive">Error en la última importación ({fecha(w.ultima_importacion_at)})</span>}
                  {w.ultimo_estado === 'importando' && <>Importando…</>}
                  {!w.ultimo_estado && <>Sin importar todavía.</>}
                  {w.ultimo_error && <span className="block text-destructive break-words">{w.ultimo_error}</span>}
                </div>

                {aviso && (
                  <p className="text-xs flex items-start gap-1 text-warning-soft-foreground">
                    <Warning size={13} className="flex-shrink-0 mt-px" /> {aviso}
                  </p>
                )}

                {puedeEditar && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-muted-foreground" htmlFor={`pais-web-${w.id}`}>País</label>
                    <input
                      id={`pais-web-${w.id}`}
                      value={paisEditado ?? w.pais ?? ''}
                      onChange={(e) => setPaises((prev) => ({ ...prev, [w.id]: e.target.value.toUpperCase().slice(0, 2) }))}
                      placeholder="—"
                      className={cn(inputClass, 'w-16 uppercase')}
                    />
                    {paisEditado !== undefined && paisEditado !== (w.pais ?? '') && (
                      <button type="button" onClick={() => guardarPais(w)} className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-border text-xs font-semibold">
                        <FloppyDisk size={13} /> Guardar país
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {puedeEditar && (
        <div className="pt-3 border-t border-border space-y-2">
          <h4 className="text-xs font-medium text-muted-foreground">Añadir una web</h4>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Dirección de la web"
              value={nueva.store_url}
              onChange={(e) => setNueva({ ...nueva, store_url: e.target.value })}
              placeholder="https://ie.iseie.com"
              className={cn(inputClass, 'w-auto flex-1 min-w-[220px]')}
            />
            <input
              aria-label="País (dos letras)"
              value={nueva.pais}
              onChange={(e) => setNueva({ ...nueva, pais: e.target.value.toUpperCase().slice(0, 2) })}
              placeholder="IE"
              className={cn(inputClass, 'w-20 uppercase', !paisValido && 'border-destructive/50')}
            />
            <input
              aria-label="Nombre (opcional)"
              value={nueva.nombre}
              onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })}
              placeholder="ISEIE Irlanda (opcional)"
              className={cn(inputClass, 'w-56')}
            />
            <button
              type="button"
              onClick={anadir}
              disabled={guardando || !nueva.store_url.trim() || !paisValido}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50"
            >
              <Plus size={14} weight="bold" /> Añadir web
            </button>
          </div>
          {!paisValido && <p className="text-xs text-destructive">País: código de dos letras (IE, FR…), o vacío para «sin país».</p>}
          {paisNueva && paisValido && <p className="text-xs text-muted-foreground">{nombreDelPais(paisNueva)}</p>}
        </div>
      )}
    </section>
  );
}
