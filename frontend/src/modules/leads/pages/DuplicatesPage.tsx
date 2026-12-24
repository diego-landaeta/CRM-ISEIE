// #102 · Repaso de duplicados sobre lo que YA está guardado.
//
// No es la cola de revisión (#13): aquella solo recoge lo que entra por el
// webhook, y en el momento de entrar. Esta repasa toda la base del proyecto,
// que es donde están los que se escaparon — sobre todo los que se completaron
// a mano después de crearse.
//
// Dos fichas caen en el mismo grupo si comparten correo, teléfono o usuario de
// WhatsApp, y el grupo se encadena: si A comparte el correo con B y B el
// teléfono con C, las tres son la misma persona y se fusionan de una vez.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowsClockwise, GitMerge, Warning, MagnifyingGlass, CheckCircle,
  ArrowSquareOut, Phone, EnvelopeSimple, WhatsappLogo, Crown,
} from '@phosphor-icons/react';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda G).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { conMayuscula } from '@/shared/lib/fechas';
import { STATUS_LABELS } from '@/shared/components/ui/StatusBadge';

const RUTA_FICHA = '/leads';

interface LeadDup {
  id: number;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  whatsapp_usuario: string | null;
  status: string | null;
  created_at: string;
  lead_duplicado_de: number | null;
  responsable_nombre: string | null;
  producto_nombre: string | null;
  n_interacciones: string | number;
  n_conversiones: string | number;
}

interface Grupo {
  key: string;
  motivos: string[];
  total: number;
  ya_marcado: boolean;
  con_conversion: number;
  leads: LeadDup[];
}

const ETIQUETA_MOTIVO: Record<string, { texto: string; Icono: typeof Phone }> = {
  correo: { texto: 'Mismo correo', Icono: EnvelopeSimple },
  telefono: { texto: 'Mismo teléfono', Icono: Phone },
  whatsapp: { texto: 'Mismo usuario de WhatsApp', Icono: WhatsappLogo },
};

