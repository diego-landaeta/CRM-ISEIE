import { useState } from 'react';
import { ArrowCounterClockwise, WarningCircle } from '@phosphor-icons/react';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { Seccion } from '@/shared/components/ui/Seccion';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { tareasProgramadasApi, type Modulo, type OrigenModulo } from '../api/tareasProgramadas.api';
import { Button } from '@/shared/components/ui/button';

/**
 * Los módulos (#1276, segunda parte): cada uno con su interruptor, una frase
 * de qué hace, de dónde sale lo que se usa y si necesita otro encendido.
 *
 * Lo que se cambia aquí vale en la siguiente petición o vuelta, sin reiniciar:
 * el servidor mira el interruptor cada vez. Cada cambio se confirma antes,
 * porque varios mueven dinero o escriben a alumnos, y queda en el Registro.
 */

const ORIGEN: Record<OrigenModulo, string> = {
  pantalla: 'del CRM',
  servidor: 'fijado en el servidor',
  pruebas: 'servidor de pruebas',
  serie: 'de serie',
};

/** «03/12/2026, 18:40»: desde cuándo está así (CRM#1252). */
function cuando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function deDonde(m: Modulo): string {
  if (m.origen === 'pantalla') return `Puesto aquí${m.cambiado_por ? ` por ${m.cambiado_por}` : ''}${m.cambiado_at ? ` el ${cuando(m.cambiado_at)}` : ''}.`;
  if (m.origen === 'servidor') return `Fijado en el servidor: ${m.variable} en el .env.`;
  if (m.origen === 'pruebas') return 'Encendido porque este es un servidor de pruebas (local o /staging). En producción, apagado hasta aprobarlo.';
  if (m.tipo === 'pruebas') return 'Apagado en producción hasta aprobarlo.';
  return m.de_serie ? 'Encendido de serie: nadie lo ha apagado.' : 'Apagado de serie: nadie lo ha encendido.';
}

interface Pendiente { m: Modulo; encendido: boolean | null }

function frasePendiente({ m, encendido }: Pendiente): string {
  if (encendido === null) return `«${m.titulo}» volverá a hacer lo que diga el servidor (${m.variable} en el .env) o lo de siempre.`;
  return `${encendido ? 'Se enciende' : 'Se apaga'} «${m.titulo}» en este servidor, al momento y sin reiniciar. ${m.frase}`;
}

/** La primera frase, a la vista; el resto, dentro de «Detalle». */
function primeraFrase(t: string): [string, string] {
  const corte = t.search(/[.:] (?=[\p{Lu}a-z])/u);
  if (corte < 0 || t.length < 110) return [t, ''];
  return [t.slice(0, corte) + '.', t.slice(corte + 2).replace(/^./, (c) => c.toUpperCase())];
}

