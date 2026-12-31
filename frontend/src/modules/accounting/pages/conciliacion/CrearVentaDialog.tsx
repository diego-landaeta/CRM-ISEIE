import { useEffect, useId, useRef, useState } from 'react';
import client from '@/shared/api/client';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import SearchableSelect from '@/shared/components/ui/SearchableSelect';
import { inputClass } from '@/shared/lib/ui';
import { toast } from '@/shared/hooks/useToast';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import VentaYaExisteAviso, { ventaYaExistente, type VentaExistente } from '@/modules/conversions/components/VentaYaExisteAviso';
import FichaParecidaAviso, { fichaParecidaDeError, type FichaParecida } from '@/modules/leads/components/FichaParecidaAviso';
import type { CargoSinEnlazar } from './tipos';

/*
  «CREAR LA VENTA» DESDE UN CARGO DE STRIPE (CRM#906).

  El alumno y el importe vienen del cargo; quien lo hace elige el programa y la
  vendedora. El servidor crea la venta y le apunta el cobro con el cargo, que
  queda enlazado. Si el alumno ya tiene una venta de ese programa, el aviso de
  venta repetida (CRM#898) ofrece apuntar el cobro en esa venta o crear otra.
*/

interface Opciones {
  productos: { id: number; nombre: string; precio: number | null }[];
  vendedoras: { id: number; nombre: string; role: string }[];
}

interface Props {
  cargo: CargoSinEnlazar;
  onClose: () => void;
  onHecho: () => void;
}

