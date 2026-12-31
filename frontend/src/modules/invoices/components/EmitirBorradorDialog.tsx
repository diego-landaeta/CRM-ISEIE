import { useId, useState } from 'react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { emitirPreguntandoSiPasa } from '../lib/masQueLoCobrado';
import { toast } from '@/shared/hooks/useToast';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { paisDelCliente } from '../lib/paisDelCliente';
import { errorNifEscrito, limpiarNif, motivoNifNoValido, nifEstrictoPara } from '@/shared/lib/nifCliente';

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));

// Campo (fuera del componente para no perder el foco al re-render).
// `bloqueado`: en una factura ya emitida, lo que ya tiene no se cambia (CRM#793).
// `error`: lo que le pasa al dato, debajo del campo (el NIF, gemela de CRM#1396).
// `foco`: por donde se empieza a escribir al abrir.
function F({ label, value, onChange, bloqueado = false, error = null, foco = false }: { label: string; value: string; onChange: (v: string) => void; bloqueado?: boolean; error?: string | null; foco?: boolean }) {
  const id = useId();
  return (
    <Field label={label} required htmlFor={id} error={error || undefined}>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} readOnly={bloqueado}
        aria-label={label} aria-invalid={error ? true : undefined} data-autofocus={foco || undefined}
        title={bloqueado ? 'La factura ya está emitida: este dato no se cambia. Si está mal, anúlala con su motivo.' : undefined}
        className={cn(inputClass, error ? 'border-destructive' : !value.trim() && 'border-warning/50', bloqueado && 'cursor-not-allowed opacity-60')} />
    </Field>
  );
}

