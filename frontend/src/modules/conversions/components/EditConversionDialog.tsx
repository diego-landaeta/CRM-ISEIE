import { useEffect, useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { cn } from '@/shared/lib/utils';
import { inputClass } from '@/shared/lib/ui';
import { conversionsApi, type Conversion } from '../api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import { formatCurrency } from '@/shared/lib/format';
import { useProducts } from '@/modules/products/hooks/useProducts';
import FechaInicioCurso from './FechaInicioCurso';
import { useProductosConCurso, algunoConCurso } from '../hooks/useProductosConCurso';

interface Props {
  conversion: Conversion | null;
  onClose: () => void;
  onSaved?: () => void;
}

const METODOS = [
  { value: '', label: '— Sin especificar —' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'deposito', label: 'Depósito bancario' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'fraccionado', label: 'Fraccionado (cuotas)' },
];

// Editar conversión cargada previamente. Permite corregir importe_total (con
// descuentos/becas), producto, fechas, método de pago y notas. NO modifica
// pagos ya registrados; para eso usar el diálogo de pagos.
export default function EditConversionDialog({ conversion, onClose, onSaved }: Props) {
  const [producto, setProducto] = useState('');
  const [importeTotal, setImporteTotal] = useState('');
  const [metodoPago, setMetodoPago] = useState<string>('');
  const [fechaConversion, setFechaConversion] = useState('');
  const [fechaCompromiso, setFechaCompromiso] = useState('');
  // Inicio del curso (#767). Aquí no es obligatoria: las ventas de antes no la
  // tienen y no por eso se les tiene que impedir corregir otra cosa. Pero la
  // que ya la tenía no se puede dejar en blanco.
  const [fechaInicio, setFechaInicio] = useState('');
  const [notas, setNotas] = useState('');
  const [saving, setSaving] = useState(false);
  // Catálogo del proyecto para resolver el FK del programa por nombre.
  const { products } = useProducts((conversion as any)?.project_id, true);
  // Obligatoria si el producto (o una línea) tiene curso de Moodle (CRM#1036).
  const conCurso = useProductosConCurso((conversion as any)?.project_id);
  const elegido = products.find((p) => (p.nombre || '').trim().toLowerCase() === producto.trim().toLowerCase());
  const exigeFechaInicio = algunoConCurso(conCurso, [
    elegido?.id ?? conversion?.producto_contratado_id ?? null,
    ...(conversion?.items || []).map((it) => it.product_id ?? null),
  ]);

  useEffect(() => {
    if (!conversion) return;
    setProducto(conversion.producto_contratado || '');
    setImporteTotal(String(conversion.importe_total));
    setMetodoPago(conversion.metodo_pago || '');
    setFechaConversion((conversion.fecha_conversion || '').slice(0, 10));
    setFechaCompromiso((conversion.fecha_compromiso_pago || '').slice(0, 10));
    setFechaInicio((conversion.fecha_inicio || '').slice(0, 10));
    setNotas(conversion.notas_pago || '');
  }, [conversion?.id]);

  async function handleSave() {
    if (!conversion) return;
    const total = Number(importeTotal);
    const pagado = Number(conversion.importe_pagado || 0);
    if (!isFinite(total) || total <= 0) {
      toast({ title: 'Importe total inválido', variant: 'destructive' });
      return;
    }
    if (total < pagado) {
      toast({
        title: 'Importe menor a lo ya pagado',
        description: `Ya cobrado: ${formatCurrency(pagado)}. El nuevo total debe ser ≥ a eso.`,
        variant: 'destructive',
      });
      return;
    }
    if (!producto.trim()) {
      toast({ title: 'Producto requerido', variant: 'destructive' });
      return;
    }
    const inicioAntes = (conversion.fecha_inicio || '').slice(0, 10);
    if (exigeFechaInicio && !fechaInicio) {
      toast({ title: 'Falta la fecha de inicio del curso', description: 'Este producto tiene curso de Moodle: pon la fecha de inicio pactada con el alumno, que con ella se programa su matrícula.', variant: 'destructive' });
      return;
    }
    if (inicioAntes && !fechaInicio) {
      toast({ title: 'Falta la fecha de inicio del curso', description: 'Esta venta ya la tenía: cámbiala por otra, pero no la dejes en blanco.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const patch: any = {
        producto_contratado: producto.trim(),
        importe_total: total,
        notas_pago: notas.trim() || null,
        metodo_pago: metodoPago || null,
        fecha_compromiso_pago: fechaCompromiso || null,
      };
      // Si el nombre coincide con un programa del catálogo, vincula el FK (bug:
      // antes solo se guardaba el texto y el vínculo quedaba NULL).
      const matched = products.find((p) => (p.nombre || '').trim().toLowerCase() === producto.trim().toLowerCase());
      if (matched) patch.producto_contratado_id = matched.id;
      if (fechaConversion) patch.fecha_conversion = fechaConversion;
      // Solo si cambia: así guardar otra cosa no depende de esta columna.
      if (fechaInicio && fechaInicio !== inicioAntes) patch.fecha_inicio = fechaInicio;
      await conversionsApi.update(conversion.id, patch);
      toast({ title: 'Conversión actualizada' });
      onSaved?.();
      onClose();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  if (!conversion) return null;
  const pagado = Number(conversion.importe_pagado || 0);

  return (
    <Dialogo
      open
      onClose={onClose}
      bloqueado={saving}
      ancho="lg"
      titulo="Editar conversión"
      ayuda={pagado > 0
        ? <>Ya cobrado: <span className="font-medium text-foreground tabular-nums">{formatCurrency(pagado)}</span>. El nuevo total no puede ser menor.</>
        : 'Corrige el importe, el producto, las fechas o el método de pago.'}
      accion={{ texto: saving ? 'Guardando…' : 'Guardar cambios', onClick: handleSave, disabled: saving }}
    >
      <Field label="Producto contratado" required htmlFor="editar-venta-producto">
        <input id="editar-venta-producto" value={producto} onChange={(e) => setProducto(e.target.value)} className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
        <Field label="Importe total (€)" htmlFor="editar-venta-importe"
          hint={`Pagado: ${formatCurrency(pagado)} · Pendiente: ${formatCurrency((Number(importeTotal) || 0) - pagado)}`}>
          <input id="editar-venta-importe" type="number" step="0.01" min={0} value={importeTotal}
            onChange={(e) => setImporteTotal(e.target.value)} className={cn(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Método de pago" htmlFor="editar-venta-metodo">
          <select id="editar-venta-metodo" value={metodoPago} onChange={(e) => setMetodoPago(e.target.value)} className={inputClass}>
            {METODOS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Fecha de la venta" htmlFor="editar-venta-fecha">
          <input id="editar-venta-fecha" type="date" value={fechaConversion} onChange={(e) => setFechaConversion(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Fecha compromiso pago" htmlFor="editar-venta-compromiso">
          <input id="editar-venta-compromiso" type="date" value={fechaCompromiso} onChange={(e) => setFechaCompromiso(e.target.value)} className={inputClass} />
        </Field>
      </div>

      <FechaInicioCurso id="editar-venta-fecha-inicio" value={fechaInicio} onChange={setFechaInicio}
        required={exigeFechaInicio || Boolean((conversion.fecha_inicio || '').slice(0, 10))}
        hint="Opcional: el producto no tiene curso de Moodle." />

      <Field label="Notas" htmlFor="editar-venta-notas">
        <textarea id="editar-venta-notas" value={notas} onChange={(e) => setNotas(e.target.value)} rows={3}
          placeholder="Beca 30 %, acuerdo especial…" className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
    </Dialogo>
  );
}
