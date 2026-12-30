import { useCallback, useEffect, useState } from 'react';
import { CalendarBlank, PaperPlaneTilt } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
import { fechaEscrita } from '@/shared/lib/horaMadrid';
import { fechaHora, mesEscrito } from '../api/facturasColaborador.api';
import { envioMesApi, type EmpresaDelEnvio, type EnvioDelMes as Envio, type PersonaDelEnvio } from '../api/envioMes.api';
import { Dialogo, errorDe } from './DialogosFacturas';

/**
 * El envío de los enlaces del mes: cuándo salen los de cada empresa, a quién le
 * llegan y «Enviar ahora». Sin tocar nada, salen el último día del mes a las 10:00.
 */

const ESTADO: Record<PersonaDelEnvio['estado'], { rotulo: string; clase: string }> = {
  pendiente: { rotulo: 'Lo recibirá', clase: 'bg-info-soft text-info-soft-foreground' },
  fuera: { rotulo: 'Este mes no', clase: 'bg-muted text-muted-foreground' },
  enviado: { rotulo: 'Enviado', clase: 'bg-success-soft text-success-soft-foreground' },
  subida: { rotulo: 'Factura subida', clase: 'bg-success-soft text-success-soft-foreground' },
};

type Confirmar = { empresa: EmpresaDelEnvio; persona: PersonaDelEnvio | null };