function fecha(d: string | null): string {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Por defecto se queda la que tiene ventas; si ninguna o varias las tienen, la
// más antigua. Nunca se propone cerrar una ficha con dinero detrás.
function porDefecto(g: Grupo): number {
  const conVenta = g.leads.filter((l) => Number(l.n_conversiones) > 0);
  const lista = conVenta.length ? conVenta : g.leads;
  return lista.reduce((a, b) => (new Date(a.created_at) <= new Date(b.created_at) ? a : b)).id;
}

export default function DuplicatesPage() {
  // Los duplicados se buscan dentro de UN campus. Con una empresa o «Todos»
  // arriba, se elige aquí cuál (#218, tanda 3).
  const campus = useCampusDeLaPantalla();
  const projectId = campus.id;

  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busca, setBusca] = useState('');
  const [soloSinMarcar, setSoloSinMarcar] = useState(false);
  const [sequeda, setSequeda] = useState<Record<string, number>>({});
  const [fuera, setFuera] = useState<Record<string, number[]>>({});
  const [comentario, setComentario] = useState<Record<string, string>>({});
  const [fusionando, setFusionando] = useState<string | null>(null);

  function load() {
    if (!projectId) return;
    setLoading(true);
    client.get<Grupo[]>('/leads/duplicados', { params: { projectId } })
      .then((r: any) => {
        const gs: Grupo[] = r?.data || [];
        setGrupos(gs);
        const elegidos: Record<string, number> = {};
        const excluidos: Record<string, number[]> = {};
        for (const g of gs) {
          elegidos[g.key] = porDefecto(g);
          excluidos[g.key] = [];
        }
        setSequeda(elegidos);
        setFuera(excluidos);
      })
      .catch(() => setGrupos([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibles = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return grupos.filter((g) => {
      if (soloSinMarcar && g.ya_marcado) return false;
      if (!q) return true;
      return g.leads.some((l) => [l.nombre, l.email, l.telefono, l.whatsapp_usuario, String(l.id)]
        .some((v) => (v || '').toString().toLowerCase().includes(q)));
    });
  }, [grupos, busca, soloSinMarcar]);

  function aFusionar(g: Grupo): number[] {
    const gana = sequeda[g.key];
    const excluidos = fuera[g.key] || [];
    return g.leads.map((l) => l.id).filter((id) => id !== gana && !excluidos.includes(id));
  }

  async function fusionar(g: Grupo) {
    const gana = sequeda[g.key];
    const cierran = aFusionar(g);
    const nota = (comentario[g.key] || '').trim();
    if (!cierran.length) {
      toast({ title: 'No hay nada que fusionar', description: 'Deja al menos una ficha marcada para cerrar.', variant: 'destructive' });
      return;
    }
    if (nota.length < 3) {
      toast({ title: 'Falta el motivo', description: 'Escribe por qué son la misma persona (mínimo 3 caracteres).', variant: 'destructive' });
      return;
    }
    setFusionando(g.key);
    try {
      await client.post(`/leads/${gana}/merge`, { loser_ids: cierran, comment: nota });
      toast({
        title: 'Fusionadas',
        description: `${cierran.length} ficha${cierran.length > 1 ? 's' : ''} cerrada${cierran.length > 1 ? 's' : ''} en el lead #${gana}. El historial se ha movido entero.`,
      });
      setGrupos((prev) => prev.filter((x) => x.key !== g.key));
    } catch (err: any) {
      toast({
        title: 'No se pudo fusionar',
        description: err?.data?.error || err?.message || 'fallo desconocido',
        variant: 'destructive',
      });
    } finally { setFusionando(null); }
  }

  // El título con «Ver recorrido», y el campus con su anclaje solo cuando se
  // pinta (con un campus arriba no sale, y el recorrido se salta ese paso).
  // Rediseño #1441: la cabecera sube a la barra, con «Ver recorrido» a la derecha.
  const cabecera = (
    <PageHeader
      title="Duplicados"
      actions={<VerRecorrido id="buscar-duplicados" listo={!loading || !projectId} />}
    />
  );
  const elegirCampus = !campus.fijo && campus.opciones.length > 0 && (
    <div data-recorrido="duplicados-campus" className="border-b border-border px-4 py-2.5 lg:px-6">
      <ElegirCampus campus={campus} que="sus duplicados" />
    </div>
  );

  if (!projectId) {
    return (
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        {cabecera}
        {elegirCampus}
        <div className="border-b border-border bg-warning-soft px-4 py-6 text-center text-sm text-warning-soft-foreground lg:px-6">
          Elige el campus para repasar sus duplicados.
        </div>
      </Pantalla>
    );
  }

  const sinMarcar = grupos.filter((g) => !g.ya_marcado).length;
  const deTresOMas = grupos.filter((g) => g.total > 2).length;

  return (
    /* Rediseño #1441: de borde a borde. Las cifras en franja, el buscador en una
       barra y cada grupo de fichas en su bloque, separado por una línea.
       El margen de scroll del recorrido (#941, tanda G) lo pone Pantalla; en el móvil, más. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      {cabecera}
      <div className="border-b border-border px-4 py-3 lg:px-6">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Fichas de <strong>{campus.nombre}</strong> que comparten correo, teléfono o usuario de
          WhatsApp con otra. Elige cuál se queda y fusiona: el historial completo —interacciones,
          recordatorios, ventas, matrículas, correos y el chat de WhatsApp— se mueve a la que se queda,
          y las demás van a la papelera apuntando a ella.
        </p>
      </div>

      {elegirCampus}

      <div data-recorrido="duplicados-cifras">
        <FranjaCifras etiqueta="Los duplicados">
          {[
            { n: grupos.length, t: 'Grupos', d: 'personas con más de una ficha' },
            { n: grupos.reduce((s, g) => s + g.total, 0), t: 'Fichas', d: 'implicadas en total' },
            { n: sinMarcar, t: 'Sin revisar', d: 'nadie las ha marcado aún' },
            { n: deTresOMas, t: 'De tres o más', d: 'no se podían fusionar antes' },
          ].map((k) => (
            <CifraFranja key={k.t} titulo={k.t} cifra={k.n} detalle={k.d} />
          ))}
        </FranjaCifras>
      </div>

      <div data-recorrido="duplicados-filtros" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <div className="relative min-w-[220px] flex-1 sm:max-w-md">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nombre, correo, teléfono o número de ficha"
            className="h-8 w-full rounded-[7px] border border-border bg-card pl-8 pr-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/40"
          />
        </div>
        <label className="flex h-8 cursor-pointer select-none items-center gap-2 rounded-[7px] border border-border bg-card px-2.5 text-sm">
          <input type="checkbox" checked={soloSinMarcar} onChange={(e) => setSoloSinMarcar(e.target.checked)} />
          Solo los que nadie ha revisado
        </label>
        <Button variant="outline" onClick={load} className="sm:ml-auto">
          <ArrowsClockwise size={14} /> Refrescar
        </Button>
      </div>

      {loading ? (
        <div aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-40 animate-pulse border-b border-border/60 bg-muted/40" />)}
        </div>
      ) : visibles.length === 0 ? (
        <div className="border-b border-border bg-card px-4 py-10 text-center text-muted-foreground lg:px-6">
          <CheckCircle size={32} className="mx-auto mb-2 text-success" aria-hidden="true" />
          <p className="text-sm font-semibold text-foreground">
            {grupos.length === 0 ? 'Ninguna ficha repetida en este proyecto' : 'Nada que encaje con el filtro'}
          </p>
          <p className="mt-1 text-xs">Se comprueba correo, teléfono normalizado y usuario de WhatsApp.</p>
        </div>
      ) : (
        <div>
          {visibles.map((g) => {
            const gana = sequeda[g.key];
            const cierran = aFusionar(g);
            const excluidos = fuera[g.key] || [];
            const ventasQueSeCierran = g.leads.filter((l) => cierran.includes(l.id) && Number(l.n_conversiones) > 0);

            return (
              <div key={g.key} data-recorrido="duplicados-grupo" className="border-b border-border bg-card">
                <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-muted/30 px-4 py-2.5 lg:px-6">
                  <span className="text-sm font-semibold">{g.total} fichas</span>
                  {g.motivos.map((m) => {
                    const e = ETIQUETA_MOTIVO[m];
                    if (!e) return null;
                    return (
                      <span key={m} className="inline-flex h-[20px] items-center gap-1 rounded-[6px] border border-border bg-card px-1.5 text-xs">
                        <e.Icono size={12} /> {e.texto}
                      </span>
                    );
                  })}
                  {g.ya_marcado && (
                    <span className="inline-flex h-[20px] items-center rounded-[6px] bg-info-soft px-1.5 text-xs text-info-soft-foreground">
                      Ya marcado como duplicado
                    </span>
                  )}
                  {g.con_conversion > 0 && (
                    <span className="inline-flex h-[20px] items-center rounded-[6px] bg-success-soft px-1.5 text-xs text-success-soft-foreground">
                      {g.con_conversion} con venta
                    </span>
                  )}
                </div>

                <div className="divide-y divide-border/60">
                  {g.leads.map((l) => {
                    const esLaQueSeQueda = l.id === gana;
                    const seCierra = cierran.includes(l.id);
                    return (
                      <div
                        key={l.id}
                        className={`flex items-start gap-3 px-4 py-3 lg:px-6 ${
                          esLaQueSeQueda ? 'bg-success-soft/60' : seCierra ? '' : 'opacity-50'
                        }`}
                      >
                        <label className="flex items-center pt-0.5 cursor-pointer" title="Esta es la ficha que se queda">
                          <input
                            type="radio"
                            name={`gana-${g.key}`}
                            checked={esLaQueSeQueda}
                            onChange={() => setSequeda((p) => ({ ...p, [g.key]: l.id }))}
                          />
                        </label>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {esLaQueSeQueda && <Crown size={14} weight="fill" className="text-success" />}
                            <Link
                              to={`${RUTA_FICHA}/${l.id}`}
                              target="_blank"
                              className="font-semibold text-sm hover:underline flex items-center gap-1"
                            >
                              {l.nombre || '(sin nombre)'} <ArrowSquareOut size={12} />
                            </Link>
                            <span className="text-xs text-muted-foreground tabular-nums">#{l.id}</span>
                            <span className="inline-flex h-[20px] items-center rounded-[6px] bg-muted px-1.5 text-xs text-muted-foreground">{l.status ? (STATUS_LABELS as Record<string, string>)[l.status] || conMayuscula(l.status) : '—'}</span>
                            {Number(l.n_conversiones) > 0 && (
                              <span className="inline-flex h-[20px] items-center rounded-[6px] bg-success-soft px-1.5 text-xs font-medium text-success-soft-foreground">
                                {l.n_conversiones} venta{Number(l.n_conversiones) > 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{l.email || 'Sin correo'}</span>
                            <span>{l.telefono || 'Sin teléfono'}</span>
                            {l.whatsapp_usuario && <span>@{l.whatsapp_usuario}</span>}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-4 text-xs text-tenue">
                            <span>Alta {fecha(l.created_at)}</span>
                            <span>{l.responsable_nombre || 'Sin gestora'}</span>
                            <span>{l.producto_nombre || 'Sin producto'}</span>
                            <span>{l.n_interacciones} interacciones</span>
                          </div>
                        </div>

                        {!esLaQueSeQueda && (
                          <label className="flex cursor-pointer select-none items-center gap-1.5 whitespace-nowrap pt-0.5 text-xs">
                            <input
                              type="checkbox"
                              checked={seCierra}
                              onChange={(e) => setFuera((p) => ({
                                ...p,
                                [g.key]: e.target.checked
                                  ? (p[g.key] || []).filter((x) => x !== l.id)
                                  : [...(p[g.key] || []), l.id],
                              }))}
                            />
                            Fusionar
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>

                {ventasQueSeCierran.length > 0 && (
                  <div className="flex items-start gap-2 border-t border-border/60 bg-warning-soft px-4 py-2 text-sm text-warning-soft-foreground lg:px-6">
                    <Warning size={15} className="flex-none mt-0.5" />
                    <span>
                      {ventasQueSeCierran.length === 1 ? 'Una de las fichas que vas a cerrar tiene venta' : `${ventasQueSeCierran.length} de las fichas que vas a cerrar tienen ventas`}.
                      No se pierde nada —las ventas pasan a la ficha #{gana}— pero comprueba que de verdad es la misma persona.
                    </span>
                  </div>
                )}

                <div data-recorrido="duplicados-fusionar" className="flex flex-wrap items-center gap-2 border-t border-border/60 bg-muted/20 px-4 py-2.5 lg:px-6">
                  <input
                    value={comentario[g.key] || ''}
                    onChange={(e) => setComentario((p) => ({ ...p, [g.key]: e.target.value }))}
                    placeholder="Por qué son la misma persona (queda en el historial de todas)"
                    className="h-8 min-w-[240px] flex-1 rounded-[7px] border border-border bg-card px-2.5 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-ring/40"
                  />
                  <Button
                    onClick={() => fusionar(g)}
                    disabled={fusionando === g.key || !cierran.length}
                  >
                    <GitMerge size={15} />
                    {fusionando === g.key
                      ? 'Fusionando…'
                      : `Fusionar ${cierran.length} en #${gana}`}
                  </Button>
                  {excluidos.length > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {excluidos.length} se queda{excluidos.length > 1 ? 'n' : ''} aparte
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Pantalla>
  );
}
