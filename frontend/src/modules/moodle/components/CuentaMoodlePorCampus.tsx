import { useEffect, useState } from 'react';
import { Warning } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { formatDateTime } from '@/shared/lib/format';
import { inputClass } from '@/shared/lib/ui';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Casilla from '@/shared/components/ui/Casilla';
import { AVISO_EXCEPCION_ADMIN } from '@/modules/tutores/lib/adminDelSitio';
import { AVISO_SIN_CURSOS, textoDeCursos } from '@/modules/tutores/lib/cursosDelCampus';
import {
  buscarCuentaMoodle, buscarCuentasMoodle, desenlazarCuentaMoodle, enlazarCuentaMoodle, getCuentasMoodle, permitirResponderMoodle,
  type CampusCuentaMoodle, type CuentaMoodleEncontrada, type CuentasMoodleDeLaFicha, type EstadoCuentaMoodle,
} from '../api/cuentaMoodle.api';

/**
 * «Cuenta de Moodle por campus», en la ficha de una persona (CRM-ISEIE#882).
 *
 * Para quien use «Mi campus» (tutoras, redactoras, «Mi campus de administración»): en cada campus
 * con Moodle conectado, si su cuenta está enlazada, pendiente o sin cuenta, y cuál es. Cuando su
 * correo del CRM no es el de Moodle (por ejemplo, una cuenta de administración del sitio) se
 * busca (por correo, nombre o usuario) y se enlaza aquí, sin consola. Enlazar, desenlazar y dejar
 * que responda desde el CRM piden confirmación y quedan en el Registro.
 *
 * Solo con `users.edit`: quien monta la ficha lo decide y el servidor lo vuelve a mirar. Si la
 * persona no usa «Mi campus», o no hay campus con Moodle, la sección no sale.
 *
 * Buscar por nombre o por usuario, y «Que pueda responder y corregir desde el CRM», piden el
 * plugin 1.21.0 en el campus; con uno anterior, el servidor lo dice y se busca por correo.
 */

const ESTADO: Record<EstadoCuentaMoodle, { texto: string; clase: string }> = {
  enlazada: { texto: 'Enlazada', clase: 'bg-success-soft text-success-soft-foreground' },
  pendiente: { texto: 'Pendiente', clase: 'bg-warning-soft text-warning-soft-foreground' },
  sin_cuenta: { texto: 'Sin cuenta', clase: 'bg-muted text-muted-foreground' },
};

const mensajeDe = (err: unknown, porDefecto: string) => {
  const x = err as { data?: { error?: string }; message?: string };
  return x?.data?.error || x?.message || porDefecto;
};

/** La ficha de la persona, que el recorrido explica desde dentro: no la cierra. */
const FICHA = '[data-recorrido="ficha-usuario"]';

/** Lo que se está a punto de hacer, a la espera del «sí» del diálogo. */
type Pendiente =
  | { tipo: 'enlazar'; campus: CampusCuentaMoodle; cuenta: CuentaMoodleEncontrada; excepcion: boolean }
  | { tipo: 'desenlazar'; campus: CampusCuentaMoodle }
  | { tipo: 'responder'; campus: CampusCuentaMoodle; permitir: boolean };

const TITULO: Record<Pendiente['tipo'], string> = {
  enlazar: 'Enlazar la cuenta de Moodle',
  desenlazar: 'Desenlazar la cuenta de Moodle',
  responder: 'Responder y corregir desde el CRM',
};
const SI: Record<Pendiente['tipo'], string> = { enlazar: 'Sí, enlazar', desenlazar: 'Sí, desenlazar', responder: 'Sí, cambiar' };

/** Un correo entero: se busca como siempre, y vale con cualquier versión del plugin. */
const esCorreo = (t: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);