export default function ModulosSeccion({ modulos, grupos, puedeCambiar, onCambio }: {
  modulos: Modulo[];
  grupos: Record<string, string>;
  puedeCambiar: boolean;
  onCambio: (m: Modulo) => void;
}) {
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [guardando, setGuardando] = useState(false);
  const porClave = new Map(modulos.map((m) => [m.clave, m]));
  // Un módulo con su permiso propio (CRM#1252, el freno de correos a tutores)
  // se cambia con ese, no con el general.
  const { can } = usePermission();
  const puedeEste = (m: Modulo) => (m.permiso ? can(m.permiso) : puedeCambiar);

  async function confirmar() {
    if (!pendiente) return;
    setGuardando(true);
    try {
      const r = await tareasProgramadasApi.cambiarModulo(pendiente.m.clave, pendiente.encendido);
      if (!r.success) throw new Error((r as { error?: string }).error || 'No se pudo guardar');
      onCambio(r.data.modulo);
      toast({
        title: pendiente.encendido === null ? 'Devuelto al servidor' : pendiente.encendido ? 'Módulo encendido' : 'Módulo apagado',
        description: r.data.modulo.titulo,
      });
      setPendiente(null);
    } catch (e) {
      toast({ title: 'No se pudo cambiar', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const claves = Object.keys(grupos).filter((g) => modulos.some((m) => m.grupo === g));

  // Rediseño CRM#1441: una sección de borde a borde; cada grupo, su rótulo y sus filas.
  return (
    <Seccion titulo="Módulos" sinRelleno>
      {claves.map((g) => (
        <div key={g} className="border-t border-border/60 first:border-t-0" data-grupo={g}>
          <p className="px-4 pt-3 text-xs font-medium text-tenue lg:px-6">{grupos[g]}</p>
          <ul>
            {modulos.filter((m) => m.grupo === g).map((m) => {
              const falta = m.requiere ? porClave.get(m.requiere.clave) : null;
              const faltaApagado = !!falta && !falta.encendido;
              return (
                <li key={m.clave} className="border-b border-border/60 px-4 py-3 last:border-b-0 lg:px-6" data-modulo={m.clave}>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-[220px] max-w-3xl flex-1">
                      <p className="text-sm font-medium">{m.titulo}</p>
                      <p className="text-xs text-muted-foreground">{primeraFrase(m.frase)[0]}</p>
                      {faltaApagado && m.en_pantalla !== false && (
                        <p className="mt-0.5 flex items-start gap-1 text-xs text-warning-soft-foreground">
                          <WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> Necesita «{falta.titulo}», que está apagado: mientras tanto no hace nada.
                        </p>
                      )}
                      {m.permiso && !can(m.permiso) && (
                        <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground" data-testid={`falta-permiso-${m.clave}`}>
                          <WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> Para cambiarlo hace falta el permiso «{m.permiso_nombre || m.permiso}», de serie solo del super admin.
                        </p>
                      )}
                      {m.solo_apagar && !m.encendido && (
                        <p className="mt-0.5 flex items-start gap-1 text-xs text-muted-foreground" data-testid={`solo-apagar-${m.clave}`}>
                          <WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> En producción se enciende desplegando {m.variable}=1, cuando Diego lo apruebe. Desde aquí solo se apaga.
                        </p>
                      )}
                      {/* Lo largo, plegado: con todo abierto la lista era una pared de texto. */}
                      <details className="mt-0.5 text-xs text-muted-foreground">
                        <summary className="w-fit cursor-pointer text-tenue hover:text-foreground">Detalle</summary>
                        {primeraFrase(m.frase)[1] && <p className="mt-0.5">{primeraFrase(m.frase)[1]}</p>}
                        <p className="mt-0.5" data-testid={`origen-${m.clave}`}>{deDonde(m)}</p>
                        {m.pantallas_al_compilar && (
                          <p className="mt-0.5 flex items-start gap-1 text-xs text-warning-soft-foreground" data-testid={`al-compilar-${m.clave}`}>
                            <WarningCircle size={12} weight="fill" className="mt-0.5 flex-shrink-0" /> Sus pantallas las decide el frontal al compilar (hasta la CRM#1278): encenderlo aquí no las hace aparecer, y apagarlo las deja en «no encontrado».
                          </p>
                        )}
                      </details>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs">
                      <span title={m.origen === 'servidor' ? `${m.variable} en el .env` : undefined}
                        className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium ${m.origen === 'pantalla' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                        {ORIGEN[m.origen]}
                      </span>
                      <span className="font-medium">{m.encendido ? 'Encendido' : 'Apagado'}</span>
                      <input type="checkbox" role="switch" aria-label={`${m.titulo}: encendido`} checked={m.encendido}
                        disabled={!puedeEste(m) || guardando || (!!m.solo_apagar && !m.encendido)}
                        onChange={(e) => setPendiente({ m, encendido: e.target.checked })} />
                      {m.origen === 'pantalla' && puedeEste(m) && (
                        <Button type="button" onClick={() => setPendiente({ m, encendido: null })}
                          title="Que vuelva a mandar el servidor" aria-label={`${m.titulo}: que vuelva a mandar el servidor`}
                          variant="ghost" size="icon" className="h-7 w-7"><ArrowCounterClockwise size={12} /></Button>
                      )}
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <ConfirmDialog
        open={!!pendiente}
        title={pendiente ? (pendiente.encendido === null ? 'Devolverlo al servidor' : pendiente.encendido ? 'Encender el módulo' : 'Apagar el módulo') : ''}
        message={pendiente ? frasePendiente(pendiente) : ''}
        tone="warning"
        confirmLabel={pendiente?.encendido === null ? 'Devolver' : pendiente?.encendido ? 'Encender' : 'Apagar'}
        loading={guardando}
        onConfirm={confirmar}
        onCancel={() => setPendiente(null)}
      />
    </Seccion>
  );
}
