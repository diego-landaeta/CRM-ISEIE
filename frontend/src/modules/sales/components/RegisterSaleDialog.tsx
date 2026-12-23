import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { hoyEnMadrid, sumarMeses } from '@/shared/lib/fechas';
import { Receipt, X, MagnifyingGlass, UserCheck, UserPlus, UserMinus, Warning, GitMerge } from '@phosphor-icons/react';
import MergeLeadDialog from '@/modules/leads/components/MergeLeadDialog';
import usePermission from '@/shared/hooks/usePermission';
import client from '@/shared/api/client';
import EmitirFacturaCobro, { QueEsCadaUna } from '@/modules/invoices/components/EmitirFacturaCobro';
import { toast } from '@/shared/hooks/useToast';
import { avisoDeLoQueFalta, type Falta } from '@/shared/lib/loQueFalta';
import FechaInicioCurso, { faltaFechaInicio } from '@/modules/conversions/components/FechaInicioCurso';
import { useProductosConCurso, algunoConCurso } from '@/modules/conversions/hooks/useProductosConCurso';
import Portal from '@/shared/components/ui/portal';
import { useAuth } from '@/contexts/AuthContext';

import FilaCampos from '@/shared/components/ui/FilaCampos';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';
import { inputClass } from '@/shared/lib/ui';
import VentaYaExisteAviso, { ventaYaExistente, type VentaExistente } from '@/modules/conversions/components/VentaYaExisteAviso';
// «Enviar factura automáticamente: Sí / No» y «Enviar a este correo» (#764, 24/11).
import EnvioFacturaCampos from '@/modules/factura-automatica/components/EnvioFacturaCampos';
import { useEnvioFacturaAlta } from '@/modules/factura-automatica/hooks/useEnvioFacturaAlta';
import DatosFiscalesVenta, { DATOS_FISCALES_VACIOS, aDatosFiscales, deLaFicha as fiscalesDeLaFicha, errorDelNif, type DatosFiscalesEnVenta } from '@/modules/factura-automatica/components/DatosFiscalesVenta';
import { useModoPorEnviar } from '@/modules/factura-automatica/hooks/useFacturaAutomatica';

// Las notas y la dirección: la clase común, con la altura que pidan sus filas.
const textareaClass = `${inputClass} h-auto py-2 resize-none`;

interface Product { id: number; nombre: string; precio?: number | string; moneda?: string }
interface Project { id: number; nombre?: string }
interface LeadLite {
  id: number; nombre?: string; email?: string; telefono?: string; status?: string;
  /** Quien lleva el prospecto: es de quien sera la venta en «de otra gestora». */
  responsable_id?: number | null; responsable_nombre?: string | null;
  /** Si esa gestora sigue activa (CRM-ISEIE#951): decide si el aviso es ámbar o rojo. */
  responsable_activo?: boolean | null;
}
/** Otra ficha parecida que ya tiene venta o cobro (#1021/#1430). */
interface FichaParecida {
  id: number; nombre?: string; email?: string; telefono?: string;
  tiene_venta: boolean; tiene_cobro: boolean;
  motivo: 'correo' | 'telefono' | 'nombre_curso';
  /** Es de otra gestora fuera del alcance de quien vende: sin correo ni teléfono. */
  de_otra_gestora?: boolean;
}

/** Las fichas parecidas, si el error es un 409 FICHA_PARECIDA_CON_VENTA; si no, null. */
function fichaParecidaDeError(err: unknown): FichaParecida[] | null {
  const e = err as { data?: { code?: string; data?: { fichas?: FichaParecida[] } } };
  return e?.data?.code === 'FICHA_PARECIDA_CON_VENTA' && e.data.data?.fichas ? e.data.data.fichas : null;
}
interface Props {
  open: boolean;
  onClose: () => void;
  project: Project | null;
  onSaved?: (result: { sale_id: number; lead_id: number; retroactiva: boolean }) => void;
  /**
   * Con que modo se abre.
   *
   * Lo elige el desplegable del boton «Nueva venta» (Diego, 25/09): venta
   * propia, de otra gestora, o automatica sin gestora. Quien no lo pasa abre
   * como siempre, que es lo que hacen Clientes e Ingresos.
   */
  modoInicial?: Mode;
}

const PAYMENT_METHODS = [
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'fraccionado', label: 'Fraccionado' },
];

/**
 * De quien es la venta que se esta registrando.
 *
 * `sin_gestora` es de Diego (25/09): una venta que se crea de cero y **no es de
 * nadie**. Hoy, quien la registra se la queda --si es gestor-- o el round-robin
 * se la encaja a la gestora que toque --si es admin--, y en los dos casos el
 * informe acaba diciendo que vendio quien solo la apunto. Lo piden las
 * contables de CEDIA e ICTESS, que registran ventas que no cerraron ellas.
 */
type Mode = 'existing' | 'new' | 'sin_gestora' | 'otra_gestora';

