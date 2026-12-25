import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Dialogo, { PieDialogo } from '@/shared/components/ui/Dialogo';
import { Button } from '@/shared/components/ui/button';
import { toast } from '@/shared/hooks/useToast';
import { formatCurrency } from '@/shared/lib/format';
import { conversionsApi, type Conversion } from '../api/conversions.api';
import PaymentDialog from './PaymentDialog';

/*
  «ESTE ALUMNO YA TIENE UNA VENTA DE ESTE PROGRAMA» (CRM#898).

  Casos reales del 18/11: la gestora creaba una venta nueva para la segunda
  cuota en vez de apuntar el cobro en la que ya había. El servidor responde
  409 VENTA_YA_EXISTE con esa venta; aquí se enseña y se ofrecen las dos
  salidas, por este orden:

    1. «Apuntar el cobro en esa venta»: abre el cobro de la venta que existe.
    2. «Crear otra venta igualmente»: reenvía con `forzar: true` y el servidor
       deja apuntado quién lo forzó.

  Mismo estilo que el aviso de factura posiblemente duplicada (#819) y el de
  cuota ya pagada (CRM#888). Lo usan el formulario de Ventas y el de la ficha.
*/

export interface VentaExistente {
  id: number;
  lead_id: number;
  alumno?: string | null;
  programa?: string | null;
  fecha?: string | null;
  total: number;
  cobrado: number;
  pendiente: number;
  motivo?: 'mismo_prospecto' | 'mismo_correo' | 'mismo_nombre';
  otras?: number;
}

/** La venta que ya existe, si el error es un 409 VENTA_YA_EXISTE; si no, null. */
export function ventaYaExistente(err: unknown): VentaExistente | null {
  const e = err as { data?: { code?: string; data?: { venta?: VentaExistente } } };
  return e?.data?.code === 'VENTA_YA_EXISTE' && e.data.data?.venta ? e.data.data.venta : null;
}

const POR_QUE: Record<string, string> = {
  mismo_prospecto: 'Es el mismo prospecto.',
  mismo_correo: 'Otro prospecto con el mismo correo.',
  mismo_nombre: 'Otro prospecto con el mismo nombre.',
};

interface Props {
  venta: VentaExistente | null;
  /** Cerrar el aviso sin hacer nada (se vuelve al formulario). */
  onCancelar: () => void;
  /** Reenviar el alta con `forzar: true`. */
  onCrearIgualmente: () => void | Promise<void>;
  /** Se apuntó el cobro en la venta que existía: el formulario ya no hace falta. */
  onCobroApuntado?: () => void;
  /**
   * Apuntar el cobro a su manera, en vez de abrir el formulario de cobro. Lo usa
   * Conciliación (CRM#906): el cobro es el de un cargo de Stripe, y se apunta
   * enlazando ese cargo con la venta que existe.
   */
  onApuntarCobro?: (venta: VentaExistente) => Promise<void>;
}

export default function VentaYaExisteAviso({ venta, onCancelar, onCrearIgualmente, onCobroApuntado, onApuntarCobro }: Props) {
  const [conversion, setConversion] = useState<Conversion | null>(null);
  const [cargando, setCargando] = useState(false);
  const [creando, setCreando] = useState(false);

  if (!venta) return null;

  async function apuntarCobro() {
    setCargando(true);
    try {
      if (onApuntarCobro) {
        await onApuntarCobro(venta!);
        onCobroApuntado?.();
        return;
      }
      const r = await conversionsApi.getById(venta!.id);
      if (!r?.data) throw new Error('No se encontró la venta');
      setConversion(r.data);
    } catch (err: any) {
      toast({ title: onApuntarCobro ? 'No se pudo apuntar el cobro' : 'No se pudo abrir esa venta', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setCargando(false);
    }
  }

  async function crearIgualmente() {
    setCreando(true);
    try { await onCrearIgualmente(); } finally { setCreando(false); }
  }

  if (conversion) {
    return (
      <PaymentDialog
        open
        conversion={conversion}
        onClose={() => setConversion(null)}
        onPaid={() => { setConversion(null); onCobroApuntado?.(); }}
      />
    );
  }

  const dato = (que: string, valor: ReactNode) => (
    <div className="flex justify-between gap-4 py-2">
      <dt className="flex-none text-muted-foreground">{que}</dt>
      <dd className="min-w-0 text-right">{valor}</dd>
    </div>
  );

  return (
    <Dialogo
      open
      onClose={onCancelar}
      bloqueado={cargando || creando}
      capa="z-[90]"
      ancho="lg"
      titulo="Este alumno ya tiene una venta de este programa"
      ayuda="Si es una cuota o un pago más de la misma compra, apúntalo en esa venta. Crea otra solo si ha comprado el programa otra vez."
      pie={(
        <PieDialogo className="flex-row-reverse justify-start max-sm:flex-col max-sm:[&>button]:flex-none">
          <Button type="button" onClick={apuntarCobro} disabled={cargando || creando} data-autofocus>
            {cargando ? 'Abriendo…' : 'Apuntar el cobro en esa venta'}
          </Button>
          <Button type="button" variant="outline" onClick={crearIgualmente} disabled={cargando || creando}>
            {creando ? 'Creando…' : 'Crear otra venta igualmente'}
          </Button>
        </PieDialogo>
      )}
    >
      <dl className="divide-y divide-border border-y border-border text-sm">
        {venta.alumno && dato('Alumno', <>{venta.alumno}{venta.motivo && POR_QUE[venta.motivo] && <span className="block text-xs text-muted-foreground">{POR_QUE[venta.motivo]}</span>}</>)}
        {venta.programa && dato('Programa', venta.programa)}
        {venta.fecha && dato('Venta del', venta.fecha)}
        {dato('Cobrado', <span className="tabular-nums">{formatCurrency(venta.cobrado)} de {formatCurrency(venta.total)}</span>)}
        {dato('Pendiente', <span className="font-medium tabular-nums">{formatCurrency(venta.pendiente)}</span>)}
      </dl>
      {!venta.alumno && venta.motivo && POR_QUE[venta.motivo] && <p className="text-xs text-muted-foreground">{POR_QUE[venta.motivo]}</p>}
      {!!venta.otras && venta.otras > 0 && (
        <p className="text-xs text-warning-soft-foreground">Y {venta.otras} venta{venta.otras === 1 ? '' : 's'} más del mismo programa.</p>
      )}
      <Link to={`/ventas/${venta.id}`} target="_blank" rel="noreferrer" className="inline-block text-sm text-primary hover:underline">
        Ver esa venta
      </Link>
    </Dialogo>
  );
}
