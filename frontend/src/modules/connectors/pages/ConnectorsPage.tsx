import { useCallback, useEffect, useState } from 'react';
import {
  Plus, PlugsConnected, ArrowClockwise, Trash, PencilSimple,
  CheckCircle, XCircle, WarningCircle, Clock, ArrowsLeftRight, DownloadSimple,
  Question, ArrowSquareOut, ShoppingBag, Robot,
} from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda L).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';
import { ponerAmbito, TODOS_LOS_PROYECTOS } from '@/shared/lib/ambitoInforme';
import {
  conectoresApi, TIPOS, DESTINOS, type Conector,
} from '../api/connectors.api';
import DialogoConector from '../components/DialogoConector';
import ParaQuien from '../components/ParaQuien';
import { lista } from '@/shared/lib/lista';
import PanelMapeo from '../components/PanelMapeo';
import usePermission from '@/shared/hooks/usePermission';

/**
 * Conectores (#6). Desde el 29/09 en Conexión → Conectores, no en Captación:
 * «todo lo que sea conexión con WordPress y eso pase allí, a la sección de
 * conexión del menú». Las conexiones de Claude, en Conexión → MCP.
 *
 * Funciona con un campus, con una empresa y con «Todos los proyectos» arriba:
 * el super admin ve todo; un admin, lo de sus campus y sus empresas.
 *
 * Traer al CRM lo que ya existe fuera —los productos de una tienda WooCommerce,
 * las entradas de un WordPress— sin copiarlo a mano.
 *
 * El backend estaba hecho desde `bcf9c3e` y no habia forma de usarlo: ni
 * pantalla, ni modulo en el frontend. Esto es la puerta.
 *
 * QUE LA DISTINGUE DE LAS OTRAS CUATRO (#131)
 *
 * Diego, mirando /testeo: «no entiendo que hacen ahi, y le doy a nuevo conector
 * y no entiendo, porque no es como los otros». Hay cinco sitios en el CRM que
 * dicen casi la misma frase —Formularios, Make, Webhooks, Conectores y la
 * pantalla de WooCommerce— y ninguno decia en que se diferencia. «Entradas de
 * fuera» y «traer datos de fuera» son la misma frase.
 *
 * La division que importa es quien da el primer paso:
 *
 *   RECIBEN, alguien de fuera empuja      Formularios · Make · Webhooks
 *   VAN A BUSCAR, el CRM tira             Conectores · WooCommerce
 *
 * Eso es lo que ahora dice la pantalla cuando esta vacia, en vez de repetir la
 * frase que ya dicen las otras. Y por eso se enlaza a Webhooks: quien llega
 * aqui buscando «que me avisen cuando entre un prospecto» esta en la puerta
 * equivocada, y decirselo cuesta una linea.
 */

const nombreTipo = (t: string) => TIPOS.find((x) => x.id === t)?.label || t;
const nombreDestino = (d: string) => DESTINOS.find((x) => x.id === d)?.label || d;

/** «hace 12 min», «hace 5 meses», «nunca». */
function hace(iso: string | null): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 31) return `hace ${d} día${d > 1 ? 's' : ''}`;
  return `hace ${Math.floor(d / 30)} meses`;
}