/** Para comparar lo que se escribe con lo que hay: sin tildes y en minusculas (MultiCRM 22cf5ee5). */
function sinTildes(s: string) {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export default function RegisterSaleDialog({ open, onClose, project, onSaved, modoInicial }: Props) {
  // Hoy en Madrid (#693): con el día UTC, de 00:00 a 02:00 en España el tope
  // del calendario era «ayer» y no dejaba poner la venta de hoy.
  const today = hoyEnMadrid();
  const { user } = useAuth();
  const { can } = usePermission();
  // Quien puede registrar una venta que no es de nadie. De serie admin y
  // superadmin; a quien lleve la contabilidad se le da por persona desde el
  // panel de permisos, para no tener que desplegar cada vez que cambie.
  const puedeSinGestora = can('conversions.sin_gestora');
  // El proyecto de la venta: el que está elegido en la barra lateral.
  const pid = project?.id;
  const [mode, setMode] = useState<Mode>(modoInicial || 'existing');

  // Cliente nuevo
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');

  // Cliente existente (búsqueda)
  const [clientSearch, setClientSearch] = useState('');
  const [clientResults, setClientResults] = useState<LeadLite[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedClient, setSelectedClient] = useState<LeadLite | null>(null);
  // El correo de la ficha (o el escrito para un cliente nuevo), para «Enviar a este correo».
  const emailDeLaFicha = ((mode === 'existing' || mode === 'otra_gestora') ? selectedClient?.email : email)?.trim() || null;
  const envioFactura = useEnvioFacturaAlta(emailDeLaFicha, { sinCorreoVale: true });

  // Documento fiscal para factura (NIF/CIF/NIE/cédula/RFC) — opcional
  // Los datos de la persona para la factura (25/11): de la ficha si es un
  // cliente que ya existe, o los carga la gestora.
  const [fiscales, setFiscales] = useState<DatosFiscalesEnVenta>(DATOS_FISCALES_VACIOS);
  const porEnviar = useModoPorEnviar();
  useEffect(() => {
    const id = (mode === 'existing' || mode === 'otra_gestora') ? selectedClient?.id : null;
    if (!id) { setFiscales(DATOS_FISCALES_VACIOS); return; }
    let vivo = true;
    client.get<Record<string, unknown>>(`/leads/${id}`)
      .then((r) => { if (vivo) setFiscales(fiscalesDeLaFicha(r?.data)); })
      .catch(() => { /* se cargan a mano */ });
    return () => { vivo = false; };
  }, [mode, selectedClient?.id]);

  // Venta
  const [productoId, setProductoId] = useState<number | ''>('');
  const [productSearch, setProductSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [importeTotal, setImporteTotal] = useState<string>('');
  const [importePagado, setImportePagado] = useState<string>('');
  const [metodo, setMetodo] = useState('transferencia');
  const [fecha, setFecha] = useState(today);
  const [notas, setNotas] = useState('');
  // Inicio del curso pactado con el alumno (#767): con ella se programa la matrícula en Moodle.
  const [fechaInicio, setFechaInicio] = useState('');
  // Se ha pulsado «Registrar venta»: desde entonces, lo que falta se marca en su campo.
  const [intentado, setIntentado] = useState(false);
  // Obligatoria solo si el producto elegido tiene curso de Moodle (CRM#1036).
  const conCurso = useProductosConCurso(pid);
  const exigeFechaInicio = algunoConCurso(conCurso, [productoId || null]);

  // Pagos fraccionados (cuotas). Se activan al seleccionar metodo='fraccionado'.
  // Por defecto generamos N cuotas mensuales desde la fecha de pago, distribuyendo
  // el total a partes iguales (la última absorbe la diferencia para que sumen
  // exactamente el importe_total — contablemente correcto).
  const [numCuotas, setNumCuotas] = useState(3);
  const [fechaPrimeraCuota, setFechaPrimeraCuota] = useState(today);
  const [installments, setInstallments] = useState<Array<{ importe_previsto: string; fecha_vencimiento: string }>>([]);
  const [installmentsDirty, setInstallmentsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  // El alumno ya tiene una venta de este programa (CRM#898): la que existe y
  // lo que se iba a mandar, por si se crea igualmente.
  const [ventaExistente, setVentaExistente] = useState<{ venta: VentaExistente; body: Record<string, unknown> } | null>(null);
  // Venta registrada con algo cobrado: se dice qué pasa con la factura de ese
  // cobro y, con «Emitir desde la cola», se emite ya (CRM#1043).
  const [ventaConCobro, setVentaConCobro] = useState<number | null>(null);
  // Ficha parecida con venta o cobro (#1021/#1430): igual que ventaExistente
  // arriba, pero para otra ficha (no el mismo producto en el mismo lead).
  const [fichaParecida, setFichaParecida] = useState<{ fichas: FichaParecida[]; body: Record<string, unknown> } | null>(null);
  const [fusionarCon, setFusionarCon] = useState<FichaParecida | null>(null);
  useEffect(() => { if (!open) { setVentaExistente(null); setVentaConCobro(null); setFichaParecida(null); setFusionarCon(null); } }, [open]);

  useEffect(() => {
    if (!open) return;
    setMode(modoInicial || 'existing');
    setNombre(''); setEmail(''); setTelefono('');
    setClientSearch(''); setClientResults([]); setSelectedClient(null);
    setFiscales(DATOS_FISCALES_VACIOS);
    setProductoId(''); setProductSearch('');
    setImporteTotal(''); setImportePagado(''); setMetodo('transferencia');
    setFecha(today); setNotas('');
    setFechaInicio(''); setIntentado(false);
  }, [open, today]);

  // SI LA BUSQUEDA DEJA UNA SOLA, SE ELIGE SOLA.
  //
  // Es lo que la gente espera al escribir el nombre entero: Ana escribio
  // «Curso de Escritura Terapéutica y Narrativa», que solo casa con una, y aun
  // asi el desplegable seguia en «— Selecciona —» y la venta no se dejaba
  // registrar.
  useEffect(() => {
    if (!productSearch.trim()) return;
    const hay = products.filter((p) => sinTildes(p.nombre).includes(sinTildes(productSearch)));
    if (hay.length === 1 && productoId !== hay[0].id) setProductoId(hay[0].id);
  }, [productSearch, products]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Productos del proyecto
  useEffect(() => {
    if (!open || !pid) return;
    client.get<Product[]>('/products', { params: { projectId: pid, limit: 500 } })
      .then((r) => setProducts(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setProducts([]));
  }, [open, pid]);

  // Búsqueda debounced de clientes existentes (leads convertidos del proyecto)
  useEffect(() => {
    if ((mode !== 'existing' && mode !== 'otra_gestora') || !open || !pid) return;
    if (clientSearch.trim().length < 2) { setClientResults([]); return; }
    const handle = setTimeout(() => {
      setSearching(true);
      client.get<LeadLite[]>('/leads', {
        params: {
          projectId: pid,
          // En «de otra gestora» se busca entre TODOS: es un prospecto al que
          // se le registra la venta, no un cliente que ya compro.
          ...(mode === 'existing' ? { status: 'convertido' } : {}),
          search: clientSearch.trim(), limit: 20,
        },
      })
        .then((r) => setClientResults(Array.isArray(r?.data) ? r.data : []))
        .catch(() => setClientResults([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => clearTimeout(handle);
  }, [mode, open, pid, clientSearch]);

  const productoSel = products.find((p) => p.id === productoId);
  useEffect(() => {
    if (productoSel && !importeTotal && productoSel.precio) setImporteTotal(String(productoSel.precio));
  }, [productoSel?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Helpers para pagos fraccionados (cuotas)
  function addMonths(isoDate: string, months: number): string {
    return sumarMeses(isoDate, months);
  }
  function distributeInstallments(total: number, n: number, fechaInicio: string): Array<{ importe_previsto: string; fecha_vencimiento: string }> {
    if (!isFinite(total) || total <= 0 || n < 2) return [];
    const cuotaBase = Math.round((total / n) * 100) / 100;
    const result = [];
    for (let i = 0; i < n; i++) {
      const importe = i === n - 1
        ? Math.round((total - cuotaBase * (n - 1)) * 100) / 100
        : cuotaBase;
      result.push({ importe_previsto: String(importe), fecha_vencimiento: addMonths(fechaInicio, i) });
    }
    return result;
  }
  // Regenerar cuotas cuando cambien total / N / fecha inicio (si el user no las
  // ha editado a mano).
  useEffect(() => {
    if (metodo !== 'fraccionado') return;
    if (installmentsDirty) return;
    const totalNum = parseFloat(importeTotal);
    if (!totalNum || totalNum <= 0 || numCuotas < 2) { setInstallments([]); return; }
    setInstallments(distributeInstallments(totalNum, numCuotas, fechaPrimeraCuota));
  }, [metodo, importeTotal, numCuotas, fechaPrimeraCuota, installmentsDirty]);
  // Si cambia metodo a fraccionado, inicializa la fecha de primera cuota con la fecha del pago.
  useEffect(() => {
    if (metodo === 'fraccionado') {
      setFechaPrimeraCuota(fecha);
      setInstallmentsDirty(false);
    }
  }, [metodo]); // eslint-disable-line react-hooks/exhaustive-deps

  const installmentsSum = installments.reduce((acc, it) => acc + (parseFloat(it.importe_previsto) || 0), 0);
  const installmentsMismatch = metodo === 'fraccionado' && installments.length > 0
    && Math.abs(installmentsSum - parseFloat(importeTotal || '0')) > 0.01;

  if (!open) return null;

  // Sin tildes y sin mayusculas: «terapeutica» tiene que encontrar
  // «Terapéutica». Nadie escribe las tildes en un buscador.
  const productosFiltrados = productSearch.trim()
    ? products.filter((p) => sinTildes(p.nombre).includes(sinTildes(productSearch)))
    : products;
  const isRetroactiva = fecha < today;
  // CRM-ISEIE#951 (gemela de CRM#1337): el prospecto elegido en «cliente
  // existente» es de otra gestora (o de una que ya no está). `activo` decide
  // si el aviso es ámbar (puede guardarse igual) o rojo (lo recomendado es
  // tomarlo).
  const conflictoGestora = mode === 'existing' && selectedClient?.responsable_id
    && selectedClient.responsable_id !== user?.id
    ? { nombre: selectedClient.responsable_nombre || 'otra gestora', activo: selectedClient.responsable_activo !== false }
    : null;

  function selectClient(c: LeadLite) {
    setSelectedClient(c);
    setNombre(c.nombre || '');
    setEmail(c.email || '');
    setTelefono(c.telefono || '');
    setClientSearch('');
    setClientResults([]);
  }
  function clearSelectedClient() {
    setSelectedClient(null);
    setNombre(''); setEmail(''); setTelefono('');
  }

  function validarYConstruirBody(): Record<string, unknown> | null {
    // Cada aviso dice qué falta y dónde ponerlo, no solo «requerido»; y si
    // faltan varias cosas, todas de una vez (#106).
    const faltan: Falta[] = [];
    if (!pid) faltan.push({ title: 'Selecciona un proyecto', description: 'Una venta es de un proyecto concreto: elígelo en la barra lateral.', que: 'el proyecto (en la barra lateral)' });
    if ((mode === 'existing' || mode === 'otra_gestora') && !selectedClient) {
      faltan.push({ title: 'Selecciona un cliente', description: 'Búscalo por nombre, email o teléfono.', que: 'el cliente (búscalo por nombre, email o teléfono)' });
    }
    // Sin gestora basta el nombre: esta venta se registra justo cuando no hay
    // nada mas, y pedir un correo inventado es peor que no pedir nada.
    if ((mode === 'new' || mode === 'sin_gestora') && !nombre.trim()) {
      faltan.push({ title: 'Falta el nombre del cliente', description: 'Escríbelo en «Nombre del cliente».', que: 'el nombre en «Nombre del cliente»' });
    }
    // Un NIF de relleno o con la letra mal no se guarda (CRM#1396).
    const nifMal = errorDelNif(fiscales);
    if (nifMal) faltan.push({ title: 'Revisa el documento de la persona', description: nifMal, que: 'un documento válido en «Documento (NIF / DNI / pasaporte)»' });
    if (mode === 'new' && !email.trim() && !telefono.trim()) {
      faltan.push({ title: 'Falta una forma de contacto', description: 'Pon el email o el teléfono del cliente: al menos uno de los dos.', que: 'el email o el teléfono' });
    }
    if (!productoId) {
      faltan.push({ title: 'Falta la formación', description: 'Elígela en la lista de «Producto» (puedes buscarla escribiendo encima).', que: 'la formación en «Producto»' });
    }
    const totalNum = parseFloat(importeTotal);
    if (!totalNum || totalNum <= 0) {
      faltan.push({ title: 'Falta el importe total', description: 'Escribe en «Importe total» una cantidad mayor que 0.', que: 'el importe en «Importe total»' });
    }
    const sinFechaInicio = faltaFechaInicio(fechaInicio, exigeFechaInicio);
    if (sinFechaInicio) faltan.push(sinFechaInicio);
    setIntentado(true);
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return null; }
    const faltaEnvio = envioFactura.falta();
    if (faltaEnvio) { toast({ ...faltaEnvio, variant: 'destructive' }); return null; }
    const pagadoNum = importePagado === '' ? totalNum : parseFloat(importePagado);
    // «Por enviar» (ISEIE): con cobro, la factura sale con estos datos y administración la verifica.
    // Sin los datos fiscales (DNI, dirección…) el cobro se carga igual (Diego,
    // 09/12/2026): la factura se emite y pide «Completar datos» antes de salir.
    if (pagadoNum < 0 || pagadoNum > totalNum) {
      toast({ title: 'El importe pagado no cuadra', description: `Tiene que estar entre 0 y el importe total (${totalNum.toFixed(2)}). Si lo dejas vacío, se toma el total.`, variant: 'destructive' }); return null;
    }
    // Validación específica de cuotas
    if (metodo === 'fraccionado') {
      if (installments.length < 2) {
        toast({ title: 'Cuotas requeridas', description: 'Configura al menos 2 cuotas o cambia el método.', variant: 'destructive' });
        return null;
      }
      if (installmentsMismatch) {
        toast({ title: 'Las cuotas no suman el total', description: `Suma actual: ${installmentsSum.toFixed(2)} · Total: ${totalNum.toFixed(2)}`, variant: 'destructive' });
        return null;
      }
      for (const [i, it] of installments.entries()) {
        const imp = parseFloat(it.importe_previsto);
        if (!isFinite(imp) || imp <= 0) {
          toast({ title: `A la cuota ${i + 1} le falta el importe`, description: 'Cada cuota necesita un importe mayor que 0. Corrígelo en el plan de cuotas.', variant: 'destructive' });
          return null;
        }
        if (!it.fecha_vencimiento) {
          toast({ title: `A la cuota ${i + 1} le falta la fecha`, description: 'Elige su vencimiento en el plan de cuotas.', variant: 'destructive' });
          return null;
        }
      }
    }

    const body: Record<string, unknown> = {
      project_id: pid,
      producto_interes_id: productoId,
      importe_total: totalNum,
      importe_pagado: pagadoNum,
      metodo_pago: metodo,
      fecha_pago: fecha,
      fecha_inicio: fechaInicio || null,
      notas: notas.trim() || null,
      // Sin la factura automática encendida, no va (undefined).
      envio_factura: envioFactura.cuerpo(),
    };
    if (metodo === 'fraccionado' && installments.length >= 2) {
      body.installments = installments.map(it => ({
        importe_previsto: parseFloat(it.importe_previsto),
        fecha_vencimiento: it.fecha_vencimiento,
      }));
    }
    if (mode === 'sin_gestora') body.sin_gestora = true;
    // De otra gestora: el prospecto elegido y, fijada en la venta, la
    // persona que lo lleva. Fijarla importa: si manana reasignan el
    // prospecto, la venta tiene que seguir siendo de quien la hizo.
    if (mode === 'otra_gestora' && selectedClient) {
      body.lead_id = selectedClient.id;
      if (selectedClient.responsable_id) body.vendedora_id = selectedClient.responsable_id;
    }
    if (mode === 'existing' && selectedClient) {
      body.lead_id = selectedClient.id;
    } else {
      body.nombre = nombre.trim();
      body.email = email.trim() || null;
      body.telefono = telefono.trim() || null;
    }
    if (fiscales.nif.trim()) body.identificacion_fiscal = fiscales.nif.trim();
    if (fiscales.direccion.trim()) body.direccion_fiscal = fiscales.direccion.trim();
    const datosFiscales = aDatosFiscales(fiscales);
    if (datosFiscales) body.datos_fiscales = datosFiscales;
    return body;
  }

  /**
   * `tomar`: «Asignármela y registrar la venta» (CRM-ISEIE#951, gemela de
   * CRM#1337) — el prospecto es de otra gestora (o de una que ya no está) y
   * quien registra se lo queda, en el mismo paso que la venta.
   */
  async function handleSave(opciones: { tomar?: boolean } = {}) {
    const body = validarYConstruirBody();
    if (!body) return;
    if (opciones.tomar) {
      body.tomar_prospecto = true;
      if (user?.id) body.vendedora_id = user.id;
    }
    setSaving(true);
    try {
      await registrar(body);
    } catch (err: unknown) {
      // Ya tiene una venta de este programa: se pregunta, no se crea a ciegas.
      const ya = ventaYaExistente(err);
      if (ya) {
        setVentaExistente({ venta: ya, body });
        return;
      }
      // Ficha parecida con venta o cobro (#1021/#1430): se avisa ANTES de
      // crear nada, igual que arriba.
      const fichas = fichaParecidaDeError(err);
      if (fichas) {
        setFichaParecida({ fichas, body });
        return;
      }
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo registrar la venta', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  async function registrar(body: Record<string, unknown>) {
    const res = await client.post<{ sale_id: number; lead_id: number; retroactiva: boolean; duplicado: boolean }>('/ventas', body);
    const data = res.data;
    const desc = mode === 'existing'
      ? `Venta añadida al cliente existente${data.retroactiva ? ' (histórica)' : ''}`
      : (data.retroactiva ? `Venta histórica registrada (${fecha})${data.duplicado ? ' — sobre cliente existente' : ''}` : `Venta registrada${data.duplicado ? ' — sobre cliente existente' : ''}`);
    toast({ title: 'Venta creada', description: desc });
    onSaved?.(data);
    if (Number(body.importe_pagado) > 0 && data?.sale_id) setVentaConCobro(data.sale_id);
    else onClose();
  }

  // «Crear otra venta igualmente»: lo mismo, con `forzar`. El servidor apunta quién.
  async function crearIgualmente() {
    if (!ventaExistente) return;
    try {
      await registrar({ ...ventaExistente.body, forzar: true });
      setVentaExistente(null);
    } catch (err: unknown) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo registrar la venta', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  // «Crear la venta igualmente» pese al aviso de ficha parecida: reenvía con
  // `forzar_ficha_parecida`, igual que `crearIgualmente` arriba con `forzar`.
  async function crearFichaParecidaIgualmente() {
    if (!fichaParecida) return;
    try {
      await registrar({ ...fichaParecida.body, forzar_ficha_parecida: true });
      setFichaParecida(null);
    } catch (err: unknown) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo registrar la venta', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  if (ventaConCobro) {
    return (
      <Portal>
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
          <div role="dialog" aria-modal="true" className="relative bg-card rounded-lg border border-border w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-base">Venta registrada</h3>
              <button onClick={onClose} aria-label="Cerrar" className="p-1 rounded hover:bg-muted text-muted-foreground"><X size={18} /></button>
            </div>
            <EmitirFacturaCobro conversionId={ventaConCobro} />
            <QueEsCadaUna />
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="h-9 px-4 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">Cerrar</button>
            </div>
          </div>
        </div>
      </Portal>
    );
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
        <div role="dialog" aria-modal="true" className="relative bg-card rounded-lg border border-border w-full max-w-lg flex flex-col max-h-[90vh]">
          <div className="px-5 py-4 border-b border-border flex items-start gap-3">
            <div className="w-9 h-9 rounded-md bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
              <Receipt size={18} weight="regular" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-base">Registrar venta</h3>
              <p className="text-xs text-muted-foreground">
                Por la fecha que pongas se considera <strong>histórica</strong> (anterior a hoy) o <strong>del día</strong>.
              </p>
            </div>
            <button onClick={onClose} className="p-1 rounded hover:bg-muted text-muted-foreground"><X size={18} /></button>
          </div>

          <div className="p-5 space-y-4 overflow-y-auto">

            {/* Cliente existente o nuevo. Solo en la venta propia: en los
                otros modos ya lo dijo el desplegable del boton. */}
            {(mode === 'existing' || mode === 'new') && (
            <div className="bg-muted/40 p-1 rounded-lg grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => { setMode('existing'); clearSelectedClient(); }}
                className={`h-9 rounded-md text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${mode === 'existing' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <UserCheck size={14} weight="bold" /> Cliente existente
              </button>
              <button
                type="button"
                onClick={() => { setMode('new'); clearSelectedClient(); }}
                className={`h-9 rounded-md text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${mode === 'new' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <UserPlus size={14} weight="bold" /> Cliente nuevo
              </button>
            </div>
            )}
            {/* MODO: cliente existente */}
            {mode === 'existing' && (
              <div className="space-y-3">
                {!selectedClient ? (
                  <div>
                    <Field label="Buscar cliente" required htmlFor="venta-buscar-cliente">
                      <div className="relative">
                        <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input autoComplete="off"
                          id="venta-buscar-cliente"
                          autoFocus
                          value={clientSearch}
                          onChange={(e) => setClientSearch(e.target.value)}
                          placeholder="Nombre, email o teléfono…"
                          className={`${inputClass} pl-9`}
                        />
                      </div>
                    </Field>
                    {clientSearch.trim().length > 0 && clientSearch.trim().length < 2 && (
                      <p className="mt-1 px-1 text-xs text-muted-foreground">Escribe al menos 2 caracteres…</p>
                    )}
                    {searching && <p className="mt-1 px-1 text-xs text-muted-foreground">Buscando…</p>}
                    {!searching && clientSearch.trim().length >= 2 && clientResults.length === 0 && (
                      <p className="mt-1 px-1 text-xs text-muted-foreground">
                        No se encontraron clientes. ¿Quizás es <button type="button" onClick={() => setMode('new')} className="text-primary font-semibold hover:underline">un cliente nuevo</button>?
                      </p>
                    )}
                    {clientResults.length > 0 && (
                      <div className="mt-1.5 border border-border rounded-md max-h-48 overflow-y-auto">
                        {clientResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectClient(c)}
                            className="w-full text-left px-3 py-2 hover:bg-muted text-sm border-b last:border-0 border-border"
                          >
                            <p className="font-medium truncate">{c.nombre || '— sin nombre —'}</p>
                            <p className="text-[11px] text-muted-foreground truncate">{c.email || '—'} {c.telefono ? `· ${c.telefono}` : ''}</p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={`rounded-md border p-3 flex items-start gap-3 ${
                    conflictoGestora
                      ? (conflictoGestora.activo ? 'bg-warning-soft border-warning/30' : 'bg-destructive-soft border-destructive/30')
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
                  }`}>
                    <UserCheck size={20} weight="duotone" className={`flex-shrink-0 mt-0.5 ${
                      conflictoGestora ? (conflictoGestora.activo ? 'text-warning' : 'text-destructive') : 'text-emerald-600'
                    }`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{selectedClient.nombre || '— sin nombre —'}</p>
                      <p className="text-xs text-muted-foreground truncate">{selectedClient.email || '—'} {selectedClient.telefono ? `· ${selectedClient.telefono}` : ''}</p>
                      {conflictoGestora ? (
                        <>
                          <p className={`text-xs mt-0.5 ${conflictoGestora.activo ? 'text-warning-soft-foreground' : 'text-destructive-soft-foreground'}`}>
                            Esta alumna es de <strong>{conflictoGestora.nombre}</strong>
                            {conflictoGestora.activo
                              ? ': la venta saldrá a su nombre.'
                              : ', que ya no está activa: la venta saldría a su nombre si no la tomas.'}
                          </p>
                          <button type="button" onClick={() => handleSave({ tomar: true })} disabled={saving}
                            className="mt-1.5 h-8 px-3 rounded-md bg-primary text-white text-xs font-semibold hover:bg-primary/90 disabled:opacity-50">
                            Asignármela y registrar la venta
                          </button>
                        </>
                      ) : (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">Cliente seleccionado — se le añadirá una nueva venta.</p>
                      )}
                    </div>
                    <button type="button" onClick={clearSelectedClient} className="text-xs text-muted-foreground hover:text-foreground underline flex-shrink-0">
                      Cambiar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* MODO: venta de otra gestora. Diego, 25/09: «que en este caso
                seleccione el prospecto y haga ese proceso».

                Se busca entre TODOS los prospectos, no solo los convertidos: el
                caso es justo ese, alguien que todavía no ha comprado. Y la
                venta queda de quien lo lleva, no de quien la está tecleando. */}
            {mode === 'otra_gestora' && (
              <div className="space-y-3">
                {!selectedClient ? (
                  <div>
                    <Field label="Buscar el prospecto" required htmlFor="venta-buscar-prospecto">
                      <div className="relative">
                        <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input autoComplete="off"
                          id="venta-buscar-prospecto"
                          autoFocus
                          value={clientSearch}
                          onChange={(e) => setClientSearch(e.target.value)}
                          placeholder="Nombre, correo o teléfono…"
                          className={`${inputClass} pl-9`}
                        />
                      </div>
                    </Field>
                    {searching && <p className="mt-1 px-1 text-xs text-muted-foreground">Buscando…</p>}
                    {!searching && clientSearch.trim().length >= 2 && clientResults.length === 0 && (
                      <p className="mt-1 px-1 text-xs text-muted-foreground">No se encontró ningún prospecto con eso.</p>
                    )}
                    {clientResults.length > 0 && (
                      <div className="mt-1.5 border border-border rounded-md max-h-48 overflow-y-auto">
                        {clientResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => selectClient(c)}
                            className="w-full text-left px-3 py-2 hover:bg-muted text-sm border-b last:border-0 border-border"
                          >
                            <p className="font-medium truncate">{c.nombre || '— sin nombre —'}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {c.email || '—'} {c.telefono ? `· ${c.telefono}` : ''}
                              {' · '}{c.responsable_nombre || 'sin gestora'}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 rounded-md p-3 flex items-start gap-3">
                    <UserCheck size={20} weight="duotone" className="text-sky-600 flex-shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{selectedClient.nombre || '— sin nombre —'}</p>
                      <p className="text-xs text-muted-foreground truncate">{selectedClient.email || '—'} {selectedClient.telefono ? `· ${selectedClient.telefono}` : ''}</p>
                      {selectedClient.responsable_nombre ? (
                        <p className="text-xs text-sky-700 dark:text-sky-400 mt-0.5">
                          Esta venta será de <strong>{selectedClient.responsable_nombre}</strong>, que es quien lleva el prospecto.
                        </p>
                      ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                          Este prospecto no tiene gestora, así que la venta no será de nadie.
                        </p>
                      )}
                    </div>
                    <button type="button" onClick={clearSelectedClient} className="text-xs text-muted-foreground hover:text-foreground underline flex-shrink-0">
                      Cambiar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* MODO: venta sin gestora. Pide lo mismo que «cliente nuevo» pero
                con el nombre solo basta, y avisa de en que se nota. */}
            {mode === 'sin_gestora' && (
              <div className="space-y-3">
                <p className="rounded-md border border-amber-300/60 bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                  Esta venta <strong>no se le asigna a nadie</strong>: no cuenta en los
                  números de ninguna gestora ni avanza el reparto de prospectos. Con el
                  nombre basta.
                </p>
                <Field label="Nombre del cliente" required htmlFor="venta-nombre">
                  <input autoComplete="off" id="venta-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputClass} />
                </Field>
                <FilaCampos>
                  <Field label="Email" htmlFor="venta-email">
                    <input autoComplete="off" id="venta-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      placeholder="opcional" className={inputClass} />
                  </Field>
                  <Field label="Teléfono" htmlFor="venta-telefono">
                    <input autoComplete="off" id="venta-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)}
                      placeholder="opcional" className={inputClass} />
                  </Field>
                </FilaCampos>
              </div>
            )}

            {/* MODO: cliente nuevo */}
            {mode === 'new' && (
              <div className="space-y-3">
                <Field label="Nombre del cliente" required htmlFor="venta-nombre">
                  <input autoComplete="off" id="venta-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputClass} />
                </Field>
                <FilaCampos>
                  <Field label="Email" hint="Hace falta el email o el teléfono" htmlFor="venta-email">
                    <input autoComplete="off" id="venta-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                      placeholder="correo@ejemplo.com" className={inputClass} />
                  </Field>
                  <Field label="Teléfono" hint="Hace falta el teléfono o el email" htmlFor="venta-telefono">
                    <input autoComplete="off" id="venta-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)}
                      placeholder="+34..." className={inputClass} />
                  </Field>
                </FilaCampos>
              </div>
            )}

            {/* Datos fiscales (opcionales, común a ambos modos) */}
            <div className="space-y-2">
              <DatosFiscalesVenta value={fiscales} onChange={setFiscales} idBase="venta-fiscales"
                obligatorios={porEnviar === true && (importePagado === '' || parseFloat(importePagado) > 0)} />
            </div>

            {/* Producto + importes (común a ambos modos) */}
            <div className="border-t border-border pt-3 space-y-3">
              <div>
                <Field label="Producto" required htmlFor="venta-producto">
                  <div className="space-y-1.5">
                    <input autoComplete="off" value={productSearch} onChange={(e) => setProductSearch(e.target.value)}
                      placeholder="Buscar producto…" aria-label="Buscar producto"
                      className={inputClass} />
                    {/* El desplegable del CRM, como el resto (#106, #134). */}
                    <Select<number | ''>
                      id="venta-producto"
                      value={productoId}
                      onChange={setProductoId}
                      ariaLabel="Producto"
                      options={[
                        { value: '', label: 'Elige la formación…' },
                        ...productosFiltrados.map((p) => ({
                          value: p.id,
                          label: `${p.nombre}${p.precio ? ` (${p.precio} ${p.moneda || ''})` : ''}`,
                        })),
                      ]}
                    />
                  </div>
                </Field>
                {/* Que se sepa siempre en que punto esta: la caja de arriba
                    solo filtra, y sin esto un desplegable vacio no dice si no
                    hay formaciones, si no casa la busqueda, o si falta elegir
                    el proyecto. */}
                <p className="mt-1 px-1 text-xs text-muted-foreground">
                  {!pid
                    ? 'Elige antes el proyecto: las formaciones son suyas.'
                    : products.length === 0
                      ? 'Cargando las formaciones…'
                      : productosFiltrados.length === 0
                        ? <span className="text-amber-700 dark:text-amber-400">No hay ninguna formación con ese texto. Prueba con menos palabras.</span>
                        : productoId
                          ? 'Formación elegida.'
                          : `${productosFiltrados.length} ${productosFiltrados.length === 1 ? 'formación' : 'formaciones'} — elige una en la lista de arriba.`}
                </p>
              </div>

              <FechaInicioCurso id="venta-fecha-inicio" value={fechaInicio}
                onChange={setFechaInicio} intentado={intentado}
                required={exigeFechaInicio} sinProducto={!productoId} />

              <FilaCampos>
                <Field label="Importe total" required htmlFor="venta-importe-total">
                  <input autoComplete="off" id="venta-importe-total" type="number" min="0" step="0.01" value={importeTotal}
                    onChange={(e) => setImporteTotal(e.target.value)} className={inputClass} />
                </Field>
                {/* «Por defecto: igual al total» iba de texto de ejemplo dentro
                    del campo y en el móvil salía cortado (#134): va debajo. */}
                <Field label="Importe pagado" htmlFor="venta-importe-pagado"
                  hint={importeTotal ? `Si lo dejas vacío, se toma el total (${importeTotal}).` : 'Si lo dejas vacío, se toma el total.'}>
                  <input autoComplete="off" id="venta-importe-pagado" type="number" min="0" step="0.01" value={importePagado}
                    onChange={(e) => setImportePagado(e.target.value)} className={inputClass} />
                </Field>
              </FilaCampos>

              <FilaCampos>
                <Field label="Método de pago" htmlFor="venta-metodo">
                  <Select<string>
                    id="venta-metodo"
                    value={metodo}
                    onChange={setMetodo}
                    ariaLabel="Método de pago"
                    options={PAYMENT_METHODS}
                  />
                </Field>
                <Field label="Fecha de pago" required htmlFor="venta-fecha"
                  hint={isRetroactiva ? 'Anterior a hoy: la venta se registra como histórica.' : undefined}>
                  <input id="venta-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} max={today}
                    className={inputClass} />
                </Field>
              </FilaCampos>

              {/* Cuotas — solo cuando método es fraccionado */}
              {metodo === 'fraccionado' && (
                <div className="space-y-3 p-3 rounded-md border border-border bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Plan de cuotas</span>
                    <button type="button"
                      onClick={() => { setInstallmentsDirty(false); }}
                      className="text-xs text-primary hover:underline">
                      Auto-distribuir
                    </button>
                  </div>
                  <FilaCampos>
                    <Field label="N° de cuotas" htmlFor="venta-num-cuotas">
                      <input autoComplete="off" id="venta-num-cuotas" type="number" min={2} max={36} value={numCuotas}
                        onChange={(e) => { setNumCuotas(parseInt(e.target.value) || 2); setInstallmentsDirty(false); }}
                        className={inputClass} />
                    </Field>
                    <Field label="1ª fecha de vencimiento" htmlFor="venta-primera-cuota">
                      <input id="venta-primera-cuota" type="date" value={fechaPrimeraCuota}
                        onChange={(e) => { setFechaPrimeraCuota(e.target.value); setInstallmentsDirty(false); }}
                        className={inputClass} />
                    </Field>
                  </FilaCampos>
                  {installments.length > 0 && (
                    <div className="space-y-1.5">
                      {/* En el móvil cada cuota va en dos líneas (fecha arriba,
                          importe debajo) y la cabecera sobra: los campos dicen
                          qué son. En pantalla ancha, una línea por cuota (#106). */}
                      <div className="hidden sm:grid grid-cols-[40px_1fr_1fr] gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                        <span>#</span><span>Vencimiento</span><span className="text-right">Importe €</span>
                      </div>
                      {installments.map((it, idx) => (
                        <div key={idx} className="grid grid-cols-[2rem_1fr] sm:grid-cols-[40px_1fr_1fr] gap-2 items-center">
                          <span className="text-xs text-muted-foreground px-1">{idx + 1}</span>
                          <input type="date" value={it.fecha_vencimiento}
                            aria-label={`Vencimiento de la cuota ${idx + 1}`}
                            onChange={(e) => {
                              const next = [...installments];
                              next[idx] = { ...next[idx], fecha_vencimiento: e.target.value };
                              setInstallments(next); setInstallmentsDirty(true);
                            }}
                            className={`${inputClass} min-w-0`} />
                          <input autoComplete="off" type="number" min="0" step="0.01" value={it.importe_previsto}
                            aria-label={`Importe de la cuota ${idx + 1}`}
                            onChange={(e) => {
                              const next = [...installments];
                              next[idx] = { ...next[idx], importe_previsto: e.target.value };
                              setInstallments(next); setInstallmentsDirty(true);
                            }}
                            className={`${inputClass} min-w-0 text-right col-start-2 sm:col-start-auto`} />
                        </div>
                      ))}
                      <div className={`text-xs text-right pt-1 ${installmentsMismatch ? 'text-red-600 font-semibold' : 'text-muted-foreground'}`}>
                        Suma: {installmentsSum.toFixed(2)} € · Total: {(parseFloat(importeTotal) || 0).toFixed(2)} €
                        {installmentsMismatch && ' ⚠ no coinciden'}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {envioFactura.visible && (
                <EnvioFacturaCampos value={envioFactura.envio} onChange={envioFactura.setEnvio}
                  emailFicha={emailDeLaFicha} idBase="registrar-envio-factura" sinCorreoVale />
              )}
              <Field label="Notas (opcional)" htmlFor="venta-notas">
                <textarea autoComplete="off" id="venta-notas" value={notas} onChange={(e) => setNotas(e.target.value)} rows={2}
                  placeholder="Comentarios sobre la venta…"
                  className={textareaClass} />
              </Field>
            </div>
          </div>

          <div className="flex justify-end gap-2 p-4 border-t border-border bg-muted/20">
            <button onClick={onClose} disabled={saving}
              className="h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50">
              Cancelar
            </button>
            <button onClick={() => handleSave()} disabled={saving}
              className="h-9 px-4 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
              {saving ? 'Guardando…' : 'Registrar venta'}
            </button>
          </div>
        </div>
      </div>
      <VentaYaExisteAviso
        venta={ventaExistente?.venta ?? null}
        onCancelar={() => setVentaExistente(null)}
        onCrearIgualmente={crearIgualmente}
        onCobroApuntado={() => { setVentaExistente(null); onClose(); }}
      />
      {fichaParecida && (() => {
        const ETIQUETA_MOTIVO: Record<FichaParecida['motivo'], string> = {
          correo: 'mismo correo',
          telefono: 'mismo teléfono',
          nombre_curso: 'mismo nombre y curso',
        };
        // Fusionar solo tiene sentido si ya hay una ficha propia con la que
        // fusionar (cliente existente/otra gestora): con cliente nuevo
        // todavía no existe ninguna.
        const puedeFusionar = (mode === 'existing' || mode === 'otra_gestora') && !!selectedClient;
        return (
          <Portal>
            <div className="fixed inset-0 !m-0 z-[90] flex items-center justify-center p-4">
              <div className="fixed inset-0 !m-0 bg-black/50 backdrop-blur-sm" onClick={() => setFichaParecida(null)} />
              <div role="alertdialog" aria-modal="true" className="relative bg-card rounded-lg border border-warning/30 w-full max-w-md p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-md bg-warning-soft text-warning-soft-foreground flex items-center justify-center flex-shrink-0">
                    <Warning size={18} weight="bold" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-base">Ficha parecida con venta o cobro</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Hay otra ficha que ya tiene una venta o un cobro. Revisa si es la misma persona antes de seguir.
                    </p>
                  </div>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {fichaParecida.fichas.map((f) => (
                    <div key={f.id} className="rounded-md border border-warning/30 bg-warning-soft p-3 space-y-1.5">
                      <p className="text-sm font-semibold truncate">{f.nombre || 'Sin nombre'}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {f.de_otra_gestora ? 'De otra gestora' : <>{f.email || '—'} {f.telefono ? `· ${f.telefono}` : ''}</>}
                      </p>
                      <p className="text-xs text-warning-soft-foreground">
                        {ETIQUETA_MOTIVO[f.motivo]} · ya tiene {[f.tiene_venta && 'venta', f.tiene_cobro && 'cobro'].filter(Boolean).join(' y ')}
                      </p>
                      <div className="flex items-center gap-3 pt-0.5">
                        {!f.de_otra_gestora && (
                          <Link to={`/prospectos/${f.id}`} target="_blank" rel="noreferrer" className="text-xs text-primary font-semibold hover:underline">
                            Ver ficha
                          </Link>
                        )}
                        {puedeFusionar && (
                          <button type="button" onClick={() => setFusionarCon(f)}
                            className="text-xs font-semibold text-warning-soft-foreground hover:underline inline-flex items-center gap-1">
                            <GitMerge size={13} weight="bold" /> Fusionar antes
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  <button type="button" onClick={crearFichaParecidaIgualmente} disabled={saving}
                    className="h-9 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
                    {saving ? 'Creando…' : 'Crear la venta igualmente'}
                  </button>
                  <button type="button" onClick={() => setFichaParecida(null)} disabled={saving}
                    className="h-9 rounded-md border border-border text-sm hover:bg-muted disabled:opacity-50">
                    Revisar
                  </button>
                </div>
              </div>
            </div>
            {/* z-[95] en un contenedor propio: MergeLeadDialog pinta con su
                z-[80] interno, que si no, queda tapado por este aviso (z-[90]),
                hermano suyo dentro del mismo Portal. */}
            <div className="relative z-[95]">
              <MergeLeadDialog
                open={!!fusionarCon}
                winner={selectedClient ? { id: selectedClient.id, nombre: selectedClient.nombre || '—' } : null}
                projectId={pid ?? null}
                initialLoserId={fusionarCon?.id ?? null}
                onClose={() => setFusionarCon(null)}
                onMerged={() => {
                  const id = fusionarCon?.id;
                  setFusionarCon(null);
                  setFichaParecida((prev) => {
                    if (!prev) return prev;
                    const restantes = prev.fichas.filter((f) => f.id !== id);
                    return restantes.length ? { ...prev, fichas: restantes } : null;
                  });
                }}
              />
            </div>
          </Portal>
        );
      })()}
    </Portal>
  );
}