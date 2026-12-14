import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MagnifyingGlass, DownloadSimple, Paperclip, ArrowLeft, ArrowRight,
  UsersThree, Table as TablaIcono, ListNumbers, Warning,
} from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import Chip from '@/shared/components/ui/Chip';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { toast } from '@/shared/hooks/useToast';
import { runExport, type ExportFormat } from '@/shared/lib/export';
import {
  chatApi,
  type MensajeDelBanco, type NumeroDelBanco, type FiltrosBanco,
} from '../api/whatsapp.api';
import { hoyEnMadrid } from '@/shared/lib/fechas';

/**
 * El banco de mensajes: todo lo guardado, en tabla y con copia (#101).
 *
 * NO es el chat, y es importante que no lo parezca. El chat sirve para
 * conversar y por eso vive en su panel oscuro con burbujas; esto sirve para
 * buscar, auditar y llevarse una copia, asi que va como el resto del CRM: una
 * tabla, con sus filtros y su boton de descargar.
 *
 * La razon de que exista son dos casos de la misma semana:
 *
 *  · ISEIE perdio las sesiones. Se recreo el contenedor de Evolution y las
 *    instancias de Maria Gabriela y Diana desaparecieron. Sus mensajes seguian
 *    en el CRM —7 conversaciones, 27 mensajes— pero sin forma de verlos: la
 *    pantalla de chat no puede abrir una conversacion de una sesion que ya no
 *    existe. Se acabaron borrando por inservibles.
 *  · El historico de un grupo estaba solo en Evolution: 2.644 mensajes alli y
 *    cero aqui. Si Evolution se pierde, se va con el.
 *
 * En los dos el problema es el mismo: el dato existe y no hay donde mirarlo ni
 * como llevarselo. Por eso esta pantalla no pregunta por ninguna sesion.
 */

const PAGINA = 50;
/** Lo que se pide por vuelta al exportar. Igual que en Prospectos. */
const TANDA_EXPORT = 500;

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });

const soloFecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES');

const TIPO_ES: Record<string, string> = {
  texto: 'Texto', imagen: 'Imagen', audio: 'Audio', video: 'Vídeo',
  documento: 'Documento', sticker: 'Sticker', llamada: 'Llamada', ubicacion: 'Ubicación',
};

/** Las columnas de la copia. Es lo que se lleva a Excel, no lo que se pinta. */
function columnas() {
  return [
    { key: 'ts', label: 'Fecha', type: 'date' as const, value: (m: MensajeDelBanco) => m.ts },
    { key: 'telefono', label: 'Número', value: (m: MensajeDelBanco) => m.telefono },
    { key: 'quien', label: 'Quién', value: (m: MensajeDelBanco) => m.quien || '' },
    {
      key: 'autor', label: 'Lo escribió',
      // En un grupo, quien lo escribio; en un chat de una persona, quien lo
      // mando desde el CRM si salio de aqui.
      value: (m: MensajeDelBanco) => m.participante_nombre || m.enviado_por_nombre || '',
    },
    { key: 'direccion', label: 'Sentido', value: (m: MensajeDelBanco) => (m.direccion === 'entrante' ? 'Recibido' : 'Enviado') },
    { key: 'tipo', label: 'Tipo', value: (m: MensajeDelBanco) => TIPO_ES[m.tipo] || m.tipo },
    { key: 'texto', label: 'Texto', value: (m: MensajeDelBanco) => m.texto || '' },
    { key: 'adjunto', label: 'Adjunto', value: (m: MensajeDelBanco) => m.nombre_archivo || (m.con_adjunto ? 'sí' : '') },
    { key: 'estado', label: 'Estado', value: (m: MensajeDelBanco) => m.estado || '' },
    { key: 'sesion', label: 'Sesión', value: (m: MensajeDelBanco) => m.instancia },
  ];
}

