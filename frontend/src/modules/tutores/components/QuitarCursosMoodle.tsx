import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowSquareOut, X } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { Button } from '@/shared/components/ui/button';
import Casilla from '@/shared/components/ui/Casilla';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import {
  cursosMoodleApi, type CampusConCursos, type QuitarHecho, type VistaPreviaQuitar,
} from '../api/cursosMoodle.api';
import { FilaResultado, mensajeDe } from './MatricularEnCursos';

/*
  «Quitarle los cursos en Moodle» (CRM-ISEIE#1017, gemela de CRM#1425), para un tutor retirado:
  se ofrece al retirarlo y desde «Cursos en Moodle» de su ficha mientras esté retirado.

  Campus a campus, la vista previa dice qué se le quitaría (los cursos donde lo matriculó el
  CRM o que son de sus formaciones, y solo si allí no es también alumno) y qué no se toca, con
  el porqué. Se puede desmarcar cualquiera. Nunca se borra su cuenta de Moodle.

  Un campus que no contesta lo dice y se reintenta solo ese; lo que no se pudo quitar sale
  como «Sin hacer», con «Reintentar los que faltan». Nada queda a medias sin decirlo.
*/

type Lectura = { vista: VistaPreviaQuitar | null; error: string | null; cargando: boolean };

