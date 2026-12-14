import { useCallback, useEffect, useState } from 'react';
import { BellRinging, Warning } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import Casilla from '@/shared/components/ui/Casilla';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/hooks/useToast';
import { consultasApi, type AjustesAvisoInactivos, type TutorInactivo } from '../api/consultas.api';
import { mensajeDeError, fechaCorta } from './ConsultasNav';

/*
  El aviso de tutores inactivos (CRM-ISEIE#1019, gemela de CRM#1427), en Consultas › Tutores.

  Quien lo recibe (`consultas.aviso_inactivos`) ve cómo está y a quién se avisa ahora en el
  ámbito elegido arriba. Quien puede cambiarlo (`consultas.aviso_inactivos_ajustes`; de serie,
  el super admin) pone los días aquí: nada de `.env`. Vale para todos los campus.
*/

type Ambito = { projectId: number | null; issuerId: number | null };
type Form = { activo: boolean; dias_sin_entrar: string; dias_entre_avisos: string; correo: boolean };

const campo = 'h-8 w-20 rounded-[7px] border border-border bg-card px-2 text-[13px] tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const aForm = (a: AjustesAvisoInactivos): Form => ({
  activo: a.activo, dias_sin_entrar: String(a.dias_sin_entrar), dias_entre_avisos: String(a.dias_entre_avisos), correo: a.correo,
});
const porQue = (t: TutorInactivo) => [
  t.dias_sin_entrar != null ? `${plural(t.dias_sin_entrar, 'día', 'días')} sin entrar` : null,
  t.consultas_fuera_de_plazo ? plural(t.consultas_fuera_de_plazo, 'consulta fuera de plazo', 'consultas fuera de plazo') : null,
].filter(Boolean).join(', ');
const diasValidos =(v: string) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 60;

export default function AvisoTutoresInactivos({ ambito, alCambiar }: { ambito: Ambito; alCambiar?: (a: AjustesAvisoInactivos) => void }) {
  const [ajustes, setAjustes] = useState<AjustesAvisoInactivos | null>(null);
  const [tutores, setTutores] = useState<TutorInactivo[]>([]);
  const [puedeCambiar, setPuedeCambiar] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await consultasApi.avisoInactivos(ambito);
      if (!r.success || !r.data?.ajustes) throw new Error('Respuesta sin ajustes');
      setAjustes(r.data.ajustes); setTutores(r.data.tutores || []); setPuedeCambiar(Boolean(r.data.puedeCambiar));
      setForm(aForm(r.data.ajustes)); setError(null);
    } catch (e) { setError(mensajeDeError(e)); }
  }, [ambito]);
  useEffect(() => { cargar(); }, [cargar]);

  if (error && !ajustes) {
    return (
      <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive-soft px-4 py-3 text-secundario text-foreground dark:bg-destructive/15">
        No se ha podido leer el aviso de tutores inactivos: {error}
      </p>
    );
  }
  if (!ajustes || !form) return <div className="h-24 animate-pulse rounded-lg bg-muted" aria-busy="true" aria-label="Leyendo el aviso de tutores inactivos" />;

  const cambiado = JSON.stringify(form) !== JSON.stringify(aForm(ajustes));
  const fallo = !diasValidos(form.dias_sin_entrar) ? 'Días sin entrar: un número entre 1 y 60.'
    : !diasValidos(form.dias_entre_avisos) ? 'Repetir como mucho cada: un número entre 1 y 60.' : null;

  const guardar = async () => {
    if (fallo) return;
    setGuardando(true);
    try {
      const r = await consultasApi.guardarAvisoInactivos({
        activo: form.activo, dias_sin_entrar: Number(form.dias_sin_entrar), dias_entre_avisos: Number(form.dias_entre_avisos), correo: form.correo,
      });
      if (!r.success || !r.data) throw new Error('No se ha guardado');
      setAjustes(r.data); setForm(aForm(r.data)); alCambiar?.(r.data);
      toast({ title: 'Aviso de tutores inactivos guardado' });
      cargar();
    } catch (e) {
      toast({ title: 'No se ha podido guardar el aviso', description: mensajeDeError(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  };

  return (
    <section aria-labelledby="aviso-inactivos-titulo" data-recorrido="consultas-tutores-aviso-inactivos" className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <BellRinging size={16} className="text-muted-foreground" aria-hidden />
        <h2 id="aviso-inactivos-titulo" className="text-normal font-semibold text-foreground">Aviso de tutores inactivos</h2>
        <span className={cn('inline-flex rounded px-1.5 py-0.5 text-xs font-semibold',
          ajustes.activo && !ajustes.sinMigracion ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-muted-foreground')}>
          {ajustes.activo && !ajustes.sinMigracion ? 'Encendido' : 'Apagado'}
        </span>
      </div>
      <p className="text-secundario text-muted-foreground">
        Avisa en la campana a administración y a quien supervisa tutores cuando un tutor lleva{' '}
        <strong className="font-semibold text-foreground">{plural(ajustes.dias_sin_entrar, 'día', 'días')}</strong> sin entrar en Moodle o tiene
        consultas fuera de plazo. Como mucho un aviso por tutor cada {plural(ajustes.dias_entre_avisos, 'día', 'días')}; se retira solo
        cuando entra o responde. {ajustes.correo ? 'También sale por correo.' : 'Solo en la campana, sin correo.'}
      </p>

      {ajustes.sinMigracion ? (
        <p className="flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
          <Warning size={14} weight="fill" className="mt-0.5 shrink-0" aria-hidden />
          Falta aplicar en la base la migración 385: hasta entonces no sale ningún aviso.
        </p>
      ) : (
        <p className="text-secundario text-foreground" data-testid="tutores-inactivos-ahora">
          {tutores.length === 0
            ? 'Ahora mismo ningún tutor de aquí lo cumple.'
            : `Ahora mismo: ${tutores.map((t) => `${t.nombre} (${porQue(t)})`).join(' · ')}.`}
        </p>
      )}

      {puedeCambiar && !ajustes.sinMigracion && (
        <form className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); guardar(); }}>
          <Casilla marcada={form.activo} onCambiar={(v) => setForm({ ...form, activo: v })} etiqueta="Encendido" />
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Días sin entrar en Moodle
            <input type="number" inputMode="numeric" min={1} max={60} value={form.dias_sin_entrar} className={campo}
              onChange={(e) => setForm({ ...form, dias_sin_entrar: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Repetir como mucho cada (días)
            <input type="number" inputMode="numeric" min={1} max={60} value={form.dias_entre_avisos} className={campo}
              onChange={(e) => setForm({ ...form, dias_entre_avisos: e.target.value })} />
          </label>
          <Casilla marcada={form.correo} onCambiar={(v) => setForm({ ...form, correo: v })} etiqueta="También por correo" />
          <Button type="submit" size="sm" className="h-8" disabled={!cambiado || Boolean(fallo) || guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
          {fallo && <p role="alert" className="basis-full text-xs text-destructive">{fallo}</p>}
          <p className="basis-full text-xs text-muted-foreground">
            Vale para todos los campus.{ajustes.cambiadoPor ? ` Lo cambió ${ajustes.cambiadoPor}${ajustes.cambiadoAt ? ` el ${fechaCorta(ajustes.cambiadoAt)}` : ''}.` : ''}
          </p>
        </form>
      )}
    </section>
  );
}
