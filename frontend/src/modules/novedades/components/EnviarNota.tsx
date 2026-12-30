import { useCallback, useEffect, useState } from 'react';
import { CalendarBlank, PaperPlaneTilt } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { fechaEscrita } from '@/shared/lib/horaMadrid';
import { enviarNotaAhora, programarNota, traerProgramada, type AQuien, type Programada } from '../programar.api';

/**
 * Mandar la nota de la versión: a quién, y ahora o a una hora (de Madrid). La
 * hora la guarda el servidor y la manda él: no hace falta dejar nada abierto.
 */

const A_QUIEN: Array<{ valor: AQuien; texto: string }> = [
  { valor: 'gestion', texto: 'Administradores y gestoras' },
  { valor: 'equipo', texto: 'Todo el equipo' },
];
const cuantas = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;
const errorDe = (e: unknown) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message;
};

export default function EnviarNota({ version, alMandar }: { version: string; alMandar: () => void }) {
  const [aQuien, setAQuien] = useState<AQuien>('gestion');
  const [cuando, setCuando] = useState('');
  const [programada, setProgramada] = useState<Programada | null>(null);
  const [personas, setPersonas] = useState<Array<{ id: number; nombre: string }>>([]);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await traerProgramada(version, aQuien);
      setProgramada(r?.programada ?? null);
      setPersonas(r?.personas ?? []);
    } catch { setPersonas([]); }
  }, [version, aQuien]);
  useEffect(() => { void cargar(); }, [cargar]);

  async function hacer(accion: () => Promise<string>) {
    if (ocupado) return;
    setOcupado(true);
    try { toast({ title: await accion() }); await cargar(); } catch (e) {
      toast({ title: 'No se ha podido', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(false); }
  }

  const programar = () => hacer(async () => { await programarNota(version, cuando, aQuien); return 'Nota programada'; });
  const quitar = () => hacer(async () => { await programarNota(version, null, aQuien); return 'Ya no se enviará sola'; });
  const ahora = () => {
    if (!window.confirm(`Se manda la versión ${version} a ${cuantas(personas.length)}: aviso en la campana y correo con el PDF. Solo se puede hacer una vez. ¿Seguro?`)) return;
    void hacer(async () => {
      const r = await enviarNotaAhora(version, aQuien);
      alMandar();
      return `Enviada a ${cuantas(r.personas)}`;
    });
  };

  const puesta = programada && !programada.enviado_at ? programada : null;
  const boton = 'flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-semibold hover:bg-muted disabled:opacity-50';

  if (puesta) {
    return (
      <div className="text-sm lg:text-right">
        <p>
          Se enviará sola el <strong>{fechaEscrita(puesta.campo)}</strong> (hora de Madrid) a{' '}
          {A_QUIEN.find((o) => o.valor === puesta.a_quien)?.texto.toLowerCase()}.
        </p>
        <button type="button" onClick={quitar} disabled={ocupado} className={`mt-2 lg:ml-auto ${boton}`}>Cancelar el envío</button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {programada?.error && <p className="text-sm text-destructive">La nota programada no salió: {programada.error}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="text-xs font-semibold text-muted-foreground">Enviar a</span>
          <select value={aQuien} onChange={(e) => setAQuien(e.target.value as AQuien)} className="mt-1 block h-9 rounded-md border border-border bg-background px-2 text-sm">
            {A_QUIEN.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-muted-foreground">Día y hora (Madrid)</span>
          <input type="datetime-local" value={cuando} onChange={(e) => setCuando(e.target.value)} className="mt-1 block h-9 rounded-md border border-border bg-background px-2 text-sm" />
        </label>
        <button type="button" onClick={programar} disabled={ocupado || !cuando || !personas.length} className={boton}>
          <CalendarBlank size={15} /> Programar
        </button>
        <button type="button" onClick={ahora} disabled={ocupado || !personas.length}
          className="flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          <PaperPlaneTilt size={15} weight="bold" /> Enviar ahora
        </button>
      </div>
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Le llega a {cuantas(personas.length)}. Ver quiénes</summary>
        <p className="mt-1 max-w-xl">{personas.map((p) => p.nombre).join(', ')}</p>
      </details>
    </div>
  );
}