// Diálogo doble uso:
// - BORRADOR → "Validar y emitir" (asigna número fiscal correlativo).
// - EMITIDA con datos incompletos (auto-emitida al pagar) → "Completar datos"
//   (la factura YA tiene número; esto desbloquea descargar/enviar).
export default function EmitirBorradorDialog({ invoice, onClose, onEmitted }: { invoice: Invoice; onClose: () => void; onEmitted: (codigo: string, id: number) => void }) {
  const esBorrador = invoice.estado === 'borrador';
  const limpio = (v?: string | null) => (!v || String(v).trim() === '—' ? '' : String(v));
  const [nombre, setNombre] = useState(limpio(invoice.cliente_nombre));
  const [nif, setNif] = useState(limpio(invoice.cliente_nif));
  const [direccion, setDireccion] = useState(limpio(invoice.cliente_direccion));
  const [ciudad, setCiudad] = useState(limpio(invoice.cliente_ciudad));
  const [cp, setCp] = useState(limpio(invoice.cliente_cp));
  const [pais, setPais] = useState(paisDelCliente(limpio(invoice.cliente_pais), invoice.cliente_telefono));
  // Emitida (CRM#793): se rellena lo que falta; lo que ya tiene, de solo lectura.
  const fijo = (v?: string | null) => !esBorrador && !!limpio(v);
  const [working, setWorking] = useState(false);
  const queHace = esBorrador ? 'emitir' : 'guardar';

  // El NIF (CRM#1396): uno de relleno o que no vale cuenta como que falta, así
  // que en una emitida se puede cambiar. Se exige que valga al emitir, en las
  // facturas nuevas y si se escribe otro; una vieja con «0000» a la que solo le
  // falta la dirección se completa como siempre (Diego, 08/12).
  const nifOriginal = limpio(invoice.cliente_nif);
  const nifNoVale = motivoNifNoValido(nifOriginal, invoice.cliente_pais) !== null;
  const mirarNif = esBorrador || nifEstrictoPara(invoice) || limpiarNif(nif) !== limpiarNif(nifOriginal);
  const errorNif = mirarNif ? errorNifEscrito(nif, pais) : null;
  // Para EMITIR un borrador el NIF ya no hace falta (Diego, 09/12/2026): sale
  // con su número y pide «Completar datos» antes de descargarse o enviarse.
  // Para «Completar datos» de una emitida, sí: es justo lo que se completa.
  // Un borrador se emite con solo el nombre (Diego, 09/12/2026): sin DNI ni dirección
  // tiene su número y no se descarga ni se envía hasta «Completar datos». Completar
  // los datos de una emitida sí los pide todos: es justo lo que se completa.
  const completo = esBorrador
    ? !!nombre.trim() && !errorNif
    : nombre.trim() && nif.trim() && direccion.trim() && ciudad.trim() && cp.trim() && pais.trim() && !errorNif;

  async function emitir() {
    if (!completo) {
      toast({ title: errorNif ? 'Revisa el NIF' : 'Faltan datos', description: errorNif || 'Completa todos los campos fiscales para emitir.', variant: 'destructive' });
      return;
    }
    setWorking(true);
    try {
      const payload = {
        clienteNombre: nombre.trim(), clienteNif: nif.trim(), clienteDireccion: direccion.trim(),
        clienteCiudad: ciudad.trim(), clienteCp: cp.trim(), clientePais: pais.trim(),
      };
      const res = esBorrador
        ? await emitirPreguntandoSiPasa((permitir, duplicada) =>
            invoicesApi.emitir(invoice.id, {
              ...payload,
              ...(permitir ? { permitirMasDeLoCobrado: true } : {}),
              ...(duplicada ? { confirmar_duplicada: true } : {}),
            }))
        : await invoicesApi.completarDatos(invoice.id, payload);
      if (res.success && res.data) onEmitted(res.data.codigo || '', invoice.id);
      else toast({ title: `No se pudo ${queHace}`, description: (res as { error?: string }).error || 'Inténtalo de nuevo en un momento.', variant: 'destructive' });
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: `No se pudo ${queHace}`, description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setWorking(false); }
  }

  // El foco entra en el primer dato que falta o que no vale (o en el nombre, si están todos).
  const vacio = [!nombre.trim(), !nif.trim() || nifNoVale, !cp.trim(), !direccion.trim(), !ciudad.trim(), !pais.trim()].indexOf(true);
  const primero = vacio < 0 ? 0 : vacio;

  return (
    <Dialogo open onClose={onClose} bloqueado={working}
      titulo={esBorrador ? 'Validar y emitir factura' : `Completar datos — Factura Nº ${invoice.codigo || ''}`}
      ayuda={esBorrador
        ? <>Borrador de <strong className="font-medium text-foreground">{limpio(invoice.cliente_nombre) || 'cliente'}</strong> · {fmt(Number(invoice.total))}. Al emitir se asigna el número fiscal.</>
        : <>La factura ya tiene su número. Rellena los datos del cliente para poder <strong className="font-medium text-foreground">descargarla o enviarla</strong>.</>}
      accion={{ texto: working ? 'Guardando…' : (esBorrador ? 'Validar y emitir' : 'Guardar y desbloquear'), onClick: emitir, disabled: working || !completo }}>
      {!completo && (
        <p className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground">
          Para {esBorrador ? 'emitir' : 'descargar o enviar'} la factura debes rellenar estos datos (marcados en ámbar).
        </p>
      )}
      <F label="Nombre" value={nombre} onChange={setNombre} bloqueado={fijo(invoice.cliente_nombre)} foco={primero === 0} />
      <FilaCampos>
        <F label="NIF / DNI / CIF" value={nif} onChange={setNif} bloqueado={fijo(invoice.cliente_nif) && !nifNoVale} error={errorNif} foco={primero === 1} />
        <F label="Código postal" value={cp} onChange={setCp} bloqueado={fijo(invoice.cliente_cp)} foco={primero === 2} />
      </FilaCampos>
      <F label="Dirección fiscal" value={direccion} onChange={setDireccion} bloqueado={fijo(invoice.cliente_direccion)} foco={primero === 3} />
      <FilaCampos>
        <F label="Ciudad" value={ciudad} onChange={setCiudad} bloqueado={fijo(invoice.cliente_ciudad)} foco={primero === 4} />
        <F label="País" value={pais} onChange={setPais} bloqueado={fijo(invoice.cliente_pais)} foco={primero === 5} />
      </FilaCampos>
    </Dialogo>
  );
}
