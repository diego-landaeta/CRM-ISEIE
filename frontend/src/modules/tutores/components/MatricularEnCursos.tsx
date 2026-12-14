import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowSquareOut, CheckCircle, Warning, X } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { Button } from '@/shared/components/ui/button';
import Casilla from '@/shared/components/ui/Casilla';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import {
  cursosMoodleApi, type MatriculaHecha, type ResultadoDeCurso, type VistaPreviaMatricula,
} from '../api/cursosMoodle.api';

/*
  «Matricular en cursos» (CRM-ISEIE#1003, gemela de CRM#1395), desde «Cursos en Moodle» de la
  ficha del tutor, campus a campus. Tres pasos, y nada se escribe en Moodle hasta el último:

    1. elegir el rol (Profesor de serie; los que cuentan como tutora en ESTE campus) y los
       cursos del campus (los que ya tiene salen marcados como «Ya está» y no se eligen);
    2. vista previa: a quién, con qué rol y en qué cursos;
    3. el resultado curso a curso, con lo que no se pudo y «Reintentar los que faltan».

  Si al plugin del campus le falta la función de matricular, se dice arriba y no se deja seguir.
*/

const CAMPO = 'h-8 w-full rounded-[7px] border border-border bg-card px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const SIN_CONEXION = /failed to fetch|networkerror|load failed|fetch failed/i;
export const mensajeDe = (err: unknown, porDefecto: string) => {
  const x = err as { data?: { error?: string }; message?: string };
  if (x?.data?.error) return x.data.error;
  if (x?.message && SIN_CONEXION.test(x.message)) return 'No hay conexión con el servidor. Comprueba la red y vuelve a intentarlo.';
  return x?.message || porDefecto;
};

const quitarAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Un curso del resultado: lo que pasó, en texto y no solo en color. */
export function FilaResultado({ r }: { r: ResultadoDeCurso }) {
  const bien = r.resultado === 'matriculado' || r.resultado === 'quitado';
  const neutro = r.resultado === 'ya_estaba' || r.resultado === 'no_se_toca' || r.resultado === 'no_estaba';
  const texto: Record<ResultadoDeCurso['resultado'], string> = {
    matriculado: 'Matriculado', ya_estaba: 'Ya estaba', quitado: 'Quitado',
    no_se_toca: 'No se toca', no_estaba: 'Ya no estaba', error: 'Sin hacer',
  };
  return (
    <li className="space-y-0.5 py-2" data-testid={`resultado-${r.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 grow basis-40 break-words text-sm font-medium">{r.nombre}</span>
        <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium ${bien ? 'bg-success-soft text-success-soft-foreground'
          : neutro ? 'bg-muted text-muted-foreground' : 'bg-destructive-soft text-destructive-soft-foreground'}`}>
          {bien ? <CheckCircle size={12} weight="fill" aria-hidden /> : !neutro && <Warning size={12} weight="fill" aria-hidden />}
          {texto[r.resultado]}
        </span>
      </div>
      {(r.motivo || (r.resultado === 'error' && r.enlace)) && (
        <p className="text-xs text-muted-foreground break-words">
          {r.motivo}
          {r.enlace && r.resultado !== 'matriculado' && r.resultado !== 'quitado' && (
            <> {' '}
              <a href={r.enlace} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                Participantes en Moodle <ArrowSquareOut size={11} weight="bold" aria-hidden />
                <span className="sr-only">(se abre en otra pestaña)</span>
              </a>
            </>
          )}
        </p>
      )}
    </li>
  );
}