export default function EnvioDelMes({ empresa }: { empresa: number | null }) {
  const [datos, setDatos] = useState<Envio | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);

  const cargar = useCallback(async () => {
    try {
      setDatos((await envioMesApi.ver()).data);
      setFallo(null);
    } catch (err) { setFallo(errorDe(err)); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  /** Una acción cada vez; la respuesta trae la pantalla al día. */
  async function hacer(accion: () => Promise<Envio>, bien: string) {
    if (ocupado) return false;
    setOcupado(true);
    try {
      setDatos(await accion());
      toast({ title: bien });
      return true;
    } catch (err) {
      toast({ title: 'No se pudo hacer', description: errorDe(err), variant: 'destructive' });
      return false;
    } finally { setOcupado(false); }
  }

  async function enviar({ empresa: e, persona }: Confirmar) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const { data } = await envioMesApi.ahora(e.issuer_id, persona?.colaborador_id ?? null);
      setDatos(data.estado);
      const faltan = data.estado.empresas.find((x) => x.issuer_id === e.issuer_id)?.personas
        .filter((p) => p.estado === 'pendiente' && (!persona || p.colaborador_id === persona.colaborador_id)).length ?? 0;
      toast(faltan
        ? { title: `${data.mandados} enviados y ${faltan} sin salir`, description: 'Vuelve a pulsar «Enviar ahora»: solo se manda a quien falta.', variant: 'destructive' }
        : { title: data.mandados === 1 ? 'Enlace enviado' : `${data.mandados} enlaces enviados` });
    } catch (err) {
      toast({ title: 'No se pudo enviar', description: errorDe(err), variant: 'destructive' });
    } finally { setOcupado(false); setConfirmar(null); }
  }

  if (fallo || !datos) {
    return (
      <div className="bg-card border border-border rounded-lg">
        <EmptyState icon={PaperPlaneTilt} title={fallo ? 'No se pudo cargar el envío' : 'Cargando…'} description={fallo ?? undefined} />
      </div>
    );
  }

  const empresas = datos.empresas.filter((e) => !empresa || e.issuer_id === empresa);
  const mes = mesEscrito(datos.periodo);
  const aQuienes = confirmar
    ? (confirmar.persona ? [confirmar.persona] : confirmar.empresa.personas.filter((p) => p.estado === 'pendiente')) : [];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Enlaces de <strong className="text-foreground">{mes}</strong>. Salen solos en la fecha de cada empresa, en hora de Madrid.
      </p>
      {!datos.correos && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-foreground">
          Los correos de facturas están apagados en este entorno: aquí no sale ninguno.
        </p>
      )}
      {empresas.length === 0 && (
        <div className="bg-card border border-border rounded-lg">
          <EmptyState icon={PaperPlaneTilt} title="No hay nadie a quien enviar" description="Añade colaboradores en la pestaña «Colaboradores»." />
        </div>
      )}
      {empresas.map((e) => (
        <TarjetaEmpresa key={e.issuer_id} e={e} datos={datos} ocupado={ocupado}
          alCambiarFecha={(cuando) => hacer(async () => (await envioMesApi.fecha(e.issuer_id, cuando)).data, cuando ? 'Fecha guardada' : 'Vuelve a la fecha de siempre')}
          alDejarFuera={(p, fuera) => hacer(async () => (await envioMesApi.persona(e.issuer_id, p.colaborador_id, fuera)).data,
            fuera ? `${p.nombre} no lo recibe este mes` : `${p.nombre} lo recibirá`)}
          alEnviar={(persona) => setConfirmar({ empresa: e, persona })} />
      ))}

      {confirmar && (
        <Dialogo titulo="Enviar ahora" alCerrar={() => !ocupado && setConfirmar(null)}>
          <p className="text-sm">
            Se manda por correo el enlace de <strong>{mes}</strong> de {confirmar.empresa.razon_social} a{' '}
            {confirmar.persona ? <strong>{confirmar.persona.nombre}</strong> : <strong>{aQuienes.length} {aQuienes.length === 1 ? 'persona' : 'personas'}</strong>}:
          </p>
          <ul className="mt-2 max-h-56 overflow-y-auto rounded-md border border-border p-3 text-sm">
            {aQuienes.map((p) => <li key={p.colaborador_id}>{p.nombre} <span className="text-muted-foreground">{p.email}</span></li>)}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmar(null)} disabled={ocupado}>Cancelar</Button>
            <Button size="sm" onClick={() => enviar(confirmar)} disabled={ocupado}>{ocupado ? 'Enviando…' : 'Enviar'}</Button>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

function TarjetaEmpresa({ e, datos, ocupado, alCambiarFecha, alDejarFuera, alEnviar }: {
  e: EmpresaDelEnvio; datos: Envio; ocupado: boolean;
  alCambiarFecha: (cuando: string | null) => Promise<boolean>;
  alDejarFuera: (p: PersonaDelEnvio, fuera: boolean) => void;
  alEnviar: (p: PersonaDelEnvio | null) => void;
}) {
  const [cambiando, setCambiando] = useState(false);
  const [cuando, setCuando] = useState(e.campo);
  useEffect(() => { setCuando(e.campo); }, [e.campo]);

  const de = (estado: PersonaDelEnvio['estado']) => e.personas.filter((p) => p.estado === estado).length;
  const faltan = de('pendiente');
  const enviados = de('enviado') + de('subida');
  const fuera = de('fuera');
  const pasada = e.campo <= datos.ahora;
  const guardar = async (v: string | null) => { if (await alCambiarFecha(v)) setCambiando(false); };

  return (
    <section aria-label={e.razon_social} className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{e.razon_social}</h2>
          <p className="text-sm text-muted-foreground">
            {faltan === 0 ? 'No falta nadie por recibirlo' : pasada ? 'Salen en la próxima vuelta de la tarea' : <>Salen el <strong className="text-foreground">{fechaEscrita(e.campo)}</strong></>}
            {e.cambiada && e.cambiado_por && !pasada ? ` (lo puso ${e.cambiado_por})` : ''}
          </p>
          <p className="text-xs text-muted-foreground">
            {faltan} por enviar, {enviados} enviados{fuera ? `, ${fuera} fuera este mes` : ''}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setCambiando((v) => !v)} disabled={ocupado} aria-expanded={cambiando}>
            <CalendarBlank size={14} className="mr-1.5" /> Cambiar fecha
          </Button>
          <Button size="sm" onClick={() => alEnviar(null)} disabled={ocupado || faltan === 0 || !datos.correos}>
            <PaperPlaneTilt size={14} className="mr-1.5" /> Enviar ahora
          </Button>
        </div>
      </div>

      {cambiando && (
        <div className="flex flex-wrap items-end gap-2 border-b border-border bg-muted/30 px-4 py-3">
          <label className="block w-60">
            <span className="text-xs font-semibold text-muted-foreground">Día y hora (Madrid)</span>
            <input type="datetime-local" value={cuando} min={datos.ahora} max={datos.hasta} onChange={(x) => setCuando(x.target.value)} className={`mt-1 ${inputClass}`} />
          </label>
          <Button size="sm" onClick={() => guardar(cuando)} disabled={ocupado || !cuando || (e.cambiada && cuando === e.campo)}>Guardar fecha</Button>
          {e.cambiada && (
            <Button variant="outline" size="sm" onClick={() => guardar(null)} disabled={ocupado}>Como siempre: {fechaEscrita(datos.de_serie)}</Button>
          )}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-tabla">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2">Quién</th><th className="px-2 py-2">Correo</th><th className="px-2 py-2">Este mes</th><th className="px-4 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {e.personas.map((p) => (
              <tr key={p.colaborador_id} className={p.estado === 'fuera' ? 'text-muted-foreground' : ''}>
                <td className="px-4 py-2 font-medium">{p.nombre}</td>
                <td className="px-2 py-2 text-muted-foreground">{p.email}</td>
                <td className="px-2 py-2 whitespace-nowrap">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ESTADO[p.estado].clase}`}>{ESTADO[p.estado].rotulo}</span>
                  {p.enviado_at && <span className="ml-2 text-xs text-muted-foreground">{fechaHora(p.enviado_at)}</span>}
                </td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  {p.estado === 'pendiente' && (
                    <>
                      <button type="button" onClick={() => alEnviar(p)} disabled={ocupado || !datos.correos} aria-label={`Enviar ahora a ${p.nombre}`}
                        className="px-2 py-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50">Enviar ahora</button>
                      {!p.preparada && (
                        <button type="button" onClick={() => alDejarFuera(p, true)} disabled={ocupado} aria-label={`No enviar este mes a ${p.nombre}`}
                          className="px-2 py-1 text-xs font-semibold text-muted-foreground hover:underline disabled:opacity-50">Este mes no</button>
                      )}
                    </>
                  )}
                  {p.estado === 'fuera' && (
                    <button type="button" onClick={() => alDejarFuera(p, false)} disabled={ocupado} aria-label={`Volver a incluir a ${p.nombre}`}
                      className="px-2 py-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50">Volver a incluir</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
