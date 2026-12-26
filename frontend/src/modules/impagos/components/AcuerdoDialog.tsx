import { useId, useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import { sumarDias, type CuotaFicha } from '../api/impagos.api';

/*
  ACORDAR OTRA FECHA (CRM-ISEIE#1028, gemela de CRM#1439). La comercial apunta lo que ha hablado con el
  alumno: la cuota pasa a vencer el día acordado, el aviso y la suspensión se
  cuentan desde ahí y queda quién lo acordó. Si ya estaba suspendido por esa
  cuota, se reactiva.
*/

interface Props {
  cuota: CuotaFicha;
  hoy: string;
  guardando: boolean;
  error: string | null;
  onGuardar: (fecha: string, nota: string) => void;
  onCerrar: () => void;
}

export default function AcuerdoDialog({ cuota, hoy, guardando, error, onGuardar, onCerrar }: Props) {
  const id = useId();
  const minimo = sumarDias(hoy, 1);
  const maximo = sumarDias(hoy, 90);
  const [fecha, setFecha] = useState(cuota.acuerdo_fecha && cuota.acuerdo_fecha > hoy ? cuota.acuerdo_fecha : sumarDias(hoy, 7));
  const [nota, setNota] = useState(cuota.acuerdo_nota || '');

  const fueraDeRango = !fecha || fecha < minimo || fecha > maximo;

  function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    if (fueraDeRango || guardando) return;
    onGuardar(fecha, nota.trim());
  }

  return (
    <Dialogo open as="form" onSubmit={enviar} onClose={onCerrar} bloqueado={guardando} titulo="Acordar otra fecha de pago"
      ayuda={`Cuota ${cuota.numero} · ${formatCurrency(cuota.importe)} · vencía el ${formatDate(cuota.fecha_vencimiento)}`}
      accion={{ texto: guardando ? 'Guardando…' : 'Guardar el acuerdo', type: 'submit', disabled: fueraDeRango || guardando }}>
      <Field label="Paga el día" htmlFor={`${id}-f`} error={fueraDeRango ? 'De mañana a 90 días desde hoy.' : undefined}
        hint={`Si ese día no ha pagado, se avisa otra vez y se suspende ${cuota.dias_gracia === 1 ? 'al día siguiente' : `a los ${cuota.dias_gracia} días`}.`}>
        <input id={`${id}-f`} type="date" value={fecha} min={minimo} max={maximo} required data-autofocus
          onChange={(e) => setFecha(e.target.value)} aria-invalid={fueraDeRango || undefined} className={inputClass} />
      </Field>
      <Field label="Qué se ha hablado (opcional)" htmlFor={`${id}-n`}>
        <textarea id={`${id}-n`} value={nota} maxLength={300} rows={3} onChange={(e) => setNota(e.target.value)}
          placeholder="Por ejemplo: cobra la nómina el día 5" className={cn(inputClass, 'h-auto resize-none py-2')} />
      </Field>
      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
    </Dialogo>
  );
}