export default function MatricularEnCursos({ tutorId, tutorNombre, projectId, campus, onClose, onHecho }: {
  tutorId: number; tutorNombre: string; projectId: number; campus: string; onClose: () => void; onHecho: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const tituloId = useId();
  const [vista, setVista] = useState<VistaPreviaMatricula | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [rol, setRol] = useState('');
  const [buscar, setBuscar] = useState('');
  const [elegidos, setElegidos] = useState<number[]>([]);
  const [paso, setPaso] = useState<'elegir' | 'revisar' | 'hecho'>('elegir');
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  const [hecho, setHecho] = useState<MatriculaHecha | null>(null);
  useModalAccesible(ref, { onClose, bloqueado: enviando });

  async function cargar() {
    setErrorCarga(null);
    setVista(null);
    try {
      const r = await cursosMoodleApi.verMatricula(tutorId, projectId);
      if (!r.success || !r.data) throw new Error(r.error || 'No se han podido leer los cursos del campus.');
      setVista(r.data);
      setRol((x) => x || r.data!.rol_de_serie);
    } catch (err) {
      setErrorCarga(mensajeDe(err, 'No se han podido leer los cursos del campus.'));
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void cargar(); }, [tutorId, projectId]);

  const filtrados = useMemo(() => {
    const q = quitarAcentos(buscar.trim());
    return (vista?.cursos || []).filter((c) => !q || quitarAcentos(c.nombre).includes(q));
  }, [vista, buscar]);
  const max = vista?.max_cursos || 30;
  const rolNombre = vista?.roles.find((r) => r.rol === rol)?.nombre || rol;
  const nombreDe = (id: number) => vista?.cursos.find((c) => c.id === id)?.nombre || `Curso ${id}`;
  const bloqueo = vista?.aviso || vista?.error || vista?.falta || null;

  function alternar(id: number, si: boolean) {
    setElegidos((xs) => (si ? (xs.includes(id) || xs.length >= max ? xs : [...xs, id]) : xs.filter((x) => x !== id)));
  }

  async function matricular(ids: number[]) {
    setEnviando(true);
    setErrorEnvio(null);
    try {
      const r = await cursosMoodleApi.matricular(tutorId, projectId, rol, ids);
      if (!r.success || !r.data) throw new Error(r.error || 'No se ha podido matricular.');
      // Al reintentar, lo nuevo sustituye a lo de esos cursos y lo demás se queda.
      setHecho((antes) => {
        const nuevos = r.data!.resultados;
        const resto = (antes?.resultados || []).filter((x) => !ids.includes(x.id));
        const resultados = [...resto, ...nuevos];
        const n = (k: string) => resultados.filter((x) => x.resultado === k).length;
        return { ...r.data!, resultados, matriculados: n('matriculado'), ya_estaban: n('ya_estaba'), fallidos: n('error') };
      });
      setPaso('hecho');
      onHecho();
    } catch (err) {
      setErrorEnvio(mensajeDe(err, 'No se ha podido matricular.'));
    } finally { setEnviando(false); }
  }

  const fallidos = (hecho?.resultados || []).filter((x) => x.resultado === 'error').map((x) => x.id);

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-stretch sm:items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !enviando && onClose()} />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tituloId} data-testid="matricular-en-cursos"
          className="relative bg-card border border-border sm:rounded-lg shadow-2xl w-full sm:max-w-xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col">
          <div className="flex items-start justify-between gap-3 p-4 border-b border-border shrink-0">
            <div className="min-w-0">
              <h2 id={tituloId} className="font-semibold break-words">Matricular en cursos de {campus}</h2>
              <p className="text-xs text-muted-foreground break-words">{tutorNombre} · como profesor, en Moodle</p>
            </div>
            <button type="button" onClick={onClose} disabled={enviando} aria-label="Cerrar"
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground shrink-0">
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
            {!vista && !errorCarga && <p className="text-sm text-muted-foreground" role="status">Leyendo los cursos del campus…</p>}
            {errorCarga && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-destructive-soft p-3 text-sm text-destructive-soft-foreground">
                <span>{errorCarga}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>Reintentar</Button>
              </div>
            )}
            {vista && bloqueo && (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning-soft p-3 text-sm text-warning-soft-foreground">
                <span>{bloqueo}</span>
                {vista.error && <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>Reintentar</Button>}
              </div>
            )}

            {vista && !bloqueo && paso === 'elegir' && (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-medium">
                    <span>Rol en los cursos</span>
                    <select className={CAMPO} value={rol} onChange={(e) => setRol(e.target.value)} data-autofocus>
                      {vista.roles.map((r) => <option key={r.rol} value={r.rol}>{r.nombre}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>Buscar curso</span>
                    <input type="search" className={CAMPO} value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Nombre del curso" />
                  </label>
                </div>
                <p className="text-xs text-muted-foreground">
                  Solo salen los roles que cuentan como tutora en este campus (se eligen en Integraciones › Moodle). Como mucho {max} cursos de una vez.
                </p>
                {vista.cursos.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Este campus no tiene cursos.</p>
                ) : (
                  <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-md border border-border px-3" aria-label="Cursos del campus">
                    {filtrados.map((c) => (
                      <li key={c.id} className="py-1.5">
                        <Casilla
                          id={`curso-${projectId}-${c.id}`}
                          marcada={c.ya_esta || elegidos.includes(c.id)}
                          deshabilitada={c.ya_esta || (!elegidos.includes(c.id) && elegidos.length >= max)}
                          onCambiar={(si) => alternar(c.id, si)}
                          etiqueta={<span className="break-words text-sm">{c.nombre}{!c.visible && <span className="text-xs text-muted-foreground"> (oculto a los alumnos)</span>}</span>}
                          descripcion={c.ya_esta ? 'Ya está matriculado en este curso.' : undefined}
                        />
                      </li>
                    ))}
                    {filtrados.length === 0 && <li className="py-3 text-sm text-muted-foreground">Ningún curso con ese nombre.</li>}
                  </ul>
                )}
              </>
            )}

            {vista && !bloqueo && paso === 'revisar' && (
              <div className="space-y-2 text-sm" data-testid="vista-previa-matricula">
                <p>
                  Se matriculará a <strong>{tutorNombre}</strong> como <strong>{rolNombre}</strong> en{' '}
                  {elegidos.length === 1 ? 'este curso' : `estos ${elegidos.length} cursos`} de {campus}:
                </p>
                <ul className="list-disc space-y-0.5 pl-5">
                  {elegidos.map((id) => <li key={id} className="break-words">{nombreDe(id)}</li>)}
                </ul>
                <p className="text-xs text-muted-foreground">
                  Verá a los alumnos de esos cursos. Su cuenta de Moodle no cambia. Queda anotado en el Registro y, si lo retiras, se le podrá quitar desde aquí.
                </p>
              </div>
            )}

            {paso === 'hecho' && hecho && (
              <div className="space-y-2" data-testid="resultado-matricula">
                <p className="text-sm" role="status">
                  {hecho.matriculados === 1 ? 'Matriculado en 1 curso' : `Matriculado en ${hecho.matriculados} cursos`}
                  {hecho.ya_estaban > 0 && ` · en ${hecho.ya_estaban} ya estaba`}
                  {hecho.fallidos > 0 && ` · ${hecho.fallidos} sin hacer`}.
                </p>
                <ul className="divide-y divide-border rounded-md border border-border px-3">
                  {hecho.resultados.map((r) => <FilaResultado key={r.id} r={r} />)}
                </ul>
              </div>
            )}

            {errorEnvio && <p role="alert" className="rounded-md bg-destructive-soft p-3 text-sm text-destructive-soft-foreground">{errorEnvio}</p>}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border p-4 shrink-0">
            {paso === 'elegir' && (
              <>
                <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
                <Button type="button" disabled={!vista || Boolean(bloqueo) || elegidos.length === 0 || !rol} onClick={() => setPaso('revisar')}>
                  {elegidos.length ? `Ver vista previa (${elegidos.length})` : 'Elige algún curso'}
                </Button>
              </>
            )}
            {paso === 'revisar' && (
              <>
                <Button type="button" variant="outline" disabled={enviando} onClick={() => setPaso('elegir')}>Volver</Button>
                <Button type="button" disabled={enviando} onClick={() => void matricular(elegidos)}>
                  {enviando ? 'Matriculando…' : `Matricular en ${elegidos.length === 1 ? '1 curso' : `${elegidos.length} cursos`}`}
                </Button>
              </>
            )}
            {paso === 'hecho' && (
              <>
                {fallidos.length > 0 && (
                  <Button type="button" variant="outline" disabled={enviando} onClick={() => void matricular(fallidos)}>
                    {enviando ? 'Reintentando…' : `Reintentar los que faltan (${fallidos.length})`}
                  </Button>
                )}
                <Button type="button" onClick={onClose} disabled={enviando}>Cerrar</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