/** Como fue la ultima importacion, dicho y con color. */
function Estado({ c }: { c: Conector }) {
  if (!c.last_sync_at) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Clock size={13} /> Sin importar todavía
      </span>
    );
  }
  const cuantos = c.last_sync_count ?? 0;
  if (c.last_sync_status === 'success') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-success">
        <CheckCircle size={13} weight="fill" /> {cuantos} traídos · {hace(c.last_sync_at)}
      </span>
    );
  }
  if (c.last_sync_status === 'partial') {
    // «0 traídos, hubo fallos» tiene que leerse distinto de «12 traídos, hubo
    // fallos»: en el primero no entró NADA y el mensaje no puede sonar a que sí.
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-warning">
        <WarningCircle size={13} weight="fill" />
        {cuantos === 0
          ? `No entró ninguno: todos fallaron · ${hace(c.last_sync_at)}`
          : `${cuantos} traídos, algunos fallaron · ${hace(c.last_sync_at)}`}
      </span>
    );
  }
  if (c.last_sync_status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-destructive">
        <XCircle size={13} weight="fill" /> Falló · {hace(c.last_sync_at)}
      </span>
    );
  }
  // «No sé qué pasó» y «falló» no son lo mismo, y el primero no debe alarmar
  // (#131). Antes el rojo era el caso por defecto: cualquier valor que la
  // pantalla no conociera se pintaba como fallo. Diego sembró un conector de
  // prueba con `last_sync_status = 'ok'` —los buenos son success, partial y
  // error— y la pantalla dijo «Falló» de algo que nunca llegó a fallar.
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Question size={13} /> Terminó, pero no se sabe cómo · {hace(c.last_sync_at)}
    </span>
  );
}

/**
 * Lo que esta pantalla NO es, que es lo que hacía falta decir (#131).
 *
 * Sale solo con la lista vacía: quien ya tiene conectores funcionando no
 * necesita que le expliquen dónde está. Quien llega por primera vez, sí — y
 * llega desde un menú donde cinco entradas dicen casi lo mismo.
 */
function QueNoEsEsto() {
  return (
    <div className="border-b border-border bg-card">
      <p className="px-4 pb-1.5 pt-4 text-xs font-medium text-tenue lg:px-6">
        Si buscabas otra cosa
      </p>

      <Link
        to="/conexion/webhooks/prospectos"
        className="flex items-start gap-3 border-t border-border/60 px-4 py-3 transition-colors hover:bg-muted/40 lg:px-6"
      >
        <ArrowSquareOut size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 text-xs">
          <span className="block text-sm font-medium">Que te avisen cuando entre un prospecto → Webhooks</span>
          <span className="block text-muted-foreground">
            Ahí el de fuera empuja y el CRM espera. Aquí es al revés: el CRM va a buscar,
            cuando tú le das a importar.
          </span>
        </span>
      </Link>

      <Link
        to="/conexion/mcp"
        className="flex items-start gap-3 border-t border-border/60 px-4 py-3 transition-colors hover:bg-muted/40 lg:px-6"
      >
        <Robot size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 text-xs">
          <span className="block text-sm font-medium">Consultar el CRM desde Claude → Conexión → MCP</span>
          <span className="block text-muted-foreground">
            Las conexiones de Claude, con su URL, para quién son y quién las creó, están allí.
          </span>
        </span>
      </Link>

      <Link
        to="/woocommerce"
        className="flex items-start gap-3 border-t border-border/60 px-4 py-3 transition-colors hover:bg-muted/40 lg:px-6"
      >
        <ShoppingBag size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 text-xs">
          <span className="block text-sm font-medium">Una tienda WooCommerce → tiene su propia pantalla</span>
          <span className="block text-muted-foreground">
            Trae lo mismo que un conector y además sincroniza sola cada X minutos y saca
            el temario de la ficha del curso. Un conector de WooCommerce importa cuando
            se lo pides, y nada más.
          </span>
        </span>
      </Link>
    </div>
  );
}