export default function CrearVentaDialog({ cargo, onClose, onHecho }: Props) {
  const tituloId = useId();
  const [opciones, setOpciones] = useState<Opciones | null>(null);
  const [errorOpciones, setErrorOpciones] = useState<string | null>(null);
  const [productoId, setProductoId] = useState('');
  const [vendedoraId, setVendedoraId] = useState(cargo.ficha?.responsable_id ? String(cargo.ficha.responsable_id) : '');
  const [nombre, setNombre] = useState(cargo.customer_name || '');
  const [email, setEmail] = useState(cargo.customer_email || '');
  const [total, setTotal] = useState(String(cargo.importe));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repetida, setRepetida] = useState<VentaExistente | null>(null);
  const [fichaParecida, setFichaParecida] = useState<FichaParecida[] | null>(null);
  // Venta repetida y ficha parecida pueden salir seguidas, en cualquier orden:
  // se acumulan los dos permisos, no se pisa el que ya se dio (#1021/#1430).
  const forzadoRef = useRef<{ forzar?: boolean; forzarFichaParecida?: boolean }>({});

  useEffect(() => {
    let vivo = true;
    client.get<Opciones>(`/stripe-payments/conciliacion/opciones?projectId=${cargo.project_id}`)
      .then((r) => { if (vivo) setOpciones(r.data as Opciones); })
      .catch((e) => { if (vivo) setErrorOpciones(e?.data?.error || e?.message || 'No se pudieron cargar los programas'); });
    return () => { vivo = false; };
  }, [cargo.project_id]);

  const totalNum = Number(String(total).replace(',', '.'));
  const totalMal = !(totalNum > 0) || totalNum + 0.005 < Number(cargo.importe);
  const listo = Boolean(productoId && vendedoraId && !totalMal && (cargo.ficha || nombre.trim()));

  async function crear(opciones: { forzar?: boolean; forzarFichaParecida?: boolean } = {}) {
    if (opciones.forzar || opciones.forzarFichaParecida) {
      forzadoRef.current = {
        ...forzadoRef.current,
        ...(opciones.forzar ? { forzar: true } : {}),
        ...(opciones.forzarFichaParecida ? { forzarFichaParecida: true } : {}),
      };
    } else {
      // El botón principal llama a crear() sin opciones: es un intento nuevo,
      // no hereda el permiso que se dio para otros datos (revisión de
      // molinangel, 28/12 — si no, tras un error se podía crear sin avisar).
      forzadoRef.current = {};
    }
    const todo = forzadoRef.current;
    setEnviando(true); setError(null);
    try {
      await client.post(`/stripe-payments/${cargo.id}/crear-venta`, {
        productoId: Number(productoId),
        vendedoraId: Number(vendedoraId),
        importeTotal: totalNum,
        ...(cargo.ficha ? {} : { nombre: nombre.trim(), email: email.trim() || null }),
        ...(todo.forzar ? { forzar: true } : {}),
        ...(todo.forzarFichaParecida ? { forzar_ficha_parecida: true } : {}),
      });
      toast({ title: 'Venta creada', description: `Con el cobro de ${formatCurrency(cargo.importe)} del cargo de Stripe ya enlazado.` });
      forzadoRef.current = {};
      onHecho();
    } catch (e: unknown) {
      const existente = ventaYaExistente(e);
      if (existente) { setFichaParecida(null); setRepetida(existente); return; }
      // Ficha parecida con venta o cobro (#1021/#1430): mismo aviso que en Ventas.
      const fichas = fichaParecidaDeError(e);
      if (fichas) { setRepetida(null); setFichaParecida(fichas); return; }
      // Otro error: se cierran los dos avisos para que el mensaje se vea.
      setRepetida(null); setFichaParecida(null);
      const err = e as { data?: { error?: string }; message?: string };
      setError(err?.data?.error || err?.message || 'No se pudo crear la venta');
    } finally { setEnviando(false); }
  }

  /** «Apuntar el cobro en esa venta» desde el aviso: el cargo se enlaza con la venta que existe. */
  async function apuntarEnLaQueExiste(v: VentaExistente) {
    await client.post(`/stripe-payments/${cargo.id}/link`, { conversionId: v.id, leadId: v.lead_id });
    toast({ title: 'Cobro apuntado', description: `En la venta ${v.id}${v.alumno ? ` de ${v.alumno}` : ''}.` });
  }

  if (repetida) {
    return (
      <VentaYaExisteAviso
        venta={repetida}
        onCancelar={() => { forzadoRef.current = {}; setRepetida(null); }}
        onCrearIgualmente={async () => { setRepetida(null); await crear({ forzar: true }); }}
        onApuntarCobro={apuntarEnLaQueExiste}
        onCobroApuntado={onHecho}
      />
    );
  }

  if (fichaParecida) {
    return (
      <FichaParecidaAviso
        fichas={fichaParecida}
        onCancelar={() => { forzadoRef.current = {}; setFichaParecida(null); }}
        onCrearIgualmente={() => crear({ forzarFichaParecida: true })}
      />
    );
  }

  const productos = (opciones?.productos || []).map((p) => ({ value: String(p.id), label: p.nombre }));

  return (
    <Dialogo open as="form" onSubmit={(e) => { e.preventDefault(); if (listo && !enviando) crear(); }} onClose={onClose} bloqueado={enviando} ancho="lg"
      titulo="Crear la venta"
      ayuda={<>Con el cobro de <strong className="font-medium text-foreground tabular-nums">{formatCurrency(cargo.importe)}</strong> del {formatDate(cargo.fecha)} ya apuntado y enlazado.</>}
      accion={{ texto: enviando ? 'Creando…' : 'Crear la venta', type: 'submit', disabled: !listo || enviando }}>
      {cargo.ficha ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Alumno:</span> <strong className="font-medium">{cargo.ficha.nombre}</strong>
          <span className="block text-xs text-muted-foreground">Ya tiene ficha con este correo: la venta va en ella.</span>
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
          <Field label="Alumno" required htmlFor={`${tituloId}-alumno`}>
            <input id={`${tituloId}-alumno`} className={inputClass} value={nombre} onChange={(e) => setNombre(e.target.value)} required maxLength={200} autoComplete="off" />
          </Field>
          <Field label="Correo" htmlFor={`${tituloId}-correo`}>
            <input id={`${tituloId}-correo`} className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
        </div>
      )}

      <Field label="Programa" required>
        <SearchableSelect value={productoId} onChange={setProductoId} options={productos}
          allLabel={opciones ? 'Elige el programa' : 'Cargando…'} placeholder="Buscar programa…"
          ariaLabel="Programa" maxWidth="100%" />
      </Field>

      <Field label="Vendedora" required htmlFor={`${tituloId}-vendedora`}>
        <select id={`${tituloId}-vendedora`} className={inputClass} value={vendedoraId} onChange={(e) => setVendedoraId(e.target.value)} required>
          <option value="">Elige la vendedora</option>
          {(opciones?.vendedoras || []).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
        </select>
      </Field>

      <Field label="Total de la venta" required htmlFor={`${tituloId}-total`}
        error={totalMal ? `No puede ser menor que lo cobrado (${formatCurrency(cargo.importe)}).` : undefined}
        hint="Si es un pago a plazos, pon el total del programa: lo que falta queda pendiente.">
        <input id={`${tituloId}-total`} className={inputClass} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} aria-invalid={totalMal} />
      </Field>

      {errorOpciones && <p role="alert" className="text-sm text-destructive">{errorOpciones}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </Dialogo>
  );
}