import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Compass, DownloadSimple, PaperPlaneTilt, Megaphone } from '@phosphor-icons/react';
import { RECORRIDOS_DE_PANTALLA, rutaConRecorrido } from '@/shared/components/layout/RecorridoDeLaDireccion';
import { RECORRIDOS_COBROS, tienePermiso, type RecorridoCobros } from '@/shared/lib/recorridosCobros';
import usePermission from '@/shared/hooks/usePermission';
// El recorrido guiado de la pantalla (#941, tanda J).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/** La pantalla del recorrido (la suya, sin «:id»); si no tiene, la de la novedad. */
const recorridoDe = (id: string) => (RECORRIDOS_COBROS as Record<string, RecorridoCobros | undefined>)[id];
// Si la novedad ya apunta a esa pantalla, manda su ruta: lleva la pestaña (`?vista=envio`).
const pantallaDelRecorrido = (id: string, ruta: string) =>
  (recorridoDe(id)?.rutas.includes(ruta.split('?')[0]) && ruta) || recorridoDe(id)?.rutas.find((r) => !r.includes(':')) || RECORRIDOS_DE_PANTALLA[id] || ruta;
import PageHeader from '@/shared/components/ui/PageHeader';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { rolesDe } from '@/shared/lib/roles';
import { toast } from '@/shared/hooks/useToast';
import {
  traerNovedades, traerEnvios, bajarPdf, enviarNovedades,
  type Novedades, type Envio,
} from '../api/novedades.api';
import { PARA_OPCIONES } from '../para';
import EnviarNota from '../components/EnviarNota';
import NoHaCargado from '@/modules/consultas/components/NoHaCargado';