export default function CuentaMoodlePorCampus({ userId, nombre }: { userId: number; nombre?: string }) {
  const [datos, setDatos] = useState<CuentasMoodleDeLaFicha | null>(null);
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [haciendo, setHaciendo] = useState(false);
  const [buscandoEn, setBuscandoEn] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    getCuentasMoodle(userId)
      .then((d) => { if (vivo) setDatos(d); })
      // Sin acceso o sin Moodle: la sección no sale.
      .catch(() => { if (vivo) setDatos(null); });
    return () => { vivo = false; };
  }, [userId]);

  if (!datos?.aplica || datos.campus.length === 0) return null;
  const quien = nombre || 'esta persona';

  async function confirmar() {
    if (!pendiente) return;
    setHaciendo(true);
    try {
      if (pendiente.tipo === 'enlazar') {
        setDatos(await enlazarCuentaMoodle(userId, pendiente.campus.project_id, pendiente.cuenta.id, pendiente.excepcion));
        toast({
          title: 'Cuenta enlazada',
          description: `${pendiente.campus.campus}: ${pendiente.cuenta.nombre || 'cuenta'}${pendiente.excepcion ? ' (excepción: cuenta de administración del sitio)' : ''}`,
        });
        setBuscandoEn(null);
      } else if (pendiente.tipo === 'responder') {
        setDatos(await permitirResponderMoodle(userId, pendiente.campus.project_id, pendiente.permitir));
        toast({
          title: pendiente.permitir ? 'Ya puede responder desde el CRM' : 'Responderá desde Moodle',
          description: `${pendiente.campus.campus}: ${quien}.`,
        });
      } else {
        setDatos(await desenlazarCuentaMoodle(userId, pendiente.campus.project_id));
        toast({ title: 'Cuenta desenlazada', description: `${pendiente.campus.campus}: se volverá a buscar por su correo.` });
      }
      setPendiente(null);
    } catch (err) {
      toast({ title: 'No se pudo', description: mensajeDe(err, 'Inténtalo de nuevo.'), variant: 'destructive' });
      setPendiente(null);
    } finally {
      setHaciendo(false);
    }
  }

  const titulo = `cuenta-moodle-${userId}`;
  return (
    <section className="rounded-lg border border-border p-3" aria-labelledby={titulo} data-testid="cuenta-moodle-por-campus">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titulo} className="flex items-center gap-1.5 text-sm font-medium">
          Cuenta de Moodle por campus
        </h3>
        <VerRecorrido id="cuenta-moodle" compacto dentroDe={FICHA} />
      </div>
      <p className="mt-1 text-secundario text-muted-foreground">
        Si su correo del CRM no es el de su cuenta de Moodle, búscala por su nombre, su usuario o su correo de Moodle y enlázala aquí.
      </p>

      <ul className="mt-2 divide-y divide-border" data-recorrido="cuenta-moodle-estado">
        {datos.campus.map((c) => (
          <li key={c.project_id} className="py-2" data-testid={`campus-moodle-${c.project_id}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="min-w-0 break-words text-sm font-medium">{c.campus}</span>
              {/* #1394: enlazada, pero sin ningún curso como profesora. */}
              {c.sin_cursos ? (
                <span className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium bg-warning-soft text-warning-soft-foreground">
                  Sin cursos
                </span>
              ) : (
                <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${ESTADO[c.estado].clase}`}>
                  {ESTADO[c.estado].texto}
                </span>
              )}
            </div>

            {c.estado === 'enlazada' && (
              <p className="mt-1 min-w-0 break-words text-secundario" data-testid={`cuenta-enlazada-${c.project_id}`}>
                <span className="font-medium">{c.cuenta?.nombre || `Cuenta ${c.moodle_user_id}`}</span>
                {c.cuenta?.usuario && <span className="text-muted-foreground"> · usuario {c.cuenta.usuario}</span>}
                {c.cuenta?.suspendido && <span className="text-muted-foreground"> · suspendida</span>}
              </p>
            )}
            {c.estado === 'enlazada' && textoDeCursos(c) && (
              <p className="mt-1 text-secundario text-muted-foreground" data-testid={`cursos-${c.project_id}`}>{textoDeCursos(c)}</p>
            )}
            {c.sin_cursos && (
              <p className="mt-1 text-secundario text-warning-soft-foreground" data-testid={`sin-cursos-${c.project_id}`}>{AVISO_SIN_CURSOS}</p>
            )}
            {c.aviso && <p className="mt-1 text-secundario text-muted-foreground">{c.aviso}</p>}
            {c.admin_sitio_excepcion && (
              <p className="mt-1 text-secundario text-warning-soft-foreground" data-testid={`excepcion-${c.project_id}`}>
                Cuenta de administración del sitio, enlazada como excepción
                {c.admin_sitio_excepcion_por ? ` por ${c.admin_sitio_excepcion_por}` : ''}
                {c.admin_sitio_excepcion_at ? ` el ${formatDateTime(c.admin_sitio_excepcion_at)}` : ''}.
              </p>
            )}
            {c.admin_sitio_excepcion && c.gestionable && (
              <label className="mt-1.5 flex cursor-pointer items-start gap-2 text-secundario" data-testid={`responder-${c.project_id}`}>
                <input type="checkbox" role="switch" className="mt-0.5 shrink-0" checked={Boolean(c.admin_sitio_permitida)} disabled={haciendo}
                  onChange={(e) => setPendiente({ tipo: 'responder', campus: c, permitir: e.target.checked })} />
                <span className="min-w-0">
                  <span className="font-medium">Que pueda responder y corregir desde el CRM</span>
                  <span className="block text-muted-foreground">
                    {c.admin_sitio_permitida ? 'Solo en los cursos donde da clase.' : 'Ahora responde y corrige desde Moodle.'}
                  </span>
                </span>
              </label>
            )}
            {c.error && <p className="mt-1 text-secundario text-destructive">{c.error}</p>}

            {c.gestionable ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {buscandoEn !== c.project_id && (
                  <button type="button" onClick={() => setBuscandoEn(c.project_id)} data-recorrido="cuenta-moodle-buscar"
                    className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted">
                    Buscar cuenta
                  </button>
                )}
                {c.estado === 'enlazada' && (
                  <button type="button" onClick={() => setPendiente({ tipo: 'desenlazar', campus: c })} data-recorrido="cuenta-moodle-desenlazar"
                    className="h-8 rounded-md border border-border px-3 text-xs font-medium text-destructive hover:bg-muted">
                    Desenlazar
                  </button>
                )}
              </div>
            ) : (
              <p className="mt-1 text-secundario text-muted-foreground">Campus de otra empresa: solo se ve el estado.</p>
            )}

            {buscandoEn === c.project_id && (
              <BuscarCuenta userId={userId} campus={c} ocupado={haciendo}
                alCerrar={() => setBuscandoEn(null)}
                alEnlazar={(cuenta, excepcion) => setPendiente({ tipo: 'enlazar', campus: c, cuenta, excepcion })} />
            )}
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={pendiente !== null}
        tone={pendiente?.tipo === 'desenlazar' || (pendiente?.tipo === 'enlazar' && pendiente.excepcion) || (pendiente?.tipo === 'responder' && pendiente.permitir) ? 'warning' : 'default'}
        title={pendiente ? TITULO[pendiente.tipo] : ''}
        message={pendiente?.tipo === 'desenlazar' ? (
          <>
            Se olvidará la cuenta de Moodle de <strong>{quien}</strong> en {pendiente.campus.campus} y se volverá a buscar por su
            correo del CRM. Quedará en el Registro.
          </>
        ) : pendiente?.tipo === 'enlazar' ? (
          <>
            <strong>{quien}</strong> quedará enlazada en {pendiente.campus.campus} con la cuenta{' '}
            <strong>{pendiente.cuenta.nombre || 'sin nombre'}</strong> ({pendiente.cuenta.email || 'sin correo visible'}).
            {pendiente.excepcion && ' Es la cuenta de administración del sitio: se enlaza como excepción confirmada.'}
            {' '}Quedará en el Registro quién lo hizo y cuándo.
          </>
        ) : pendiente?.tipo === 'responder' ? (
          pendiente.permitir ? (
            <>
              Lo que <strong>{quien}</strong> responda y corrija en el CRM saldrá en {pendiente.campus.campus} con el nombre de la cuenta de
              administración del sitio, solo en los cursos donde da clase. Quedará en el Registro.
            </>
          ) : (
            <>
              <strong>{quien}</strong> dejará de responder y corregir desde el CRM en {pendiente.campus.campus}: lo hará desde Moodle.
              Quedará en el Registro.
            </>
          )
        ) : null}
        confirmLabel={pendiente ? SI[pendiente.tipo] : 'Sí'}
        loading={haciendo}
        onConfirm={confirmar}
        onCancel={() => setPendiente(null)}
      />
    </section>
  );
}

