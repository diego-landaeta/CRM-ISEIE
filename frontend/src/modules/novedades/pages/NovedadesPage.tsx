import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Compass, DownloadSimple, PaperPlaneTilt, Sparkle, Users, Wrench } from '@phosphor-icons/react';
import { RECORRIDOS_DE_PANTALLA, rutaConRecorrido } from '@/shared/components/layout/RecorridoDeLaDireccion';
import { RECORRIDOS_COBROS, tienePermiso, type RecorridoCobros } from '@/shared/lib/recorridosCobros';
import usePermission from '@/shared/hooks/usePermission';

/** La pantalla del recorrido (la suya, sin «:id»); si no tiene, la de la novedad. */
const recorridoDe = (id: string) => (RECORRIDOS_COBROS as Record<string, RecorridoCobros | undefined>)[id];
const pantallaDelRecorrido = (id: string, ruta: string) =>
  recorridoDe(id)?.rutas.find((r) => !r.includes(':')) || RECORRIDOS_DE_PANTALLA[id] || ruta;
import PageHeader from '@/shared/components/ui/PageHeader';
import { useAuth } from '@/contexts/AuthContext';
import { rolesDe } from '@/shared/lib/roles';
import { toast } from '@/shared/hooks/useToast';
import {
  traerNovedades, traerEnvios, bajarPdf, enviarNovedades,
  traerGestoras, previsualizarGestoras as previsualizarGestorasApi, enviarGestoras as enviarGestorasApi,
  type Novedades, type Envio, type Candidata, type VistaGestora,
} from '../api/novedades.api';
import { PARA_OPCIONES } from '../para';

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
 * de prueba o al equipo; en producción, el envío al equipo sale solo al
 * arrancar la versión nueva, una vez.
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
  const [yendo, setYendo] = useState<null | 'pdf' | 'prueba' | 'equipo'>(null);
  // «Enviar a las gestoras» (CRM-ISEIE#1007): lista con casillas, vista previa por marca y envío.
  const [gestorasAbierto, setGestorasAbierto] = useState(false);
  const [candidatas, setCandidatas] = useState<Candidata[]>([]);
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [vistas, setVistas] = useState<VistaGestora[] | null>(null);
  const [yendoGestoras, setYendoGestoras] = useState<null | 'cargar' | 'preview' | 'enviar'>(null);
  // «Para…»: el PDF y la prueba, como los recibiría ese rol. Solo quien dirige o administra elige.
  const [para, setPara] = useState('');
  const eligePara = roles.some((r) => ['superadmin', 'soporte', 'admin'].includes(r));

  useEffect(() => {
    traerNovedades().then((d) => { setDatos(d); setVersion(d?.actual ?? null); });
  }, []);
  useEffect(() => { setCorreo(user?.email || ''); }, [user?.email]);
  useEffect(() => {
    if (!version || !roles.some((r) => ['superadmin', 'soporte', 'admin'].includes(r))) return;
    traerEnvios(version).then(setEnvios);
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

  async function mandar(alcance: 'prueba' | 'equipo') {
    if (!v) return;
    if (alcance === 'equipo' && !window.confirm(`Se manda la versión ${v.version} a TODO el equipo: aviso en la campana y correo con el PDF. Solo se puede hacer una vez. ¿Seguro?`)) return;
    setYendo(alcance);
    try {
      const r = await enviarNovedades(v.version, { alcance, correo: alcance === 'prueba' ? correo.trim() || null : null, para: alcance === 'prueba' ? para || null : null });
      toast({
        title: alcance === 'prueba' ? `Prueba: correo ${r?.correo || '¿?'}` : `Mandado a ${r?.personas} personas`,
        description: alcance === 'prueba' ? `A ${r?.a}, como la recibe: ${r?.para || 'tu rol'}. También tienes el aviso en la campana.` : `${r?.correos} correos enviados, cada uno con lo de su rol.`,
      });
      setEnvios(await traerEnvios(v.version));
    } catch (e) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha mandado', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setYendo(null); }
  }

  async function abrirGestoras() {
    if (gestorasAbierto) { setGestorasAbierto(false); return; }
    if (!v) return;
    setYendoGestoras('cargar');
    try {
      const lista = await traerGestoras(v.version);
      setCandidatas(lista);
      setElegidas(new Set(lista.filter((c) => !c.yaEnviado).map((c) => c.id)));
      setVistas(null);
      setGestorasAbierto(true);
    } catch (e) {
      toast({ title: 'No se pudo cargar la lista', description: (e as Error).message, variant: 'destructive' });
    } finally { setYendoGestoras(null); }
  }

  function alternar(id: number) {
    setElegidas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setVistas(null);
  }

  async function verVistaPrevia() {
    if (!v || !elegidas.size) return;
    setYendoGestoras('preview');
    try { setVistas(await previsualizarGestorasApi(v.version, [...elegidas])); } catch (e) {
      toast({ title: 'No se pudo armar la vista previa', description: (e as Error).message, variant: 'destructive' });
    } finally { setYendoGestoras(null); }
  }

  async function mandarGestoras() {
    if (!v || !elegidas.size) return;
    if (!window.confirm(`Se manda la versión ${v.version} a ${elegidas.size} persona${elegidas.size === 1 ? '' : 's'}. ¿Seguro?`)) return;
    setYendoGestoras('enviar');
    try {
      const r = await enviarGestorasApi(v.version, [...elegidas]);
      toast({
        title: `Mandado a ${r?.personas ?? 0} personas`,
        description: `${r?.correos ?? 0} correos enviados, cada una con la marca de su campus.`,
      });
      const lista = await traerGestoras(v.version);
      setCandidatas(lista);
      setElegidas(new Set(lista.filter((c) => !c.yaEnviado).map((c) => c.id)));
      setVistas(null);
    } catch (e) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se ha mandado', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setYendoGestoras(null); }
  }

  if (!datos || !v) {
    return (
      <div className="space-y-5">
        <PageHeader title="Novedades" />
        <p className="text-sm text-muted-foreground">Cargando…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Novedades"
        subtitle={`${datos.crm.nombre} · ${v.titulo} · ${fechaLarga(v.fecha)}`}
        actions={(
          <div className="flex items-center gap-2">
            {datos.versiones.length > 1 && (
              <select value={v.version} onChange={(e) => setVersion(e.target.value)} aria-label="Versión"
                className="h-9 rounded-md border border-border bg-card px-2 text-sm">
                {datos.versiones.map((x) => <option key={x.version} value={x.version}>Versión {x.version}</option>)}
              </select>
            )}
            {eligePara && (
              <select value={para} onChange={(e) => setPara(e.target.value)} aria-label="Para quién es el PDF y la prueba"
                data-testid="novedades-para" className="h-9 rounded-md border border-border bg-card px-2 text-sm">
                {PARA_OPCIONES.map((o) => <option key={o.valor} value={o.valor}>{o.valor ? `Para: ${o.texto}` : 'Para: mi rol'}</option>)}
              </select>
            )}
            <button type="button" onClick={pdf} disabled={yendo === 'pdf'}
              className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50">
              <DownloadSimple size={15} weight="bold" /> {yendo === 'pdf' ? 'Preparando…' : 'PDF'}
            </button>
          </div>
        )}
      />

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Sparkle size={20} weight="fill" /></span>
          <div>
            <p className="text-base leading-relaxed">{v.intro}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {total} novedades en {v.grupos.length} apartados{v.arreglos.length > 0 ? ` y ${v.arreglos.length} arreglos` : ''}. Pulsa 1–{Math.min(v.grupos.length, 9)} para saltar a cada apartado{v.arreglos.length > 0 ? ' y 0 para los arreglos' : ''}.
            </p>
          </div>
        </div>

        {dirige && (<>
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="text-xs font-semibold text-muted-foreground">Mandármelo a mí (prueba)</span>
                <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} aria-label="Correo para la prueba"
                  className="mt-1 h-9 w-72 max-w-full rounded-md border border-border bg-background px-3 text-sm" />
              </label>
              <button type="button" onClick={() => mandar('prueba')} disabled={!!yendo || !correo.trim()}
                className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50">
                <PaperPlaneTilt size={15} /> {yendo === 'prueba' ? 'Mandando…' : 'Mandar prueba'}
              </button>
            </div>
            <div className="text-right">
              {alEquipo ? (
                <p className="text-sm text-muted-foreground">
                  Mandada al equipo el {cuando(alEquipo.created_at)}: {alEquipo.personas} personas, {alEquipo.correos} correos.
                </p>
              ) : (
                <button type="button" onClick={() => mandar('equipo')} disabled={!!yendo}
                  className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                  <PaperPlaneTilt size={15} weight="bold" /> {yendo === 'equipo' ? 'Mandando…' : 'Enviar a todo el equipo'}
                </button>
              )}
              <p className="mt-1 text-xs text-muted-foreground">Cada persona recibe solo lo de su rol, con las capturas. Una vez por versión.</p>
            </div>
          </div>

          <div className="mt-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold">Enviar a las gestoras</p>
                <p className="text-xs text-muted-foreground">Gestoras y líderes de equipo activas. Cada una la recibe con la marca de su campus.</p>
              </div>
              <button type="button" onClick={abrirGestoras} disabled={yendoGestoras === 'cargar'}
                className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50">
                <Users size={15} /> {gestorasAbierto ? 'Ocultar' : (yendoGestoras === 'cargar' ? 'Cargando…' : 'Elegir y mandar')}
              </button>
            </div>

            {gestorasAbierto && (
              <div className="mt-3 space-y-3 rounded-lg border border-border bg-muted/30 p-3">
                {candidatas.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No hay gestoras ni líderes activas.</p>
                ) : (
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {candidatas.map((c) => (
                      <li key={c.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={elegidas.has(c.id)} disabled={c.yaEnviado}
                          onChange={() => alternar(c.id)} aria-label={`Mandar a ${c.nombre}`} />
                        <span className={c.yaEnviado ? 'text-muted-foreground line-through' : ''}>{c.nombre}</span>
                        {c.yaEnviado && <span className="text-xs text-muted-foreground">(ya la tiene)</span>}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={verVistaPrevia} disabled={!elegidas.size || yendoGestoras === 'preview'}
                    className="flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50">
                    {yendoGestoras === 'preview' ? 'Preparando…' : 'Ver cómo les llega'}
                  </button>
                  <button type="button" onClick={mandarGestoras} disabled={!elegidas.size || yendoGestoras === 'enviar'}
                    className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
                    <PaperPlaneTilt size={15} weight="bold" /> {yendoGestoras === 'enviar' ? 'Mandando…' : `Mandar a ${elegidas.size}`}
                  </button>
                </div>

                {vistas && (
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {vistas.map((vi) => (
                      <div key={vi.nombre} className="overflow-hidden rounded-lg border border-border">
                        <p className="border-b border-border bg-card px-3 py-1.5 text-xs font-semibold">
                          {vi.nombre} · {vi.personas} persona{vi.personas === 1 ? '' : 's'}
                        </p>
                        <iframe title={`Vista previa ${vi.nombre}`} srcDoc={vi.html} className="h-80 w-full bg-white" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>)}
      </section>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[230px_1fr]">
        {/* Índice: los atajos a cada apartado. */}
        <nav aria-label="Apartados" className="lg:sticky lg:top-4 lg:self-start">
          <ol className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-2 lg:flex-col">
            {v.grupos.map((g, i) => (
              <li key={g.titulo}>
                <a href={`#grupo-${i + 1}`}
                  className="flex items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-2 text-sm hover:bg-muted lg:whitespace-normal">
                  <kbd className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">{i + 1}</kbd>
                  <span className="flex-1">{g.titulo}</span>
                  <span className="text-xs text-muted-foreground">{g.items.length}</span>
                </a>
              </li>
            ))}
            {/* Una versión sin arreglos (la 2.2.0) no enseña el apartado vacío. */}
            {v.arreglos.length > 0 && (<li>
              <a href="#arreglos" className="flex items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-2 text-sm hover:bg-muted">
                <kbd className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">0</kbd>
                <span className="flex-1">Arreglos</span>
                <span className="text-xs text-muted-foreground">{v.arreglos.length}</span>
              </a>
            </li>)}
          </ol>
        </nav>

        <div className="min-w-0 space-y-8">
          {v.grupos.map((g, i) => (
            <section key={g.titulo} id={`grupo-${i + 1}`} className="scroll-mt-4">
              <h2 className="mb-3 text-lg font-bold"><span className="mr-2 text-muted-foreground">{i + 1}.</span>{g.titulo}</h2>
              <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                {g.items.map((it) => (
                  <article key={it.titulo} className="flex flex-col rounded-xl border border-border bg-card p-4">
                    <h3 className="text-sm font-semibold">{it.titulo}</h3>
                    <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">{it.texto}</p>
                    {it.ruta && leToca(it.roles) && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Link to={it.ruta}
                          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5">
                          {it.boton || 'Ir'} <ArrowRight size={12} weight="bold" />
                        </Link>
                        {it.recorrido && puedeVerRecorrido(it.recorrido) && (
                          <Link to={rutaConRecorrido(pantallaDelRecorrido(it.recorrido, it.ruta), it.recorrido)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
                            <Compass size={12} weight="bold" /> Ver recorrido
                          </Link>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          ))}

          {v.arreglos.length > 0 && (<section id="arreglos" className="scroll-mt-4">
            <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Wrench size={18} /> Arreglos</h2>
            <ul className="space-y-2 rounded-xl border border-border bg-card p-4">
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
    </div>
  );
}
