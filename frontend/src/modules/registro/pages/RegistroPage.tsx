import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowClockwise, DownloadSimple, MagnifyingGlass, ClockCounterClockwise,
  ArrowSquareOut, Info, XCircle,
} from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda K).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { toast } from '@/shared/hooks/useToast';
import client from '@/shared/api/client';
import { lista } from '@/shared/lib/lista';
import { registroApi, type SucesoDelRegistro, type Fuente } from '../api/registro.api';
import Chip from '@/shared/components/ui/Chip';
import EmptyState from '@/shared/components/ui/EmptyState';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import Persona from '@/shared/components/ui/Persona';
import Segmentado from '@/shared/components/ui/Segmentado';
import { Badge, type BadgeVariant } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { inputClass } from '@/shared/lib/ui';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';

/**
 * El registro del sistema (#111).
 *
 * Dos vistas, y no es una preferencia de pintar: en «general» se busca a quien
 * hizo algo, y con los webhooks y las tareas mezclados —que son miles de filas
 * al dia— lo que hizo una persona no se encuentra. En «todos» se busca lo
 * contrario: por que fallo algo, y ahi los sucesos del sistema son el dato.
 */


type Vista = 'general' | 'todos';

interface Usuario { id: number; nombre: string }

/** La hora, corta; la fecha solo si no es hoy. */
function cuandoBonito(iso: string): string {
  const d = new Date(iso);
  const hoy = new Date();
  const mismoDia = d.toDateString() === hoy.toDateString();
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  if (mismoDia) return hora;
  return `${d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })} ${hora}`;
}

/** La píldora de cada fuente, para reconocerla sin leer. */
const PILDORA: Record<string, BadgeVariant> = {
  ficha: 'default',
  documento: 'secondary',
  usuario: 'exito',
  tarea: 'aviso',
  webhook: 'outline',
  error: 'destructive',
};

const VISTAS: { clave: Vista; texto: string }[] = [
  { clave: 'general', texto: 'General' },
  { clave: 'todos', texto: 'Todos' },
];

