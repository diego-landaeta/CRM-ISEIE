import { useCallback, useEffect, useState } from 'react';
import { PlusCircle, Stamp } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { hoyEnMadrid } from '@/shared/lib/fechas';
import { adicionalesApi, type AdicionalesDeLaVenta, type Adicional } from '../api/adicionales.api';

/*
  «Adicionales» en la ficha de la venta (CRM#1298 / CRM-ISEIE#913, Diego 30/11).

  La Apostilla de La Haya es otro ítem de la venta: aquí se ve desglosada, con
  su importe y lo que lleva facturado. Se puede añadir a una venta ya creada
  (con el precio del catálogo, editable) y quitar mientras no esté facturada.

  Si la venta ya tenía facturas, el adicional va APARTE: tiene su propio cobro
  («Registrar su cobro») y su factura es solo él. Si se vendió con la venta, lo
  paga su primer cobro y sale como una línea más en esa factura.

  Añadir o quitar pide `conversions.edit`; cobrar, `conversions.cobros`.
  Sin adicional en el catálogo del campus y sin ninguno en la venta, no se pinta.
*/

const eur = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n || 0);

const METODOS: Array<{ v: string; t: string }> = [
  { v: 'transferencia', t: 'Transferencia' },
  { v: 'tarjeta', t: 'Tarjeta' },
  { v: 'tarjeta_stripe', t: 'Tarjeta (Stripe)' },
  { v: 'bizum', t: 'Bizum' },
  { v: 'paypal', t: 'PayPal' },
  { v: 'efectivo', t: 'Efectivo' },
  { v: 'deposito', t: 'Depósito' },
  { v: 'otro', t: 'Otro' },
];

interface Props { conversionId: number; onCambio?: () => void }

