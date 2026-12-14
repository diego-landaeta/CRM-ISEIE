import { useId, useRef, useState } from 'react';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { CheckCircle, Warning } from '@phosphor-icons/react';
import { invoicesApi } from '../api/invoices.api';
import type { Invoice } from '../api/invoices.api';
import { emitirPreguntandoSiPasa } from '../lib/masQueLoCobrado';
import { toast } from '@/shared/hooks/useToast';
import { paisDelCliente } from '../lib/paisDelCliente';
import { errorNifEscrito, limpiarNif, motivoNifNoValido, nifEstrictoPara } from '@/shared/lib/nifCliente';

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));

// Campo (fuera del componente para no perder el foco al re-render).
// `bloqueado`: en una factura ya emitida, lo que ya tiene no se cambia (CRM#793).
// `error`: lo que le pasa al dato, debajo del campo (el NIF, gemela de CRM#1396).
function F({ label, value, onChange, bloqueado = false, error = null }: { label: string; value: string; onChange: (v: string) => void; bloqueado?: boolean; error?: string | null }) {
  return (
    <div>
      <label className="text-[11px] text-muted-foreground">{label} <span className="text-red-500">*</span></label>
      <input value={value} onChange={(e) => onChange(e.target.value)} readOnly={bloqueado}
        aria-label={label} aria-invalid={error ? true : undefined}
        title={bloqueado ? 'La factura ya está emitida: este dato no se cambia. Si está mal, anúlala con su motivo.' : undefined}
        className={`w-full h-9 px-2 rounded border bg-background text-sm ${error ? 'border-destructive' : !value.trim() ? 'border-amber-400' : 'border-border'} ${bloqueado ? 'opacity-60 cursor-not-allowed' : ''}`} />
      {error && <p role="alert" className="mt-1 text-[11px] text-destructive">{error}</p>}
    </div>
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
  // Teclado (QA de la gemela de CRM#1396): el foco entra, Tab no sale y Escape cierra.
  const ventana = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  useModalAccesible(ventana, { onClose, bloqueado: working });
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

  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div ref={ventana} role="dialog" aria-modal="true" aria-labelledby={tituloId}
        className="bg-card rounded-lg shadow-xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-border">
          <h3 id={tituloId} className="font-semibold text-base">{esBorrador ? 'Validar y emitir factura' : `Completar datos — Factura Nº ${invoice.codigo || ''}`}</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {esBorrador
              ? <>Borrador de <strong>{limpio(invoice.cliente_nombre) || 'cliente'}</strong> · {fmt(Number(invoice.total))}. Al emitir se asigna el número fiscal.</>
              : <>La factura ya tiene su número. Rellena los datos del cliente para poder <strong>descargarla o enviarla</strong>.</>}
          </p>
        </div>
        <div className="p-4 space-y-3 text-sm">
          {!completo && (
            <div className="text-[11px] rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 px-3 py-2">
              <Warning size={12} weight="bold" aria-hidden="true" className="inline -mt-0.5 mr-1" />Para {esBorrador ? 'emitir' : 'descargar o enviar'} la factura debes rellenar estos datos (marcados en ámbar).
            </div>
          )}
          <F label="Nombre" value={nombre} onChange={setNombre} bloqueado={fijo(invoice.cliente_nombre)} />
          <div className="grid grid-cols-2 gap-3">
            <F label="NIF / DNI / CIF" value={nif} onChange={setNif} bloqueado={fijo(invoice.cliente_nif) && !nifNoVale} error={errorNif} />
            <F label="Código postal" value={cp} onChange={setCp} bloqueado={fijo(invoice.cliente_cp)} />
          </div>
          <F label="Dirección fiscal" value={direccion} onChange={setDireccion} bloqueado={fijo(invoice.cliente_direccion)} />
          <div className="grid grid-cols-2 gap-3">
            <F label="Ciudad" value={ciudad} onChange={setCiudad} bloqueado={fijo(invoice.cliente_ciudad)} />
            <F label="País" value={pais} onChange={setPais} bloqueado={fijo(invoice.cliente_pais)} />
          </div>
        </div>
        <div className="p-3 border-t border-border flex justify-end gap-2 bg-muted/20">
          <button onClick={onClose} className="h-9 px-3 rounded-md border border-border bg-card text-sm">Cancelar</button>
          <button onClick={emitir} disabled={working || !completo}
            className="h-9 px-3 rounded-md bg-amber-500 text-white text-sm font-semibold hover:bg-amber-600 disabled:opacity-50 inline-flex items-center gap-1.5">
            <CheckCircle size={14} weight="bold" /> {working ? 'Guardando…' : (esBorrador ? 'Validar y emitir' : 'Guardar y desbloquear')}
          </button>
        </div>
      </div>
    </div>
  );
}