export default function BancoPage() {
  const [vista, setVista] = useState<'mensajes' | 'numeros'>('mensajes');
  const [filtros, setFiltros] = useState<FiltrosBanco>({});
  // Lo que se teclea va con un respiro por delante: sin eso es una consulta por
  // tecla contra una tabla que en produccion ya tiene miles de filas.
  const [enCurso, setEnCurso] = useState<FiltrosBanco>({});
  const [pagina, setPagina] = useState(1);

  const [filas, setFilas] = useState<MensajeDelBanco[]>([]);
  const [numeros, setNumeros] = useState<NumeroDelBanco[]>([]);
  const [total, setTotal] = useState(0);
  const [paginas, setPaginas] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { setEnCurso(filtros); setPagina(1); }, 350);
    return () => clearTimeout(t);
  }, [filtros]);

  // Cambiar de vista vuelve a la primera pagina: volviendo del resumen con la
  // pagina 9 puesta y otro filtro, la tabla salia vacia sin decir por que.
  useEffect(() => { setPagina(1); }, [vista]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      if (vista === 'numeros') {
        const r = await chatApi.bancoNumeros({ texto: enCurso.texto, telefono: enCurso.telefono });
        if (r.success) setNumeros(r.data || []);
      } else {
        const r = await chatApi.banco(enCurso, pagina, PAGINA);
        if (r.success) {
          setFilas(r.data || []);
          setTotal(r.pagination?.total ?? 0);
          setPaginas(r.pagination?.totalPages ?? 1);
        }
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || 'No se pudieron cargar los mensajes.');
    } finally {
      setCargando(false);
    }
  }, [vista, enCurso, pagina]);

  useEffect(() => { cargar(); }, [cargar]);

  /**
   * La copia se lleva TODO lo filtrado, no la página que se está viendo.
   *
   * Se pide de 500 en 500, que es lo que hace Prospectos: de una tacada, una
   * gestora con 1.957 mensajes ya devuelve una respuesta incomoda, y esto va a
   * crecer.
   */
  async function descargar(formato: ExportFormat) {
    setDescargando(true);
    try {
      const todo: MensajeDelBanco[] = [];
      let p = 1;
      for (;;) {
        const r = await chatApi.banco(enCurso, p, TANDA_EXPORT);
        if (!r.success) throw new Error(r.error || 'No se pudo leer');
        todo.push(...(r.data || []));
        const totalPaginas = r.pagination?.totalPages ?? 1;
        // Se corta tambien si una vuelta viene vacia: sin esto, un servidor que
        // dijera «hay mas paginas» y no devolviera filas dejaria el bucle dando
        // vueltas para siempre con la pantalla bloqueada en «Preparando…».
        if (!r.data?.length || p >= totalPaginas) break;
        p += 1;
      }
      if (!todo.length) {
        toast({ title: 'No hay nada que descargar', description: 'Con estos filtros no sale ningún mensaje.' });
        return;
      }
      const cols = columnas();
      await runExport({
        context: 'whatsapp-banco',
        filename: `whatsapp-mensajes-${hoyEnMadrid()}`,
        format: formato,
        columns: cols,
        config: cols.map((c) => ({ key: c.key, label: c.label, included: true })),
        rows: todo,
      });
      toast({ title: 'Descargado', description: `${todo.length} mensajes.` });
    } catch (e: any) {
      toast({
        title: 'No se pudo descargar',
        description: e?.response?.data?.error || e?.message || 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setDescargando(false);
    }
  }

  const hayFiltros = useMemo(
    () => Object.values(enCurso).some((v) => v),
    [enCurso],
  );

  // Los campos, como el buscador de Cobros (rediseño CRM#1441).
  const campo = 'h-8 px-2.5 rounded-[7px] border border-border bg-card text-[13px] placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  // `color-scheme` oscuro en el tema oscuro: el icono del calendario de las
  // fechas y la lista del desplegable los pinta el navegador y no siguen los
  // tokens; sin esto salian claros (#128).
  return (
    // El margen de scroll de lo que señala el recorrido (#941): la barra fija de
    // arriba no le tapa el principio; en el móvil, los filtros ocupan más.
    <Pantalla className="dark:[color-scheme:dark] max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Banco de mensajes"
        subtitle="Todo lo que ha pasado por WhatsApp, para buscarlo y guardarlo. No depende de que la sesión siga enlazada."
        actions={
          <>
            <VerRecorrido id="whatsapp-banco" listo={!cargando} />
            <div data-recorrido="wa-banco-descargar" className="flex items-center gap-2">
              <Button variant="ghost" disabled={descargando} onClick={() => descargar('csv')}>
                <DownloadSimple size={15} weight="bold" aria-hidden="true" /> CSV
              </Button>
              <Button disabled={descargando} onClick={() => descargar('xlsx')}>
                <DownloadSimple size={15} weight="bold" aria-hidden="true" />
                {descargando ? 'Preparando…' : 'Excel'}
              </Button>
            </div>
          </>
        }
      />

      {/* Una barra: la vista (mensajes o por número) y los filtros. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <div data-recorrido="wa-banco-vista" className="flex items-center gap-2">
          {([['mensajes', 'Mensajes', TablaIcono], ['numeros', 'Por número', ListNumbers]] as const).map(
            ([id, texto, Icono]) => (
              <Chip
                key={id}
                activo={vista === id}
                aria-pressed={vista === id}
                onClick={() => setVista(id)}
                icono={<Icono size={14} weight="bold" aria-hidden="true" />}
              >
                {texto}
              </Chip>
            ),
          )}
        </div>

        <div data-recorrido="wa-banco-filtros" className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <MagnifyingGlass size={14} aria-hidden="true" className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-tenue" />
            <input
              value={filtros.texto || ''}
              onChange={(e) => setFiltros((f) => ({ ...f, texto: e.target.value }))}
              placeholder="Buscar en el texto"
              aria-label="Buscar en el texto de los mensajes"
              className={`${campo} w-full pl-8`}
            />
          </div>
          <input
            value={filtros.telefono || ''}
            onChange={(e) => setFiltros((f) => ({ ...f, telefono: e.target.value }))}
            placeholder="Número"
            aria-label="Filtrar por número"
            className={`${campo} w-36`}
          />
          {vista === 'mensajes' && (
            <>
              <input
                type="date"
                value={filtros.desde || ''}
                onChange={(e) => setFiltros((f) => ({ ...f, desde: e.target.value }))}
                aria-label="Desde"
                className={campo}
              />
              <input
                type="date"
                value={filtros.hasta || ''}
                onChange={(e) => setFiltros((f) => ({ ...f, hasta: e.target.value }))}
                aria-label="Hasta"
                className={campo}
              />
              <select
                value={filtros.direccion || ''}
                onChange={(e) => setFiltros((f) => ({ ...f, direccion: e.target.value as FiltrosBanco['direccion'] }))}
                aria-label="Sentido"
                className={campo}
              >
                <option value="">Todo</option>
                <option value="entrante">Recibidos</option>
                <option value="saliente">Enviados</option>
              </select>
            </>
          )}
          {hayFiltros && (
            <Button variant="ghost" onClick={() => setFiltros({})}>
              Quitar filtros
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">
          <Warning size={16} weight="bold" className="mt-0.5 flex-shrink-0" />
          {error}
        </div>
      )}

      {vista === 'numeros' ? (
        <div data-recorrido="wa-banco-lista" className="border-b border-border bg-card">
          {cargando ? (
            <p className="py-10 text-center text-[13px] text-muted-foreground">Cargando…</p>
          ) : !numeros.length ? (
            <EmptyState icon={ListNumbers} title="Ningún número" description="Con estos filtros no sale ninguno." />
          ) : (
            <>
              {/* El resumen trae como mucho 500 numeros. Decirlo en vez de
                  cortar sin avisar: una lista recortada en silencio parece
                  completa, y aqui eso significaria dar por hecho que un numero
                  no existe cuando si esta. */}
              {numeros.length >= 500 && (
                <p className="border-b border-border/60 px-4 py-2 text-[12.5px] text-muted-foreground lg:px-6">
                  Se enseñan los 500 números con actividad más reciente. Si buscas uno concreto, fíltralo arriba.
                </p>
              )}
              <Tabla>
                <thead>
                  <tr>
                    <Th>Número</Th>
                    <Th>Quién</Th>
                    <Th numero>Mensajes</Th>
                    <Th>Desde</Th>
                    <Th>Hasta</Th>
                  </tr>
                </thead>
                <tbody>
                  {numeros.map((n) => (
                    <Fila key={`${n.telefono}-${String(n.es_grupo)}`}>
                      <Td>
                        <button
                          type="button"
                          onClick={() => {
                            setFiltros({ telefono: n.telefono });
                            setVista('mensajes');
                          }}
                          className="font-medium tabular-nums text-primary hover:underline"
                        >
                          {n.telefono}
                        </button>
                      </Td>
                      <Td>
                        <span className="inline-flex items-center gap-1.5">
                          {n.es_grupo && <UsersThree size={13} weight="bold" className="text-tenue" />}
                          {n.quien || <span className="text-tenue">—</span>}
                        </span>
                      </Td>
                      <Td numero className="font-medium">{n.mensajes}</Td>
                      <Td className="tabular-nums text-muted-foreground">{soloFecha(n.primero)}</Td>
                      <Td className="tabular-nums text-muted-foreground">{soloFecha(n.ultimo)}</Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            </>
          )}
        </div>
      ) : (
        <>
          <div data-recorrido="wa-banco-lista" className="border-b border-border bg-card">
            {cargando ? (
              <p className="py-10 text-center text-[13px] text-muted-foreground">Cargando…</p>
            ) : !filas.length ? (
              <EmptyState
                icon={TablaIcono}
                title="Ningún mensaje"
                description={hayFiltros ? 'Con estos filtros no sale ninguno.' : 'Todavía no ha entrado ni salido nada por WhatsApp.'}
              />
            ) : (
              <Tabla>
                <thead>
                  <tr>
                    <Th>Fecha</Th>
                    <Th>Número</Th>
                    <Th>Quién</Th>
                    <Th>Sentido</Th>
                    <Th>Tipo</Th>
                    <Th>Texto</Th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((m) => (
                    <Fila key={m.id} className="align-top">
                      <Td className="py-2.5 tabular-nums text-muted-foreground">{fecha(m.ts)}</Td>
                      <Td className="py-2.5 tabular-nums">{m.telefono}</Td>
                      <Td className="py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          {m.es_grupo && <UsersThree size={13} weight="bold" className="text-tenue" />}
                          {m.quien || <span className="text-tenue">—</span>}
                        </span>
                        {/* En un grupo hace falta saber quien lo dijo: sin
                            esto todos los mensajes salen iguales. */}
                        {m.participante_nombre && (
                          <span className="block text-xs text-muted-foreground">{m.participante_nombre}</span>
                        )}
                      </Td>
                      <Td className="py-2.5">
                        <span className={m.direccion === 'entrante' ? 'text-muted-foreground' : 'text-success'}>
                          {m.direccion === 'entrante' ? 'Recibido' : 'Enviado'}
                        </span>
                      </Td>
                      <Td className="py-2.5 text-muted-foreground">{TIPO_ES[m.tipo] || m.tipo}</Td>
                      <Td className="max-w-[420px] py-2.5">
                        <span className="block truncate" title={m.texto || undefined}>
                          {m.texto || <span className="text-tenue">—</span>}
                        </span>
                        {m.con_adjunto && (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Paperclip size={11} weight="bold" />
                            {m.nombre_archivo || 'archivo'}
                          </span>
                        )}
                      </Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            )}
          </div>

          {paginas > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-[13px] lg:px-6">
              <span className="tabular-nums text-muted-foreground">
                {total} mensajes · página {pagina} de {paginas}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
                  <ArrowLeft size={13} weight="bold" aria-hidden="true" /> Anterior
                </Button>
                <Button variant="ghost" size="sm" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)}>
                  Siguiente <ArrowRight size={13} weight="bold" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Pantalla>
  );
}
