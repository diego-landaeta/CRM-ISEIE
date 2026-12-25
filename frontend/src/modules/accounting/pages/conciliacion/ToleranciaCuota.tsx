import { useEffect, useId, useState } from 'react';
import client from '@/shared/api/client';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';

/*
  TOLERANCIA DE LA CUOTA (CRM#1438).

  Cuánto puede faltar o sobrar a un cobro para saldar su cuota entera (por
  redondeos, la comisión de una divisa o un descuento de céntimos). Hasta hoy
  era un euro fijo en el código. Con más tolerancia, un cobro de 97 € salda la
  cuota de 100 € y la diferencia queda anotada en la cuota; con menos, la cuota
  se parte y lo que falta sigue pendiente.

  La ve quien ve Stripe; la cambia quien asocia pagos.
*/

interface Ajustes { margen: number; cambiadoPor: string | null; cambiadoAt: string | null }

const errorDe = (e: unknown) => {
  const err = e as { status?: number; data?: { error?: string } };
  if (!err?.status || err.status >= 500) return 'El servidor no ha respondido.';
  return err?.data?.error || '';
};

/** El número que escribe la persona («2,5» o «2.5»), o null si no vale (0 a 50). */
export function leerTolerancia(texto: string): number | null {
  const t = texto.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= 50 ? n : null;
}

export default function ToleranciaCuota() {
  const { can } = usePermission();
  const puedeCambiar = can('stripe.edit');
  const id = useId();
  const [a, setA] = useState<Ajustes | null>(null);
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    client.get<Ajustes>('/stripe-payments/cobros-ajustes')
      .then((r) => {
        const d = r?.data as Ajustes | undefined;
        if (vivo && r?.success && typeof d?.margen === 'number') { setA(d); setTexto(String(d.margen).replace('.', ',')); }
      })
      .catch(() => { /* sin el ajuste, la pantalla sigue */ });
    return () => { vivo = false; };
  }, []);

  if (!a) return null;
  const valor = leerTolerancia(texto);
  const cambiado = valor !== null && valor !== a.margen;

  async function guardar(ev: React.FormEvent) {
    ev.preventDefault();
    if (valor === null || !cambiado) return;
    setGuardando(true);
    try {
      const r = await client.put<Ajustes>('/stripe-payments/cobros-ajustes', { margen: valor });
      if (r.success) {
        setA(r.data as Ajustes);
        toast({ title: 'Tolerancia guardada', description: `Desde ahora, un cobro con hasta ${valor.toLocaleString('es-ES', { minimumFractionDigits: 2 })} € de diferencia salda su cuota entera.` });
      }
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: errorDe(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const ayuda = 'Cuánto puede faltar o sobrar a un cobro para saldar su cuota entera; la diferencia queda anotada en la cuota.';

  if (!puedeCambiar) {
    return (
      <span className="text-xs text-muted-foreground" title={ayuda}>
        Tolerancia de la cuota: {a.margen.toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
      </span>
    );
  }

  return (
    <form onSubmit={guardar} className="relative inline-flex items-center gap-1.5 text-sm" data-recorrido="tolerancia-cuota">
      <label htmlFor={`${id}-t`} className="text-muted-foreground" title={ayuda}>Tolerancia<span className="sr-only"> de la cuota</span></label>
      <span className="relative">
        <input id={`${id}-t`} inputMode="decimal" value={texto} onChange={(e) => setTexto(e.target.value)}
          aria-invalid={valor === null || undefined} aria-describedby={`${id}-ayuda`}
          className="h-9 w-20 rounded-md border border-border bg-card pl-2 pr-6 text-sm tabular-nums text-right" />
        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs" aria-hidden="true">€</span>
      </span>
      {cambiado && (
        <button type="submit" disabled={guardando}
          className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40">
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      )}
      <span id={`${id}-ayuda`} className={valor === null ? 'text-xs text-destructive font-medium' : 'sr-only'}>
        {valor === null ? 'Entre 0 y 50 €, con dos decimales como mucho.' : ayuda}
      </span>
    </form>
  );
}