// Los avisos: una tira de borde a borde.
const AVISO = 'border-b border-border px-4 py-2.5 text-sm lg:px-6';
const BOTON_FILA = 'inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function RegistroPage() {
  const [vista, setVista] = useState<Vista>('general');
  const [filas, setFilas] = useState<SucesoDelRegistro[]>([]);
  const [fuentes, setFuentes] = useState<Fuente[]>([]);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [sinTabla, setSinTabla] = useState<string[]>([]);
  const [fallaron, setFallaron] = useState<string[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [usuarioId, setUsuarioId] = useState<number | ''>('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [busca, setBusca] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [bajando, setBajando] = useState(false);

  const filtros = useMemo(() => ({
    vista,
    desde: desde || undefined,
    hasta: hasta || undefined,
    usuarioId: usuarioId || undefined,
    fuentes: elegidas.length ? elegidas : undefined,
    busca: busca.trim() || undefined,
  }), [vista, desde, hasta, usuarioId, elegidas, busca]);

  // Se pide al servidor con un respiro, que si no cada tecla del buscador es
  // una consulta a seis tablas.
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const r = await registroApi.listar(filtros);
      if (r.success) {
        setFilas(lista(r.data?.filas));
        setSinTabla(lista(r.data?.sinTabla));
        setFallaron(lista(r.data?.fallaron));
      } else {
        setError(r.error || 'No se pudo leer el registro');
      }
    } catch (e: any) {
      // #1424: en palabras. Sin respuesta o un 5xx salía «Error 502» a secas.
      const status = e?.status as number | undefined;
      const porQue = !status || status >= 500 ? 'el servidor no respondió' : (e?.message || `error ${status}`);
      setError(`No se pudo leer el registro: ${porQue}. «Actualizar» lo vuelve a intentar.`);
    } finally {
      setCargando(false);
    }
  }, [filtros]);

  useEffect(() => {
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = setTimeout(cargar, 300);
    return () => { if (reloj.current) clearTimeout(reloj.current); };
  }, [cargar]);

  useEffect(() => {
    registroApi.fuentes().then((r) => { if (r.success) setFuentes(lista(r.data)); }).catch(() => {});
    // Para el filtro de usuario. Si no se puede —permisos, o la pantalla se
    // abre sin ellos— el filtro se queda sin lista y los demas siguen.
    // El servidor admite 100 como mucho: con 200 respondía 400 y el filtro salía vacío (#216).
    client.get('/users?limit=100')
      .then((r) => setUsuarios(lista(r?.data).map((u: any) => ({ id: u.id, nombre: u.nombre }))))
      .catch(() => {});
  }, []);

  // Las fuentes elegidas se limpian al cambiar de vista: quedarse con «tarea»
  // marcado al volver a «general» dejaba la lista vacia sin decir por que.
  const cambiarVista = (v: Vista) => { setVista(v); setElegidas([]); };

  const alternarFuente = (n: string) =>
    setElegidas((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));

  const descargar = async () => {
    setBajando(true);
    try {
      await registroApi.descargarCsv(filtros);
      toast({ title: 'Registro descargado', description: 'Con los filtros que tienes puestos.' });
    } catch (e: any) {
      toast({ title: 'No se pudo descargar', description: e?.message || 'Inténtalo de nuevo', variant: 'destructive' });
    } finally {
      setBajando(false);
    }
  };

  const hayFiltro = Boolean(desde || hasta || usuarioId || elegidas.length || busca.trim());
  const delaVista = fuentes.filter((f) => (vista === 'todos' ? true : !f.sistema));
  const tituloDe = (n: string) => fuentes.find((f) => f.nombre === n)?.titulo || n;

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Registro"
        subtitle="Qué ha pasado en el sistema, y quién lo hizo."
        detalle={vista === 'general'
          ? 'Lo que ha hecho una persona: cambios en fichas, documentos y accesos.'
          : 'Todo, incluidos los sucesos del sistema: tareas programadas, webhooks y errores.'}
        actions={(
          <>
            <VerRecorrido id="registro" listo={!cargando} />
            <div className="flex items-center gap-1 sm:gap-2.5" data-recorrido="registro-descargar">
            <Button variant="outline" size="icon" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar">
              <ArrowClockwise size={16} aria-hidden="true" className={cargando ? 'animate-spin' : ''} />
            </Button>
            <Button onClick={descargar} disabled={bajando || !filas.length} aria-label="Descargar CSV">
              <DownloadSimple size={16} aria-hidden="true" />
              <span className="max-sm:hidden">{bajando ? 'Preparando…' : 'Descargar CSV'}</span>
              <span className="sm:hidden" aria-hidden="true">{bajando ? '…' : 'CSV'}</span>
            </Button>
            </div>
          </>
        )}
      />

      <FilaFiltros
        etiqueta="Filtros del registro"
        recorrido="registro-filtros"
        buscador={(
          <label className="flex h-8 w-full items-center gap-2 rounded-md border border-border bg-card px-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-60">
            <MagnifyingGlass size={16} aria-hidden="true" className="shrink-0 text-tenue" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar"
              placeholder="Un nombre, un campo, un error…"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-tenue" />
          </label>
        )}
      >
        <Segmentado etiqueta="Qué se ve" recorrido="registro-vistas" opciones={VISTAS} valor={vista} onCambiar={cambiarVista} />
        <SelectorPeriodo id="registro" valor={{ from: desde, to: hasta }}
          alElegir={(r) => { setDesde(r.from); setHasta(r.to); }} />
        <select value={usuarioId} aria-label="Usuario" onChange={(e) => setUsuarioId(e.target.value ? Number(e.target.value) : '')}
            className={`${inputClass} w-auto max-w-44 text-foreground`}>
            <option value="">Cualquier usuario</option>
            {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
          </select>
        {delaVista.map((f, i) => (
          <Chip key={f.nombre} data-recorrido={i === 0 ? 'registro-fuentes' : undefined} activo={elegidas.includes(f.nombre)} aria-pressed={elegidas.includes(f.nombre)}
            disabled={!f.disponible}
            onClick={() => alternarFuente(f.nombre)}
            title={f.disponible ? undefined : 'Falta la migración de esta fuente'}
            className={f.disponible ? undefined : 'cursor-not-allowed line-through opacity-50'}>
            {f.titulo}
          </Chip>
        ))}
        {hayFiltro && (
          <Button variant="ghost" size="sm"
            onClick={() => { setDesde(''); setHasta(''); setUsuarioId(''); setElegidas([]); setBusca(''); }}>
            Quitar filtros
          </Button>
        )}
      </FilaFiltros>

      {/* Una fuente que no se puede leer se DICE. Sin esto, «no pasó nada» y
          «falta una migración» se leen igual. */}
      {sinTabla.length > 0 && (
        <p role="status" className={`${AVISO} bg-warning-soft text-warning-soft-foreground`}>
          No se está mirando <strong>{sinTabla.map(tituloDe).join(', ')}</strong>:
          falta aplicar su migración. Lo demás sí está completo.
        </p>
      )}

      {/* Una consulta que revienta NO es un dia tranquilo.
          Paso de verdad: se pedia `w.nombre` y la columna es `w.label`, asi que
          la fuente devolvia cero filas y la pantalla la enseñaba como una mas.
          Cero filas es justo lo que se espera ver a veces, por eso no lo vio
          nadie. Ahora se dice. */}
      {fallaron.length > 0 && (
        <p role="status" className={`${AVISO} bg-destructive-soft text-destructive-soft-foreground`}>
          No se ha podido leer <strong>{fallaron.map(tituloDe).join(', ')}</strong>.
          Lo que ves está <strong>incompleto</strong>: falta lo de esa fuente, no es que no haya pasado nada.
        </p>
      )}

      {error && (
        <p role="alert" className={`${AVISO} bg-destructive-soft text-destructive-soft-foreground`}>{error}</p>
      )}

      {cargando && !filas.length ? (
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Leyendo el registro…</p>
      ) : !filas.length && error ? (
        // #1424: con el aviso de arriba, la lista no dice que esté vacía.
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Sin datos hasta que se pueda leer.</p>
      ) : !filas.length ? (
        <EmptyState
          icon={ClockCounterClockwise}
          title="No hay nada que enseñar"
          description={hayFiltro
            ? 'Con estos filtros no sale nada. Prueba a quitar alguno.'
            : 'Todavía no ha pasado nada que deje rastro.'}
        />
      ) : (
        <Tabla className="border-b border-border bg-card [&_tr:last-child>td]:border-b-0" data-recorrido="registro-lista">
          <thead>
            <tr>
              <Th className="max-md:hidden">Cuándo</Th>
              <Th className="max-md:hidden">Quién</Th>
              <Th className="w-full max-md:!pl-4">Qué pasó</Th>
              <Th className="max-md:hidden">Dónde</Th>
              <Th className="pr-4 lg:pr-6"><span className="sr-only">Acciones</span></Th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              return (
                <Fila key={f.id} className="align-top">
                  <Td className="py-2.5 tabular-nums text-muted-foreground max-md:hidden" title={new Date(f.cuando).toLocaleString('es-ES')}>
                    {cuandoBonito(f.cuando)}
                  </Td>
                  <Td className="max-w-52 py-1.5 max-md:hidden">
                    {f.usuario
                      ? <Persona anchoClassName="max-w-52 2xl:max-w-80" nombre={f.usuario} />
                      : <span className="block py-1 text-muted-foreground">El sistema</span>}
                  </Td>
                  <Td className="min-w-0 whitespace-normal py-2.5 max-md:!pl-4">
                    <span className="flex items-start gap-1.5">
                      {!f.ok && <XCircle size={16} weight="fill" aria-label="Falló" className="mt-0.5 shrink-0 text-destructive" />}
                      <span className="min-w-0 [overflow-wrap:anywhere]">{f.resumen}</span>
                    </span>
                    {/* En el móvil, quién, cuándo y dónde van debajo. */}
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground md:hidden">
                      <Badge variant={PILDORA[f.fuente] || 'secondary'}>{tituloDe(f.fuente)}</Badge>
                      <span>{`${f.usuario || 'el sistema'} · ${cuandoBonito(f.cuando)}`}</span>
                    </span>
                    {abierta === f.id && f.detalle && (
                      <pre className="mt-2 whitespace-pre-wrap rounded-md bg-muted p-2 text-xs [overflow-wrap:anywhere]">
                        {JSON.stringify(f.detalle, null, 2)}
                      </pre>
                    )}
                  </Td>
                  <Td className="py-2 max-md:hidden">
                    <Badge variant={PILDORA[f.fuente] || 'secondary'}>{tituloDe(f.fuente)}</Badge>
                  </Td>
                  <Td className="py-1 pr-4 text-right lg:pr-6">
                    {f.detalle && (
                      <button type="button" title="Ver el detalle" aria-label="Ver el detalle" aria-expanded={abierta === f.id}
                        onClick={() => setAbierta((p) => (p === f.id ? null : f.id))} className={BOTON_FILA}>
                        <Info size={16} aria-hidden="true" />
                      </button>
                    )}
                    {f.enlace && (
                      <Link to={f.enlace.replace(/^\/crm/, '')} title="Ir a la ficha" aria-label="Ir a la ficha" className={BOTON_FILA}>
                        <ArrowSquareOut size={16} aria-hidden="true" />
                      </Link>
                    )}
                  </Td>
                </Fila>
              );
            })}
          </tbody>
        </Tabla>
      )}

      {filas.length > 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground lg:px-6">
          {filas.length} sucesos, los más recientes primero.
          {filas.length >= 100 && ' Hay más: afina con los filtros o descarga el CSV.'}
        </p>
      )}
    </Pantalla>
  );
}