/**
 * Novedades: todo lo que trae cada versión (Diego, 28/09: «que tenga su
 * apartado para leer todo, con atajos»).
 *
 * El contenido viene del servidor (`modules/novedades/versiones.js`), el mismo
 * del correo, la campana y el PDF: no hay dos versiones de la verdad.
 *
 * Los ATAJOS: el índice de la izquierda salta a cada apartado —y las teclas 1…9
 * también—, y cada novedad trae un botón «Ir a…» a su pantalla, solo si a quien
 * lee le toca (una gestora no ve «Ir a Registro»: se lo contamos, pero no le
 * ofrecemos una puerta cerrada).
 *
 * Quien dirige el CRM (superadmin/soporte) puede además mandárselo a sí mismo
 * de prueba y al equipo, en el momento o a una hora (`EnviarNota`). Una vez por versión.
 */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return a ? `${d} de ${MESES[m - 1]} de ${a}` : iso;
};
const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function NovedadesPage() {
  const { user } = useAuth() as { user: { role?: string; email?: string } | null };
  const roles = rolesDe(user as never);
  const { can } = usePermission();
  /** «Ver recorrido» solo a quien puede verlo (el permiso del recorrido). */
  // Los de pantalla (el tablero) los filtra su pantalla: si la novedad te toca, sale.
  const puedeVerRecorrido = (id: string) => { const r = recorridoDe(id); return r ? tienePermiso(r.permiso, can) : id in RECORRIDOS_DE_PANTALLA; };
  const dirige = roles.some((r) => r === 'superadmin' || r === 'soporte');
  const [datos, setDatos] = useState<Novedades | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [correo, setCorreo] = useState('');
  const [yendo, setYendo] = useState<null | 'pdf' | 'prueba'>(null);
  // «Para…»: el PDF y la prueba, como los recibiría ese rol. Solo quien dirige o administra elige.
  const [para, setPara] = useState('');
  const eligePara = roles.some((r) => ['superadmin', 'soporte', 'admin'].includes(r));

  // Si falla la carga se dice: antes se quedaba en «Cargando…» para siempre.
  const [fallo, setFallo] = useState<string | null>(null);
  const cargar = useCallback(() => {
    setFallo(null);
    traerNovedades()
      .then((d) => {
        if (!d) throw new Error('El servidor no ha respondido.');
        setDatos(d); setVersion(d.actual ?? null);
      })
      .catch((e: Error) => setFallo(e?.message || 'El servidor no ha respondido.'));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { setCorreo(user?.email || ''); }, [user?.email]);
  useEffect(() => {
    if (!version || !roles.some((r) => ['superadmin', 'soporte', 'admin'].includes(r))) return;
    traerEnvios(version).then(setEnvios).catch(() => setEnvios([]));
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  // Una versión sin `grupos` o sin `arreglos` (la 2.2.0 no trae arreglos) se lee
  // como vacía: antes `v.arreglos.length` tumbaba la pantalla entera («Algo se ha roto»).
  const v = useMemo(() => {
    const x = datos?.versiones.find((y) => y.version === version);
    return x ? { ...x, grupos: x.grupos ?? [], arreglos: x.arreglos ?? [] } : null;
  }, [datos, version]);
  const total = v ? v.grupos.reduce((s, g) => s + g.items.length, 0) : 0;
  const alEquipo = envios.find((e) => e.alcance === 'equipo');

  // Atajos de teclado: 1…9 salta a cada apartado; 0, a los arreglos.
  useEffect(() => {
    if (!v) return undefined;
    const alPulsar = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t?.tagName)) return;
      const n = Number(e.key);
      if (!Number.isInteger(n)) return;
      const id = n === 0 ? 'arreglos' : `grupo-${n}`;
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [v]);

  // Lo que es de la gestora también le toca a la líder de equipo (CRM-ISEIE#761): es una gestora con equipo.
  const leToca = (itemRoles: string[]) => !itemRoles?.length || itemRoles.some((r) => roles.includes(r as never)
    || (r === 'gestor' && roles.includes('lider_equipo' as never)));

  async function pdf() {
    if (!v || !datos) return;
    setYendo('pdf');
    try { await bajarPdf(v.version, datos.crm.nombre, para); } catch (e) {
      toast({ title: 'No se ha podido bajar el PDF', description: (e as Error).message, variant: 'destructive' });
    } finally { setYendo(null); }
  }

  async function mandarPrueba() {
    if (!v) return;
    setYendo('prueba');
    try {
      const r = await enviarNovedades(v.version, { alcance: 'prueba', correo: correo.trim() || null, para: para || null });
      toast({
        title: `Prueba: correo ${r?.correo || '¿?'}`,
        description: `A ${r?.a}, como la recibe: ${r?.para || 'tu rol'}. También tienes el aviso en la campana.`,
      });
      setEnvios(await traerEnvios(v.version));
    } catch (e) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha mandado', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setYendo(null); }
  }

  if (!datos || !v) {
    return (
      <Pantalla>
        <PageHeader title="Novedades" />
        {fallo
          ? <NoHaCargado titulo="No se han podido cargar las novedades" motivo={fallo} onReintentar={cargar} />
          : <p className="px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">Cargando…</p>}
      </Pantalla>
    );
  }

  // Rediseño #1441: de borde a borde, sin tarjetas. La entrada como franja, el índice
  // en una columna con su línea y cada novedad en una fila.
  return (
    <Pantalla>
      <PageHeader
        title="Novedades"
        subtitle={`${datos.crm.nombre} · ${v.titulo} · ${fechaLarga(v.fecha)}`}
        actions={(
          <>
            <VerRecorrido id="novedades" />
            <Button variant="outline" onClick={pdf} disabled={yendo === 'pdf'}>
              <DownloadSimple size={14} weight="bold" aria-hidden="true" /> {yendo === 'pdf' ? 'Preparando…' : 'PDF'}
            </Button>
          </>
        )}
      />

      {(datos.versiones.length > 1 || eligePara) && (
        <FilaFiltros etiqueta="Versión y destinatario" recorrido="novedades-version">
          {datos.versiones.length > 1 && (
            <select value={v.version} onChange={(e) => setVersion(e.target.value)} aria-label="Versión"
              className="h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/40">
              {datos.versiones.map((x) => <option key={x.version} value={x.version}>Versión {x.version}</option>)}
            </select>
          )}
          {eligePara && (
            <select value={para} onChange={(e) => setPara(e.target.value)} aria-label="Para quién es el PDF y la prueba"
              data-testid="novedades-para" className="h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/40">
              {PARA_OPCIONES.map((o) => <option key={o.valor} value={o.valor}>{o.valor ? `Para: ${o.texto}` : 'Para: mi rol'}</option>)}
            </select>
          )}
        </FilaFiltros>
      )}

      <section data-recorrido="novedades-resumen" className="border-b border-border bg-card px-4 py-4 lg:px-6">
        <div className="flex items-start gap-3">
          <Megaphone size={20} className="mt-0.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="text-sm leading-relaxed">{v.intro}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {total} novedades en {v.grupos.length} apartados{v.arreglos.length > 0 ? ` y ${v.arreglos.length} arreglos` : ''}. Pulsa 1–{Math.min(v.grupos.length, 9)} para saltar a cada apartado{v.arreglos.length > 0 ? ' y 0 para los arreglos' : ''}.
            </p>
          </div>
        </div>

        {dirige && (
          <div data-recorrido="novedades-envio" className="mt-3 flex flex-col gap-3 border-t border-border/60 pt-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="text-xs font-medium text-muted-foreground">Mandármelo a mí (prueba)</span>
                <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} aria-label="Correo para la prueba"
                  className={cn(inputClass, 'h-9 mt-1 w-72 max-w-full')} />
              </label>
              <Button variant="outline" onClick={mandarPrueba} disabled={!!yendo || !correo.trim()}>
                <PaperPlaneTilt size={14} aria-hidden="true" /> {yendo === 'prueba' ? 'Mandando…' : 'Mandar prueba'}
              </Button>
            </div>
            <div>
              {alEquipo ? (
                <p className="text-sm text-muted-foreground">
                  Mandada al equipo el {cuando(alEquipo.created_at)}: {alEquipo.personas} personas, {alEquipo.correos} correos.
                </p>
              ) : (
                <EnviarNota version={v.version} alMandar={() => { void traerEnvios(v.version).then(setEnvios); }} />
              )}
              <p className="mt-1 text-xs text-muted-foreground">Cada persona recibe solo lo de su rol, con las capturas. Una vez por versión.</p>
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 border-b border-border lg:grid-cols-[230px_1fr]">
        {/* Índice: los atajos a cada apartado. */}
        <nav aria-label="Apartados" data-recorrido="novedades-indice" className="border-b border-border bg-card lg:sticky lg:top-14 lg:self-start lg:border-b-0 lg:border-r">
          <ol className="flex gap-1 overflow-x-auto px-4 py-2 lg:flex-col lg:px-3 lg:py-3">
            {v.grupos.map((g, i) => (
              <li key={g.titulo}>
                <a href={`#grupo-${i + 1}`}
                  className="flex items-center gap-2 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-sm hover:bg-muted lg:whitespace-normal">
                  <kbd className="rounded-[5px] border border-border px-1.5 text-[11px] text-muted-foreground">{i + 1}</kbd>
                  <span className="flex-1">{g.titulo}</span>
                  <span className="text-xs text-tenue tabular-nums">{g.items.length}</span>
                </a>
              </li>
            ))}
            {/* Una versión sin arreglos (la 2.2.0) no enseña el apartado vacío. */}
            {v.arreglos.length > 0 && (<li>
              <a href="#arreglos" className="flex items-center gap-2 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-sm hover:bg-muted">
                <kbd className="rounded-[5px] border border-border px-1.5 text-[11px] text-muted-foreground">0</kbd>
                <span className="flex-1">Arreglos</span>
                <span className="text-xs text-tenue tabular-nums">{v.arreglos.length}</span>
              </a>
            </li>)}
          </ol>
        </nav>

        <div className="min-w-0 bg-card">
          {v.grupos.map((g, i) => (
            <section key={g.titulo} id={`grupo-${i + 1}`} className="scroll-mt-16 border-b border-border last:border-b-0">
              <h2 className="px-4 pb-1.5 pt-4 text-sm font-semibold lg:px-6"><span className="mr-2 text-tenue">{i + 1}.</span>{g.titulo}</h2>
              <div data-recorrido="novedades-lista">
                {g.items.map((it) => (
                  <article key={it.titulo} className="flex flex-col border-b border-border/60 px-4 py-3 last:border-b-0 lg:px-6">
                    <h3 className="text-sm font-medium">{it.titulo}</h3>
                    <p className={`mt-1 text-sm leading-relaxed text-muted-foreground${it.pasos?.length ? '' : ' flex-1'}`}>{it.texto}</p>
                    {!!it.pasos?.length && (
                      <div className="mt-2 flex-1 text-sm">
                        <h4 className="font-medium">Cómo se hace</h4>
                        <ol className="mt-1 list-decimal space-y-1 pl-5 leading-relaxed text-muted-foreground">
                          {it.pasos.map((p) => <li key={p}>{p}</li>)}
                        </ol>
                      </div>
                    )}
                    {it.ruta && leToca(it.roles) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button asChild variant="outline" size="sm">
                          <Link to={it.ruta}>
                            {it.boton || 'Ir'} <ArrowRight size={12} weight="bold" aria-hidden="true" />
                          </Link>
                        </Button>
                        {it.recorrido && puedeVerRecorrido(it.recorrido) && (
                          <Button asChild size="sm">
                            <Link to={rutaConRecorrido(pantallaDelRecorrido(it.recorrido, it.ruta), it.recorrido)}>
                              <Compass size={12} weight="bold" aria-hidden="true" /> Ver recorrido
                            </Link>
                          </Button>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ))}

          {v.arreglos.length > 0 && (<section id="arreglos" className="scroll-mt-16">
            <h2 className="flex items-center gap-2 px-4 pb-1.5 pt-4 text-sm font-semibold lg:px-6">Arreglos</h2>
            <ul className="space-y-1.5 px-4 pb-4 lg:px-6">
              {v.arreglos.map((a) => (
                <li key={a} className="flex gap-2 text-sm leading-relaxed">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                  {a}
                </li>
              ))}
            </ul>
          </section>)}
        </div>
      </div>
    </Pantalla>
  );
}