export default function AdicionalesVentaCard({ conversionId, onCambio }: Props) {
  const { can } = usePermission();
  const puedeEditar = can('conversions.edit');
  const puedeCobrar = can('conversions.cobros');
  const [datos, setDatos] = useState<AdicionalesDeLaVenta | null>(null);
  const [anadiendo, setAnadiendo] = useState<string | null>(null); // el precio que se escribe
  const [cobrando, setCobrando] = useState<{ a: Adicional; fecha: string; metodo: string; referencia: string } | null>(null);
  const [quitando, setQuitando] = useState<Adicional | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(() => {
    let vivo = true;
    adicionalesApi.leer(conversionId)
      .then((r) => { if (vivo && r?.success && Array.isArray(r.data?.adicionales)) setDatos(r.data); })
      .catch(() => { /* sin la migración o sin permiso: no se pinta */ });
    return () => { vivo = false; };
  }, [conversionId]);
  useEffect(() => cargar(), [cargar]);

  if (!datos) return null;
  const adicionales = datos.adicionales || [];
  const disponibles = datos.disponibles || [];
  const apostilla = disponibles.find((d) => d.servicio === 'apostilla');
  const yaTiene = adicionales.some((a) => a.servicio === 'apostilla');
  if (!adicionales.length && !apostilla) return null;

  function fallo(titulo: string, err: unknown) {
    const e = err as { data?: { error?: string }; message?: string };
    toast({ title: titulo, description: e?.data?.error || e?.message, variant: 'destructive' });
  }
  const trasCambio = () => { cargar(); onCambio?.(); };

  async function anadir() {
    const importe = Number(anadiendo);
    if (!(importe > 0)) {
      toast({ title: 'Falta el precio', description: 'Escribe el precio de la apostilla (mayor que cero).', variant: 'destructive' });
      return;
    }
    setOcupado(true);
    try {
      const r = await adicionalesApi.anadir(conversionId, { servicio: 'apostilla', importe });
      setAnadiendo(null);
      toast({
        title: 'Apostilla añadida a la venta',
        description: r?.data?.cobro_aparte
          ? 'La venta ya tenía facturas: la apostilla se cobra y se factura aparte. Pulsa «Registrar su cobro» cuando pague.'
          : 'Sale como línea aparte en la factura del próximo cobro. Su ficha ya está en «Apostillas».',
      });
      trasCambio();
    } catch (err) { fallo('No se pudo añadir la apostilla', err); } finally { setOcupado(false); }
  }

  async function quitar() {
    if (!quitando) return;
    setOcupado(true);
    try {
      await adicionalesApi.quitar(conversionId, quitando.id);
      setQuitando(null);
      toast({ title: 'Adicional quitado', description: 'El total de la venta ha bajado y su ficha en «Apostillas» queda cancelada.' });
      trasCambio();
    } catch (err) { setQuitando(null); fallo('No se pudo quitar', err); } finally { setOcupado(false); }
  }

  async function cobrar() {
    if (!cobrando) return;
    setOcupado(true);
    try {
      await adicionalesApi.cobrar(conversionId, cobrando.a.id, {
        fecha: cobrando.fecha, metodo: cobrando.metodo || null, referencia: cobrando.referencia.trim() || null,
      });
      setCobrando(null);
      toast({ title: 'Cobro registrado', description: 'Su factura sale aparte, solo con la apostilla.' });
      trasCambio();
    } catch (err) { fallo('No se pudo registrar el cobro', err); } finally { setOcupado(false); }
  }

  const idBase = `adicionales-venta-${conversionId}`;
  return (
    <section className="bg-card border border-border rounded-lg p-4 space-y-3 text-sm" aria-labelledby={`${idBase}-titulo`}
      data-recorrido="venta-adicionales-ficha">
      <h3 id={`${idBase}-titulo`} className="font-semibold flex items-center gap-1.5">
        <Stamp size={15} weight="bold" /> Adicionales
      </h3>

      {adicionales.length === 0 && !anadiendo && (
        <p className="text-[12px] text-muted-foreground">Esta venta no lleva adicionales.</p>
      )}

      {adicionales.length > 0 && (
        <ul className="space-y-2" aria-label="Adicionales de la venta">
          {adicionales.map((a) => (
            <li key={a.id} className="rounded-md border border-border px-3 py-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{a.descripcion}</span>
                <span className="tabular-nums font-semibold">{eur(a.importe)}</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {a.cobro_aparte
                  ? 'Se añadió con la venta ya facturada: se cobra y se factura aparte.'
                  : 'Va dentro de la venta: lo paga el primer cobro y sale como línea aparte en su factura.'}
                {' '}Facturado: {eur(a.facturado)}.
                {a.cobro_aparte && a.pendiente_de_cobro != null && (
                  a.pendiente_de_cobro > 0 ? ` Falta cobrar ${eur(a.pendiente_de_cobro)}.` : ' Cobrado.'
                )}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {a.cobro_aparte && (a.pendiente_de_cobro || 0) > 0 && puedeCobrar && (
                  <button type="button" disabled={ocupado}
                    onClick={() => setCobrando({ a, fecha: hoyEnMadrid(), metodo: 'transferencia', referencia: '' })}
                    className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[12px] font-semibold disabled:opacity-50">
                    Registrar su cobro
                  </button>
                )}
                {puedeEditar && a.facturado === 0 && (
                  <button type="button" disabled={ocupado} onClick={() => setQuitando(a)}
                    className="h-8 px-3 rounded-md border border-border text-[12px] font-semibold hover:bg-muted disabled:opacity-50">
                    Quitar de la venta
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {apostilla && !yaTiene && puedeEditar && anadiendo == null && (
        <button type="button" onClick={() => setAnadiendo(String(apostilla.precio || ''))}
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary hover:underline">
          <PlusCircle size={14} weight="bold" /> Añadir {apostilla.nombre}
        </button>
      )}

      {anadiendo != null && apostilla && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <label className="block text-[12px]" htmlFor={`${idBase}-precio`}>
            <span className="text-muted-foreground">Precio de {apostilla.nombre} (€)</span>
            <input id={`${idBase}-precio`} type="number" step="0.01" min="0" value={anadiendo}
              onChange={(e) => setAnadiendo(e.target.value)}
              className="mt-1 block h-8 w-40 rounded-md border border-border bg-background px-2 text-sm tabular-nums" />
          </label>
          <p className="text-[11px] text-muted-foreground">
            Se suma al total de la venta (sin descuento) y comisiona como el resto. Si la venta ya tiene facturas,
            se cobra y se factura aparte. Su ficha se abre sola en «Apostillas».
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAnadiendo(null)} disabled={ocupado}
              className="h-8 px-3 rounded-md border border-border text-[12px] font-semibold hover:bg-muted disabled:opacity-50">Cancelar</button>
            <button type="button" onClick={anadir} disabled={ocupado}
              className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[12px] font-semibold disabled:opacity-50">
              {ocupado ? 'Añadiendo…' : 'Añadir a la venta'}
            </button>
          </div>
        </div>
      )}

      {cobrando && (
        <div className="space-y-2 rounded-md border border-border p-3" role="group" aria-label="Cobro de la apostilla">
          <p className="text-[12px] font-semibold">Cobro de {cobrando.a.descripcion}: {eur(cobrando.a.pendiente_de_cobro || 0)}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-[12px]" htmlFor={`${idBase}-fecha`}>
              <span className="text-muted-foreground">Fecha del cobro</span>
              <input id={`${idBase}-fecha`} type="date" value={cobrando.fecha}
                onChange={(e) => setCobrando({ ...cobrando, fecha: e.target.value })}
                className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm" />
            </label>
            <label className="block text-[12px]" htmlFor={`${idBase}-metodo`}>
              <span className="text-muted-foreground">Forma de pago</span>
              <select id={`${idBase}-metodo`} value={cobrando.metodo}
                onChange={(e) => setCobrando({ ...cobrando, metodo: e.target.value })}
                className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm">
                {METODOS.map((m) => <option key={m.v} value={m.v}>{m.t}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-[12px]" htmlFor={`${idBase}-ref`}>
            <span className="text-muted-foreground">Referencia (opcional): nº de operación o enlace del cobro</span>
            <input id={`${idBase}-ref`} value={cobrando.referencia} maxLength={200}
              onChange={(e) => setCobrando({ ...cobrando, referencia: e.target.value })}
              className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCobrando(null)} disabled={ocupado}
              className="h-8 px-3 rounded-md border border-border text-[12px] font-semibold hover:bg-muted disabled:opacity-50">Cancelar</button>
            <button type="button" onClick={cobrar} disabled={ocupado}
              className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[12px] font-semibold disabled:opacity-50">
              {ocupado ? 'Registrando…' : 'Registrar el cobro'}
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!quitando}
        title="¿Quitar el adicional de la venta?"
        message={quitando ? `${quitando.descripcion} (${eur(quitando.importe)}) sale de la venta y el total baja. Su ficha en «Apostillas» queda cancelada, con su historial.` : ''}
        confirmLabel="Quitar"
        tone="destructive"
        loading={ocupado}
        onConfirm={quitar}
        onCancel={() => setQuitando(null)}
      />
    </section>
  );
}