export default function QuitarCursosMoodle({ tutorId, tutorNombre, onClose, onHecho }: {
  tutorId: number; tutorNombre: string; onClose: () => void; onHecho?: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const tituloId = useId();
  const [campus, setCampus] = useState<CampusConCursos[] | null>(null);
  const [errorCampus, setErrorCampus] = useState<string | null>(null);
  const [lecturas, setLecturas] = useState<Record<number, Lectura>>({});
  const [elegidos, setElegidos] = useState<Record<number, number[]>>({});
  const [hechos, setHechos] = useState<Record<number, QuitarHecho>>({});
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null);
  useModalAccesible(ref, { onClose, bloqueado: enviando });

  const leer = useCallback(async (pid: number) => {
    setLecturas((x) => ({ ...x, [pid]: { vista: x[pid]?.vista || null, error: null, cargando: true } }));
    try {
      const r = await cursosMoodleApi.verQuitar(tutorId, pid);
      if (!r.success || !r.data) throw new Error(r.error || 'No se ha podido leer este campus.');
      const vista = r.data;
      setLecturas((x) => ({ ...x, [pid]: { vista, error: null, cargando: false } }));
      // De serie, marcados todos los que se pueden quitar.
      setElegidos((x) => ({ ...x, [pid]: vista.cursos.filter((c) => c.estado === 'se_quita').map((c) => c.id) }));
    } catch (err) {
      setLecturas((x) => ({ ...x, [pid]: { vista: null, error: mensajeDe(err, 'No se ha podido leer este campus.'), cargando: false } }));
    }
  }, [tutorId]);

  useEffect(() => {
    let vivo = true;
    cursosMoodleApi.campus(tutorId)
      .then((r) => {
        if (!vivo) return;
        const lista = (r.success && Array.isArray(r.data?.campus) ? r.data.campus : []).filter((c) => c.campus_conectado && c.con_cuenta);
        setCampus(lista);
        // De uno en uno no hace falta: el servidor ya frena las llamadas a cada campus.
        lista.forEach((c) => { void leer(c.project_id); });
      })
      .catch((err) => { if (vivo) setErrorCampus(mensajeDe(err, 'No se han podido leer sus campus.')); });
    return () => { vivo = false; };
  }, [tutorId, leer]);

  const totalElegidos = Object.values(elegidos).reduce((n, xs) => n + xs.length, 0);
  const fallidosDe = (pid: number) => (hechos[pid]?.resultados || []).filter((x) => x.resultado === 'error').map((x) => x.id);
  const totalFallidos = (campus || []).reduce((n, c) => n + fallidosDe(c.project_id).length, 0);
  const algoHecho = Object.keys(hechos).length > 0;

  function alternar(pid: number, id: number, si: boolean) {
    setElegidos((x) => {
      const xs = x[pid] || [];
      return { ...x, [pid]: si ? (xs.includes(id) ? xs : [...xs, id]) : xs.filter((k) => k !== id) };
    });
  }

  /** Quita en cada campus lo elegido (o, al reintentar, lo que falló). Un campus que falla no para los demás. */
  async function quitar(porCampus: Record<number, number[]>) {
    setEnviando(true);
    setErrorEnvio(null);
    const errores: string[] = [];
    for (const [pidTexto, ids] of Object.entries(porCampus)) {
      const pid = Number(pidTexto);
      if (!ids.length) continue;
      try {
        const r = await cursosMoodleApi.quitar(tutorId, pid, ids);
        if (!r.success || !r.data) throw new Error(r.error || 'No se ha podido quitar.');
        const nuevo = r.data;
        setHechos((x) => {
          const resto = (x[pid]?.resultados || []).filter((k) => !ids.includes(k.id));
          const resultados = [...resto, ...nuevo.resultados];
          const n = (k: string) => resultados.filter((y) => y.resultado === k).length;
          return { ...x, [pid]: { ...nuevo, resultados, quitados: n('quitado'), no_se_tocan: n('no_se_toca') + n('no_estaba'), fallidos: n('error') } };
        });
      } catch (err) {
        const nombre = campus?.find((c) => c.project_id === pid)?.campus || `campus ${pid}`;
        errores.push(`${nombre}: ${mensajeDe(err, 'No se ha podido quitar.')}`);
        // Lo de ese campus queda como «sin hacer», para reintentarlo.
        setHechos((x) => ({
          ...x,
          [pid]: {
            project_id: pid, campus: nombre, quitados: 0, no_se_tocan: 0, fallidos: ids.length,
            resultados: ids.map((id) => ({
              id, nombre: lecturas[pid]?.vista?.cursos.find((c) => c.id === id)?.nombre || `Curso ${id}`,
              enlace: lecturas[pid]?.vista?.cursos.find((c) => c.id === id)?.enlace || null, resultado: 'error' as const, motivo: mensajeDe(err, 'No se ha podido quitar.'),
            })),
          },
        }));
      }
    }
    if (errores.length) setErrorEnvio(errores.join(' · '));
    setEnviando(false);
    onHecho?.();
  }

  function reintentarFallidos() {
    const porCampus: Record<number, number[]> = {};
    for (const c of campus || []) porCampus[c.project_id] = fallidosDe(c.project_id);
    void quitar(porCampus);
  }

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-stretch sm:items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={() => !enviando && onClose()} />
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={tituloId} data-testid="quitar-cursos-moodle"
          className="relative bg-card border border-border sm:rounded-lg shadow-2xl w-full sm:max-w-xl h-full sm:h-auto sm:max-h-[90vh] flex flex-col">
          <div className="flex items-start justify-between gap-3 p-4 border-b border-border shrink-0">
            <div className="min-w-0">
              <h2 id={tituloId} className="font-semibold break-words">Quitarle los cursos en Moodle</h2>
              <p className="text-xs text-muted-foreground break-words">
                {tutorNombre} · solo la matrícula de profesor; su cuenta de Moodle no se borra.
              </p>
            </div>
            <button type="button" onClick={onClose} disabled={enviando} aria-label="Cerrar"
              className="p-1.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground shrink-0">
              <X size={16} weight="bold" />
            </button>
          </div>

          <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
            {!campus && !errorCampus && <p className="text-sm text-muted-foreground" role="status">Leyendo sus campus…</p>}
            {errorCampus && <p role="alert" className="rounded-md bg-destructive-soft p-3 text-sm text-destructive-soft-foreground">{errorCampus}</p>}
            {campus && campus.length === 0 && (
              <p className="text-sm text-muted-foreground">No tiene ningún campus con Moodle conectado y cuenta vinculada: no hay nada que quitar desde aquí.</p>
            )}
            <p className="text-xs text-muted-foreground">
              Solo se le quita donde lo matriculó el CRM o en los cursos de sus formaciones, y nunca donde además es alumno. Queda anotado en el Registro.
            </p>

            {(campus || []).map((c) => {
              const l = lecturas[c.project_id];
              const v = l?.vista;
              const hecho = hechos[c.project_id];
              const marcados = elegidos[c.project_id] || [];
              const titulo = `quitar-${tutorId}-${c.project_id}`;
              return (
                <section key={c.project_id} className="rounded-md border border-border p-3" aria-labelledby={titulo} data-testid={`quitar-campus-${c.project_id}`}>
                  <h3 id={titulo} className="text-sm font-semibold break-words">{c.campus}</h3>
                  {(!l || l.cargando) && !v && <p className="mt-1 text-xs text-muted-foreground" role="status">Leyendo sus cursos…</p>}
                  {(l?.error || v?.error) && (
                    <div role="alert" className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                      <span>{l?.error || v?.error}</span>
                      <Button type="button" variant="outline" size="sm" disabled={l?.cargando} onClick={() => void leer(c.project_id)}>
                        {l?.cargando ? 'Leyendo…' : 'Reintentar'}
                      </Button>
                    </div>
                  )}
                  {v?.aviso && <p className="mt-1 text-xs text-muted-foreground">{v.aviso}</p>}
                  {v?.falta && <p role="alert" className="mt-1 text-xs text-warning-soft-foreground">{v.falta}</p>}

                  {hecho ? (
                    <ul className="mt-1 divide-y divide-border">
                      {hecho.resultados.map((r) => <FilaResultado key={r.id} r={r} />)}
                    </ul>
                  ) : v && !v.error && !v.aviso && (
                    v.cursos.length === 0 ? (
                      <p className="mt-1 text-xs text-muted-foreground">No está matriculado en ningún curso de este campus.</p>
                    ) : (
                      <ul className="mt-1 divide-y divide-border">
                        {v.cursos.map((k) => (
                          <li key={k.id} className="py-1.5" data-testid={`quitar-curso-${k.id}`}>
                            {k.estado === 'se_quita' && !v.falta ? (
                              <Casilla
                                id={`quitar-${c.project_id}-${k.id}`}
                                marcada={marcados.includes(k.id)}
                                onCambiar={(si) => alternar(c.project_id, k.id, si)}
                                deshabilitada={enviando}
                                etiqueta={<span className="break-words text-sm">{k.nombre}</span>}
                                descripcion={[
                                  k.roles?.length ? `Rol: ${k.roles.join(', ')}` : null,
                                  k.por.includes('crm') ? 'lo matriculó el CRM' : null,
                                  k.formaciones ? `de su formación ${k.formaciones}` : null,
                                ].filter(Boolean).join(' · ')}
                              />
                            ) : (
                              <div className="pl-6">
                                <p className="break-words text-sm">{k.nombre} <span className="text-xs text-muted-foreground">· {k.estado === 'sin_leer' ? 'sin leer' : 'no se toca'}</span></p>
                                <p className="text-xs text-muted-foreground break-words">
                                  {k.motivo}
                                  {k.enlace && (
                                    <> {' '}
                                      <a href={k.enlace} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                                        Participantes en Moodle <ArrowSquareOut size={11} weight="bold" aria-hidden />
                                        <span className="sr-only">(se abre en otra pestaña)</span>
                                      </a>
                                    </>
                                  )}
                                </p>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    )
                  )}
                </section>
              );
            })}

            {errorEnvio && <p role="alert" className="rounded-md bg-destructive-soft p-3 text-sm text-destructive-soft-foreground">{errorEnvio}</p>}
            {algoHecho && totalFallidos > 0 && (
              <p role="status" className="text-sm text-destructive">
                {totalFallidos === 1 ? 'Falta 1 curso por quitar' : `Faltan ${totalFallidos} cursos por quitar`}: no se han podido hacer ahora. Puedes reintentarlo o hacerlo a mano en Moodle.
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border p-4 shrink-0">
            {!algoHecho ? (
              <>
                <Button type="button" variant="outline" disabled={enviando} onClick={onClose}>Ahora no</Button>
                <Button type="button" variant="destructive" disabled={enviando || totalElegidos === 0} onClick={() => void quitar(elegidos)}>
                  {enviando ? 'Quitando…' : totalElegidos ? `Quitar en ${totalElegidos === 1 ? '1 curso' : `${totalElegidos} cursos`}` : 'Nada que quitar'}
                </Button>
              </>
            ) : (
              <>
                {totalFallidos > 0 && (
                  <Button type="button" variant="outline" disabled={enviando} onClick={reintentarFallidos}>
                    {enviando ? 'Reintentando…' : `Reintentar los que faltan (${totalFallidos})`}
                  </Button>
                )}
                <Button type="button" disabled={enviando} onClick={onClose}>Cerrar</Button>
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