/** Buscar su cuenta por nombre, usuario o correo de Moodle; si es la de administración del sitio, el aviso y la casilla de la excepción. */
function BuscarCuenta({ userId, campus, ocupado, alCerrar, alEnlazar }: {
  userId: number; campus: CampusCuentaMoodle; ocupado: boolean; alCerrar: () => void;
  alEnlazar: (cuenta: CuentaMoodleEncontrada, excepcion: boolean) => void;
}) {
  const [q, setQ] = useState('');
  const [buscando, setBuscando] = useState(false);
  /** undefined = aún no se ha buscado; [] = no hay ninguna. */
  const [cuentas, setCuentas] = useState<CuentaMoodleEncontrada[] | undefined>(undefined);
  const [hayMas, setHayMas] = useState(false);
  const [cuentaAdmin, setCuentaAdmin] = useState<CuentaMoodleEncontrada | null>(null);
  const [confirmada, setConfirmada] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function buscar() {
    setBuscando(true); setError(null); setCuentas(undefined); setHayMas(false); setCuentaAdmin(null); setConfirmada(false);
    const texto = q.trim();
    try {
      if (esCorreo(texto)) {
        const una = await buscarCuentaMoodle(userId, campus.project_id, texto);
        setCuentas(una ? [una] : []);
      } else {
        const r = await buscarCuentasMoodle(userId, campus.project_id, texto);
        setCuentas(r.cuentas); setHayMas(r.hay_mas);
      }
    } catch (err) {
      const x = err as { data?: { code?: string; data?: { cuenta?: CuentaMoodleEncontrada } } };
      if (x?.data?.code === 'ADMIN_DEL_SITIO' && x.data.data?.cuenta) setCuentaAdmin(x.data.data.cuenta);
      else setError(mensajeDe(err, 'No se ha podido buscar.'));
    } finally { setBuscando(false); }
  }

  const sePuede = q.trim().length >= 3;
  const id = `buscar-moodle-${userId}-${campus.project_id}`;
  return (
    // Un <div>, no un <form>: va dentro del formulario de la ficha y un form anidado enviaría ese.
    <div className="mt-2 space-y-2 rounded-md border border-border bg-muted/30 p-2.5">
      <label htmlFor={id} className="block text-xs font-medium text-foreground">Su nombre, usuario o correo en el Moodle de {campus.campus}</label>
      <p className="text-xs text-muted-foreground">Solo vale la cuenta con la que da clase: profesora de algún curso de este campus.</p>
      <div className="flex gap-2">
        <input id={id} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" type="text"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!buscando && sePuede) void buscar(); } }}
          placeholder="Nombre, usuario o correo" className={`${inputClass} h-8 min-w-0 flex-1 text-xs`} />
        <button type="button" onClick={() => void buscar()} disabled={buscando || !sePuede}
          className="h-8 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted disabled:opacity-60">
          {buscando ? 'Buscando…' : 'Buscar'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {cuentas?.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {esCorreo(q.trim()) ? 'No hay ninguna cuenta con ese correo en este campus.' : 'Nadie que dé clase en este campus se llama así. Prueba con su correo de Moodle.'}
        </p>
      )}
      {!cuentaAdmin && cuentas?.map((cuenta) => (
        <div key={cuenta.id} data-testid={`cuenta-encontrada-${cuenta.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border bg-card px-2.5 py-2">
          <span className="min-w-0 break-words text-xs">
            <span className="font-medium text-foreground">{cuenta.nombre || 'Sin nombre'}</span>
            <span className="text-muted-foreground"> · {cuenta.email || 'sin correo visible'}{cuenta.usuario ? ` · usuario ${cuenta.usuario}` : ''}{cuenta.suspendido ? ' · suspendida' : ''}
              {cuenta.admin_del_sitio ? ' · administración del sitio' : ''}</span>
          </span>
          <button type="button" disabled={ocupado} onClick={() => (cuenta.admin_del_sitio ? setCuentaAdmin(cuenta) : alEnlazar(cuenta, false))}
            className="h-7 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
            Enlazar
          </button>
        </div>
      ))}
      {hayMas && !cuentaAdmin && <p className="text-xs text-muted-foreground">Hay más de diez: escribe también el apellido.</p>}
      {cuentaAdmin && (
        <div role="alert" data-testid="excepcion-admin" className="space-y-2 rounded border border-warning/40 bg-warning-soft px-2.5 py-2 text-xs text-warning-soft-foreground">
          <p className="flex items-start gap-1.5 font-semibold">
            <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden /> {AVISO_EXCEPCION_ADMIN}
          </p>
          <p>
            <span className="font-medium">{cuentaAdmin.nombre || 'Sin nombre'}</span> · {cuentaAdmin.email || 'sin correo visible'}.
            {' '}Las acciones saldrán con el nombre de esa cuenta: desde el CRM verá sus cursos, tareas y dudas, pero
            responderá y corregirá desde Moodle, salvo que después lo permitas aquí.
          </p>
          <Casilla marcada={confirmada} onCambiar={setConfirmada}
            etiqueta="Lo confirmo: da clase con esta cuenta y se enlaza como excepción." />
          <button type="button" disabled={ocupado || !confirmada} onClick={() => alEnlazar(cuentaAdmin, true)}
            className="h-7 rounded-md bg-warning px-3 text-xs font-semibold text-warning-foreground hover:bg-warning/90 disabled:opacity-60">
            Enlazar como excepción
          </button>
        </div>
      )}
      <button type="button" onClick={alCerrar} className="text-xs text-muted-foreground hover:text-foreground">Cancelar</button>
    </div>
  );
}