export default function ConnectorsPage() {
  const { activeProject, activeIssuerId, activeIssuer, isAllProjects } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    activeIssuerId: number | null;
    activeIssuer: { nombre?: string } | null;
    isAllProjects: boolean;
  };
  // Con una EMPRESA puesta (Diego, 29/09: «no puedo estar con la empresa»),
  // los conectores de todos sus campus, cada uno con el suyo al lado. Con
  // «Todos los proyectos», todo lo que la persona puede ver.
  const conEmpresa = Boolean(activeIssuerId);
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const { user, projects } = useAuth() as {
    user: { role?: string } | null;
    projects: Array<{ id: number; nombre: string; sociedad_emisora_id?: number | null; sociedad_nombre?: string | null }>;
  };
  const campus = useProyectosDelAmbito<{ id: number; nombre: string; sociedad_emisora_id?: number | null }>();
  const projectId = !conEmpresa && !isAllProjects && activeProject?.id && activeProject.id !== TODOS_LOS_PROYECTOS ? activeProject.id : null;
  // Con más de un campus a la vista, cada conector dice de cuál es.
  const variosCampus = !projectId;

  const [conectores, setConectores] = useState<Conector[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // `undefined` = cerrado; `null` = alta; un conector = cambio.
  const [editando, setEditando] = useState<Conector | null | undefined>(undefined);
  const [mapeando, setMapeando] = useState<Conector | null>(null);
  const [importando, setImportando] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await conectoresApi.listar(
        ponerAmbito(new URLSearchParams(), { activeIssuerId, activeProject: projectId ? { id: projectId } : null }),
        'datos',
      );
      if (r.success) setConectores(lista<Conector>(r.data));
      else setError(r.error || 'No se pudieron cargar los conectores');
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar los conectores');
    } finally { setCargando(false); }
  }, [activeIssuerId, projectId]);

  useEffect(() => { cargar(); }, [cargar]);

  async function borrar(c: Conector) {
    // Se pregunta con el nombre delante. Borrar un conector no borra lo ya
    // importado, y eso conviene decirlo o parece que se lleva los productos.
    if (!window.confirm(
      `Se va a borrar el conector «${c.label}».\n\n`
      + 'Lo que ya se importó se queda en el CRM; lo que deja de funcionar es traer más. ¿Seguir?'
    )) return;
    try {
      const r = await conectoresApi.borrar(c.id);
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo');
      toast({ title: 'Conector borrado' });
      cargar();
    } catch (e: any) {
      toast({ title: 'No se pudo borrar', description: e?.message, variant: 'destructive' });
    }
  }

  /**
   * Lanza la importacion.
   *
   * El servidor contesta 202 en seguida y sigue por su cuenta, asi que el estado
   * no llega en la respuesta: se relee la lista a los pocos segundos. Se avisa de
   * que puede tardar en vez de dejar un boton girando sin explicacion.
   */
  async function importar(c: Conector) {
    if (!Object.keys(c.field_mapping || {}).length) {
      toast({
        title: 'Antes hay que mapear',
        description: 'Sin decir a qué campo va cada dato, la importación no puede crear nada.',
        variant: 'destructive',
      });
      setMapeando(c);
      return;
    }
    setImportando(c.id);
    try {
      const r = await conectoresApi.importar(c.id);
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo lanzar');
      toast({
        title: 'Importación lanzada',
        description: 'Va por detrás. El resultado aparece aquí en cuanto termine.',
      });
      // Dos releidas: una pronto por si fue rapido, otra por si no.
      setTimeout(cargar, 3000);
      setTimeout(() => { cargar(); setImportando(null); }, 12000);
    } catch (e: any) {
      toast({ title: 'No se pudo lanzar', description: e?.message, variant: 'destructive' });
      setImportando(null);
    }
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; cada conector es una fila, dos por fila en el PC.
  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Conectores"
        // «Traer datos de fuera» era la misma frase que dice Webhooks («entradas
        // de fuera») en el menú. Lo que las separa es quién da el primer paso.
        subtitle={`WordPress, tiendas y APIs: el CRM va a buscar fuera lo que ya está escrito allí · ${conEmpresa
          ? `${activeIssuer?.nombre || 'Empresa'} · ${campus.length} campus`
          : projectId ? activeProject?.nombre || '' : 'Todos los proyectos'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <VerRecorrido id="conectores" listo={!cargando} />
            <Button variant="ghost" onClick={cargar} disabled={cargando} title="Actualizar" aria-label="Actualizar">
              <ArrowClockwise size={15} className={cargando ? 'animate-spin' : ''} /> <span className="max-sm:hidden">Actualizar</span>
            </Button>
            <Button onClick={() => setEditando(null)} data-recorrido="conectores-nuevo">
              <Plus size={15} weight="bold" /> Nuevo conector
            </Button>
          </div>
        }
      />

      {error && (
        <div className="flex items-center gap-2 border-b border-border bg-destructive-soft px-4 py-2 text-sm text-destructive-soft-foreground lg:px-6">
          <XCircle size={16} weight="fill" className="text-destructive shrink-0" /> {error}
        </div>
      )}

      {cargando && !conectores.length ? (
        <p className="border-b border-border p-8 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : !conectores.length ? (
        <>
          <div className="border-b border-border bg-card">
            <EmptyState
              icon={PlugsConnected}
              title="Todavía no hay conectores"
              description="Un conector va a buscar a otro sitio lo que ya tienes escrito allí y lo trae al CRM. Por ejemplo: los cursos de tu tienda WooCommerce pasan al catálogo sin copiarlos a mano, uno por uno."
              action={
                <Button onClick={() => setEditando(null)}>
                  <Plus size={15} weight="bold" /> Crear el primero
                </Button>
              }
            />
          </div>
          <div data-recorrido="conectores-otra-cosa"><QueNoEsEsto /></div>
        </>
      ) : (
        <div className="grid border-b border-border bg-card md:grid-cols-2 md:[&>*:nth-child(odd)]:border-r [&>*]:border-border/60 [&>*+*]:border-t md:[&>*:nth-child(2)]:border-t-0">
          {conectores.map((c, i) => (
            // Los anclajes del recorrido, en el primero.
            <div key={c.id} className="space-y-2.5 px-4 py-3 lg:px-6" data-recorrido={i === 0 ? 'conectores-lista' : undefined}>
              <div className="flex items-start gap-3">
                <PlugsConnected size={20} className="mt-0.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold">{c.label}</h3>
                    {/* De quién es: todo el sistema, una empresa entera o un campus. */}
                    {(c.alcance !== 'campus' || variosCampus) && <ParaQuien c={c} />}
                    {!c.active && (
                      <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-muted text-muted-foreground">
                        Apagado
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {nombreTipo(c.type)} → {nombreDestino(c.destination)}
                    {c.alcance && c.alcance !== 'campus' && c.proyecto && ` · por defecto a ${c.proyecto}`}
                  </p>
                  {c.config?.base_url && (
                    <p className="mt-0.5 truncate text-xs text-tenue">{c.config.base_url}</p>
                  )}
                  {c.creado_por && (
                    <p className="mt-0.5 text-xs text-tenue">Creado por {c.creado_por}</p>
                  )}
                </div>
                {c.puede_tocar !== false && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button type="button" title="Editar" onClick={() => setEditando(c)}
                      variant="ghost" size="icon" className="h-7 w-7">
                      <PencilSimple size={15} />
                    </Button>
                    <Button type="button" title="Borrar" onClick={() => borrar(c)}
                      variant="ghost" size="icon" className="h-7 w-7 hover:bg-destructive-soft hover:text-destructive">
                      <Trash size={15} />
                    </Button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pl-8">
                <span data-recorrido={i === 0 ? 'conectores-estado' : undefined}><Estado c={c} /></span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => setMapeando(c)} data-recorrido={i === 0 ? 'conectores-mapear' : undefined}>
                    <ArrowsLeftRight size={12} /> Probar y mapear
                  </Button>
                  <Button size="sm" onClick={() => importar(c)} disabled={importando === c.id} data-recorrido={i === 0 ? 'conectores-importar' : undefined}>
                    <DownloadSimple size={12} /> {importando === c.id ? 'Importando…' : 'Importar'}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {mapeando && (
        <PanelMapeo
          conector={mapeando}
          onCerrar={() => setMapeando(null)}
          onCambiado={() => { setMapeando(null); cargar(); }}
        />
      )}

      {editando !== undefined && (
        <DialogoConector
          conector={editando}
          projectId={projectId}
          issuerId={activeIssuerId}
          proyectos={projects || []}
          esSuperadmin={user?.role === 'superadmin' && can('connectors.sistema')}
          onCerrar={() => setEditando(undefined)}
          onGuardado={() => {
            setEditando(undefined);
            cargar();
          }}
        />
      )}
    </Pantalla>
  );
}
