import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, FloppyDisk, MagnifyingGlass, User, Buildings, Money } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import client from '@/shared/api/client';
import { CURRENCIES } from '../currencies';
import { invoicesApi, NO_SE_CAMBIA_EMITIDA } from '../api/invoices.api';
import AvisoFechaEnOrden, { motivoFueraDeOrden, type MargenFecha, type HuecoSerie } from '../components/AvisoFechaEnOrden';
import type { Issuer, InvoiceItem, CambioFecha } from '../api/invoices.api';
import { emitirPreguntandoSiPasa } from '../lib/masQueLoCobrado';
import { conversionsApi, type Conversion } from '@/modules/conversions/api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';

import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import Select from '@/shared/components/ui/Select';
// Si el servidor no manda una lista, la pantalla no se cae: se queda
// vacia y se dice. (#113, el arreglo de las once pantallas en blanco.)
import { lista } from '@/shared/lib/lista';
import usePermission from '@/shared/hooks/usePermission';
import { paisDelCliente } from '../lib/paisDelCliente';
import { errorNifEscrito, limpiarNif } from '@/shared/lib/nifCliente';

type Tipo = 'persona' | 'empresa' | 'contado';
interface LeadHit { id: number; nombre: string; email?: string | null; telefono?: string | null }


const CAMPO_CAMBIO_LABEL: Record<string, string> = { fecha_emision: 'Fecha de emisión', fecha_pago: 'Fecha de pago', numero: 'Número' };
function enHoraDeMadrid(fecha: string | null | undefined): string {
  if (!fecha) return '—';
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return fecha;
  return d.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function lineaDelCambio(c: CambioFecha): string {
  const quien = c.usuario_nombre ? ` por ${c.usuario_nombre}` : '';
  const cuando = ` el ${enHoraDeMadrid(c.creado_at)}`;
  const campo = CAMPO_CAMBIO_LABEL[c.campo] || c.campo;
  return `${campo}: de ${c.valor_anterior ?? '—'} a ${c.valor_nuevo ?? '—'}${quien}${cuando}`;
}

export default function InvoiceCreatePage() {
  const { activeProject, projects } = useProjectContext() as {
    activeProject: { id?: number; nombre?: string; sociedad_emisora_id?: number | null };
    projects: Array<{ id: number; nombre: string; sociedad_emisora_id?: number | null }>;
  };
  // Proyecto de la factura: se puede cambiar aquí sin salir del formulario. Manda
  // sobre TODO (cliente/leads, catálogo de cursos, emisores, régimen fiscal).
  // Solo se ofrecen proyectos de la MISMA sociedad emisora (no se factura cruzado).
  const [projectId, setProjectId] = useState<number | null>(null);
  useEffect(() => {
    if (activeProject?.id && activeProject.id !== -1) setProjectId((p) => p ?? activeProject.id!);
  }, [activeProject?.id]);
  const pid = projectId ?? undefined;
  const socActual = (projects || []).find((p) => p.id === projectId)?.sociedad_emisora_id
    ?? activeProject?.sociedad_emisora_id ?? null;
  // Sin campus todavía, los de la empresa puesta arriba y ninguno más. Diego,
  // 10/10: «campus solo de esa empresa». Antes salían los de todas (#106).
  const delAmbito = useProyectosDelAmbito<{ id: number; nombre: string; sociedad_emisora_id?: number | null }>();
  const projectOptions = socActual == null
    ? delAmbito
    : (projects || []).filter((p) => p.sociedad_emisora_id === socActual);
  // Cambiar fechas de la factura: «Cambiar fechas» del catálogo (#423).
  const { can } = usePermission();
  const puedeFechas = can('facturas.editar_fechas');
  const navigate = useNavigate();
  const loc = useLocation();
  const invBase = loc.pathname.split('/facturas')[0];

  // Documento: factura (fiscal), proforma (presupuesto) o rectificativa (abono).
  // Deep-link ?tipo=proforma | ?tipo=rectificativa.
  const initTipo = new URLSearchParams(loc.search).get('tipo');
  const [docTipo, setDocTipo] = useState<'factura' | 'proforma' | 'rectificativa'>(
    initTipo === 'proforma' ? 'proforma' : initTipo === 'rectificativa' ? 'rectificativa' : 'factura'
  );
  const esProforma = docTipo === 'proforma';


  // Que el aviso diga QUE ha pasado, no «Error» a secas.
  //
  // El servidor manda `error`, y ademas `code` y —cuando es un fallo suyo y no
  // del formulario— una `ref` con la que encontrarlo en el registro. Antes se
  // enseñaba solo `error`, que en los fallos internos es siempre la misma frase
  // generica, asi que quien lo sufria no tenia nada que contar.
  function detalleDelError(x: unknown): string {
    const e = (x || {}) as { data?: Record<string, unknown>; error?: string; message?: string; code?: string; ref?: string };
    const d = (e.data || {}) as { error?: string; code?: string; ref?: string };
    const texto = d.error || e.error || e.message || 'No se ha podido guardar.';
    const code = d.code || e.code;
    const ref = d.ref || e.ref;
    return [texto, code ? `(${code})` : '', ref ? `· ref ${ref}` : ''].filter(Boolean).join(' ');
  }
  const esRect = docTipo === 'rectificativa';
  // Modo EDICIÓN (solo admin/superadmin): ?editId=X. Sirve tanto para borradores
  // como para CORREGIR una factura ya emitida/pagada (IVA, datos, concepto).
  const editId = new URLSearchParams(loc.search).get('editId');
  const [editEstado, setEditEstado] = useState<string | null>(null);
  // Una EMITIDA no se cambia (CRM#793): se enseña, pero no se guarda.
  const [editEmitida, setEditEmitida] = useState(false);
  // Si lo que se esta corrigiendo es un abono: cambia el rotulo y el signo.
  const [esAbono, setEsAbono] = useState(false);
  // Fechas de la factura (emisión y pago). Se editan aquí mismo, en el panel.
  // Solo para admins o usuarias con el permiso editar_fechas_factura.
  const [fechaEmision, setFechaEmision] = useState('');
  const [fechaPago, setFechaPago] = useState('');
  const [fechasIniciales, setFechasIniciales] = useState({ emision: '', pago: '' });
  const [margenFecha, setMargenFecha] = useState<MargenFecha>(null);
  const [cambiosFecha, setCambiosFecha] = useState<CambioFecha[]>([]);
  // Número y fecha en un solo guardado (Diego, 09/12/2026; en ISEIE lo hacen
  // Bárbara, Raquel y Daniela). Vacío = se queda el que tiene.
  const [numeroManual, setNumeroManual] = useState<string>('');
  const [numeroEditado, setNumeroEditado] = useState<number | null>(null);
  const [huecosSerie, setHuecosSerie] = useState<HuecoSerie[]>([]);
  // Con otro número, el margen de fechas es el del número NUEVO.
  useEffect(() => {
    if (!editId || numeroEditado == null) return;
    const n = Number(numeroManual);
    const t = setTimeout(() => {
      invoicesApi.getOne(Number(editId), n > 0 && n !== numeroEditado ? n : undefined)
        .then((r) => { if (r.success && r.data) setMargenFecha(r.data.margen_fecha ?? null); })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [editId, numeroManual, numeroEditado]);

  const [tipo, setTipo] = useState<Tipo>('persona');
  const [leadId, setLeadId] = useState<number | null>(null);
  // Asociar el documento a una VENTA (conversión) del cliente — p. ej. una proforma
  // de una conversión pendiente de pago inicial. La factura queda ligada a esa venta.
  const [leadConvs, setLeadConvs] = useState<Conversion[]>([]);
  const [assocConvId, setAssocConvId] = useState<number | ''>('');
  // Aviso antes de emitir un documento SIN venta asociada: si no, nacia suelto y no
  // aparecia en la ficha del cliente (el panel busca los documentos DE la venta).
  const [avisoVenta, setAvisoVenta] = useState(false);

  // Buscador de cliente
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<LeadHit[]>([]);
  const [openHits, setOpenHits] = useState(false);
  const searchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Datos cliente
  const [nombre, setNombre] = useState('');
  const [nif, setNif] = useState('');
  // El NIF con el que llegó la factura al editarla: si no se toca, no se vuelve
  // a mirar (CRM#1396; corregir el concepto de una vieja con «0000» sigue igual).
  const [nifOriginal, setNifOriginal] = useState<string | null>(null);
  const [direccion, setDireccion] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [cp, setCp] = useState('');
  const [pais, setPais] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  // VIES: para empresa de la UE (no España), marca si su NIF-IVA está validado en VIES
  // → el motor fiscal aplica exención intracomunitaria (B2B, IVA 0%).
  const [viesOk, setViesOk] = useState(false);

  // IVA / conceptos / pago / emisor
  const [llevaIva, setLlevaIva] = useState(true);
  const [ivaIncluido, setIvaIncluido] = useState(false);
  const [items, setItems] = useState<InvoiceItem[]>([{ descripcion: '', cantidad: 1, precio_unitario: 0 }]);
  const [metodoPago, setMetodoPago] = useState<'transferencia' | 'deposito' | 'tarjeta' | 'tarjeta_stripe' | 'efectivo' | 'bizum' | 'fraccionado' | 'otro'>('transferencia');
  const [moneda, setMoneda] = useState('EUR');
  // Doble moneda: importe total en EUROS tecleado a mano (obligatorio si moneda != EUR).
  const [totalEur, setTotalEur] = useState(''); // divisa de la factura (importes manuales, sin conversión)
  const [piePago, setPiePago] = useState('');
  const [notas, setNotas] = useState('');
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [issuerId, setIssuerId] = useState<number | null>(null);
  const [regimenes, setRegimenes] = useState<import('../api/invoices.api').FiscalRegimen[]>([]);
  const [regimenId, setRegimenId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  // ── Abono / rectificativa: elegir factura original + motivo (+ importe parcial) ──
  const [rectList, setRectList] = useState<import('../api/invoices.api').Invoice[]>([]);
  const [rectOriginalId, setRectOriginalId] = useState<number | null>(null);
  const [rectMotivo, setRectMotivo] = useState('');
  const [rectParcial, setRectParcial] = useState('');
  // Catálogo de cursos/productos para el selector de conceptos (facturamos cursos).
  const [products, setProducts] = useState<Array<{ id: number; nombre: string; precio: number | string | null }>>([]);

  useEffect(() => {
    if (!pid) return;
    invoicesApi.getConfig(pid).then((res) => {
      if (res.success && res.data) {
        if (res.data.factura_pie_default) setPiePago(res.data.factura_pie_default);
        if (res.data.factura_metodo_default) setMetodoPago(res.data.factura_metodo_default as 'transferencia');
      }
    }).catch(() => {});
    invoicesApi.listIssuers(pid).then((res) => {
      if (res.success && res.data) {
        setIssuers(lista(res.data));
        const def = res.data.find((i) => i.es_default) || res.data[0];
        if (def) setIssuerId(def.id);
      }
    }).catch(() => {});
    invoicesApi.listRegimenes(pid).then((res) => { if (res.success) setRegimenes(res.data || []); }).catch(() => {});
    // Catálogo de cursos del proyecto para el selector de conceptos.
    client.get<Array<{ id: number; nombre: string; precio: number | string | null }>>(`/products?projectId=${pid}&limit=1000`)
      .then((res) => { if (res.success) setProducts(res.data || []); }).catch(() => {});
  }, [pid]);

  const regimenSel = regimenes.find((r) => r.id === regimenId) || null;
  const [regimenAuto, setRegimenAuto] = useState(true);
  // Al elegir régimen A MANO: fija si lleva IVA y desactiva el motor automático.
  function pickRegimen(id: number | null) {
    setRegimenId(id);
    setRegimenAuto(false);
    const r = regimenes.find((x) => x.id === id);
    if (r) setLlevaIva(r.aplica_iva);
  }

  // MOTOR FISCAL (REQ-FIS-02): al cambiar país / CP / tipo de cliente, resuelve el
  // régimen aplicable (Canarias / UE B2B-VIES / B2C / fuera UE / España) y lo
  // autoselecciona — salvo que el usuario lo haya elegido a mano.
  useEffect(() => {
    if (!pid || !regimenAuto || regimenes.length === 0) return;
    const clienteTipo = tipo === 'empresa' ? 'empresa' : 'particular';
    let cancel = false;
    invoicesApi.resolveRegimen(pid, { pais, cp, tipo: clienteTipo, vies: viesOk }).then((res) => {
      if (cancel || !res.success || !res.data?.regimen) return;
      const r = regimenes.find((x) => x.id === res.data.regimen!.id) || res.data.regimen!;
      setRegimenId(r.id);
      setLlevaIva(r.aplica_iva);
    }).catch(() => {});
    return () => { cancel = true; };
  }, [pid, pais, cp, tipo, regimenes, regimenAuto, viesOk]);

  // Buscar leads (debounce)
  useEffect(() => {
    if (searchRef.current) clearTimeout(searchRef.current);
    if (!pid || search.trim().length < 2) { setHits([]); return; }
    searchRef.current = setTimeout(async () => {
      try {
        const res = await client.get<LeadHit[]>(`/leads?projectId=${pid}&search=${encodeURIComponent(search.trim())}&limit=8`);
        if (res.success) { setHits(res.data || []); setOpenHits(true); }
      } catch { /* ignore */ }
    }, 250);
  }, [search, pid]);

  // Al elegir/prefijar un cliente, traer sus ventas (para poder asociar el documento).
  useEffect(() => {
    if (!leadId || editId) { setLeadConvs([]); setAssocConvId(''); return; }
    let alive = true;
    conversionsApi.byLead(leadId).then((r) => {
      if (!alive) return;
      const list = (r.success ? (r.data as Conversion[]) : []) || [];
      setLeadConvs(list);
      // Preselecciona automáticamente si solo hay una venta pendiente de pago.
      const pend = list.filter((c) => Number(c.importe_pagado) < Number(c.importe_total));
      setAssocConvId(pend.length === 1 ? pend[0].id : '');
    }).catch(() => setLeadConvs([]));
    return () => { alive = false; };
  }, [leadId, editId]);

  async function pickLead(l: LeadHit) {
    setLeadId(l.id);
    setNombre(l.nombre);
    setSearch(l.nombre);
    setOpenHits(false);
    // Traer datos fiscales completos del lead
    try {
      const res = await invoicesApi.leadFiscalData(l.id);
      if (res.success && res.data) {
        const d = res.data;
        setNif(d.identificacion_fiscal || '');
        setDireccion(d.direccion_fiscal || '');
        setCiudad(d.ciudad_fiscal || '');
        setCp(d.codigo_postal_fiscal || '');
        setPais(paisDelCliente(d.pais_fiscal, d.telefono));
        setEmail(d.email || '');
        setTelefono(d.telefono || '');
        if (paisDelCliente(d.pais_fiscal, d.telefono) && !paisDelCliente(d.pais_fiscal, d.telefono).toLowerCase().match(/españa|espana|spain|^es$/)) setLlevaIva(false);
        // Traer los cursos contratados (conversiones) como conceptos + importe.
        const convs = d.conversiones || [];
        if (convs.length) {
          setItems(convs.map((c) => {
            // Una venta que ya ha cobrado algo se factura por lo cobrado y aún
            // sin facturar, no por su precio entero: la factura va por cobro. Así
            // salió la 87 de ICTESS (06/10), por los 333 € de un curso a plazos
            // cuando la cuota era de 111. Un presupuesto sí va por el total.
            const porFacturar = Number(c.por_facturar);
            const precio = !esProforma && Number(c.importe_pagado) > 0 && porFacturar > 0.005
              ? porFacturar
              : Number(c.importe_total ?? c.producto_precio ?? 0) || 0;
            return {
              descripcion: `Producto/servicio: servicio académico, ${c.producto_contratado || c.producto_nombre || 'programa'}`,
              cantidad: 1,
              precio_unitario: Math.round(precio * 100) / 100,
            };
          }));
          // Método de pago de la conversión, si encaja con los válidos de factura.
          const MP = ['transferencia', 'deposito', 'tarjeta', 'tarjeta_stripe', 'efectivo', 'bizum', 'fraccionado', 'otro'];
          const mp = convs[0]?.metodo_pago;
          if (mp && MP.includes(mp)) setMetodoPago(mp as typeof metodoPago);
        }
      }
    } catch { /* ignore */ }
  }

  const missing: string[] = [];
  if (tipo !== 'contado') {
    if (!nombre.trim()) missing.push(tipo === 'empresa' ? 'Razón social' : 'Nombre');
    // El NIF/DNI no es obligatorio para emitir ni para editar (Diego, 09/12/2026):
    // sin él la factura se guarda y pide «Completar datos» antes de descargarse
    // o enviarse. Uno mal escrito sí se rechaza (`errorNif`, CRM#1396).
  }
  if (!items.some((it) => it.descripcion.trim() && Number(it.precio_unitario) > 0)) missing.push('Al menos un concepto con precio');

  // Suma de conceptos: en la divisa elegida (o en euros si la factura es en EUR).
  // Símbolo de la divisa elegida: los conceptos se teclean en ESA moneda, así que
  // enseñar siempre el € confundía (parecía que la factura iba en euros).
  const simboloMoneda = (CURRENCIES.find((x) => x.code === moneda)?.symbol) || moneda;
  const totalConceptos = items.reduce((sum, it) => sum + (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0), 0);

  // Un NIF de relleno o con la letra mal no se guarda (CRM#1396, punto 2).
  const errorNif = editId && nifOriginal !== null && limpiarNif(nif) === limpiarNif(nifOriginal)
    ? null
    : errorNifEscrito(nif, pais);

  async function generar(saltarAvisoVenta = false) {
    if (errorNif) {
      toast({ title: 'Revisa el NIF', description: errorNif, variant: 'destructive' });
      return;
    }
    // Documento nuevo para un cliente pero sin venta elegida -> se avisa primero.
    if (!saltarAvisoVenta && !editId && leadId && !assocConvId) { setAvisoVenta(true); return; }
    // Todo lo que falta, de una vez (#106): el total en euros va en la misma lista.
    const faltaEur = moneda !== 'EUR' && !(Number(totalEur) > 0);
    if (faltaEur && !missing.length) {
      toast({ title: 'Falta el importe en euros', description: `La factura va en ${moneda}: indica el total en euros (es el que cuenta para la contabilidad).`, variant: 'destructive' });
      return;
    }
    if (!pid) return;
    // La fecha de emisión que no cabe en la serie: se dice aquí, antes de guardar nada.
    const fueraDeOrden = editId && puedeFechas && fechaEmision !== fechasIniciales.emision
      ? motivoFueraDeOrden(margenFecha, fechaEmision) : null;
    if (fueraDeOrden) {
      toast({ title: 'Esa fecha de emisión no se puede poner', description: `${fueraDeOrden} Lo tienes explicado debajo de la fecha.`, variant: 'destructive' });
      return;
    }
    if (missing.length) {
      toast({ title: 'Faltan datos', description: [...missing, ...(faltaEur ? ['Total en euros'] : [])].join(' · '), variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const cNombre = tipo === 'contado' ? (nombre.trim() || 'Consumidor final') : nombre.trim();
      // Proforma: NIF opcional (no forzamos placeholder, el back rellena si falta).
      const cNif = tipo === 'contado' ? (nif.trim() || '—') : (nif.trim() || (esProforma ? '' : '—'));
      const body = {
        projectId: pid, leadId: leadId || undefined, issuerId: issuerId || undefined,
        conversionId: assocConvId ? Number(assocConvId) : undefined,
        tipo: esProforma ? ('proforma' as const) : undefined,
        clienteNombre: cNombre, clienteNif: cNif,
        // Empresa o persona: decide el rotulo del PDF ("RAZON SOCIAL" o
        // "NOMBRE Y APELLIDO"). Al contado se factura a un particular.
        // Con `as const`, como el `tipo` de arriba: sin eso TypeScript lo
        // ensancha a `string` al guardarlo en la variable y ya no encaja con
        // la union que pide el cuerpo de la factura.
        clienteTipo: tipo === 'empresa' ? ('empresa' as const) : ('particular' as const),
        clienteDireccion: direccion.trim(), clienteCiudad: ciudad.trim(), clienteCp: cp.trim(), clientePais: pais.trim() || undefined,
        clienteEmail: email.trim() || null, clienteTelefono: telefono.trim() || null,
        items: items.filter((it) => it.descripcion.trim()),
        ivaPct: regimenSel ? Number(regimenSel.iva_pct) : (llevaIva ? 21 : 0),
        ivaIncluido: ivaIncluido && llevaIva,
        leyendaIva: regimenSel?.coletilla || null,
        notas: notas.trim() || undefined, metodoPago, piePago: piePago.trim() || undefined,
        moneda: moneda !== 'EUR' ? moneda : undefined,
      totalEur: moneda !== 'EUR' ? Number(totalEur || 0) : undefined,
        // Solo si se cambió: el servidor reserva ese número (y dice quién lo
        // tiene si está cogido) y, si era la última, recoloca el contador.
        numero: editId && numeroManual && Number(numeroManual) !== numeroEditado ? Number(numeroManual) : undefined,
      };
      // Edición (admin/superadmin): si la factura ya está emitida/pagada se CORRIGE
      // (mantiene su número fiscal); si es borrador, PATCH normal; si no, crear.
      const esCorreccion = !!editId && !!editEstado && editEstado !== 'borrador';
      // La fecha de emisión va EN LA MISMA petición que el número: el servidor mira si
      // la fecha cabe en ese número. Si iba después, miraba el número nuevo con la
      // fecha vieja y rechazaba un cambio correcto (28/12/2026).
      const cambiaEmision = !!editId && puedeFechas && !!fechaEmision && fechaEmision !== fechasIniciales.emision;
      const edicion = { ...body, ...(cambiaEmision ? { fechaEmision } : {}) };
      const res = editId
        ? (esCorreccion
            ? await invoicesApi.corregir(Number(editId), { ...edicion, exento: !llevaIva })
            : await invoicesApi.update(Number(editId), edicion))
        : await emitirPreguntandoSiPasa((permitir, duplicada) =>
            invoicesApi.create({
              ...body,
              ...(permitir ? { permitirMasDeLoCobrado: true } : {}),
              ...(duplicada ? { confirmar_duplicada: true } : {}),
            }));
      // La fecha de pago va por su endpoint (respeta el permiso editar_fechas_factura) y
      // solo si de verdad cambió.
      if (res.success && editId && puedeFechas && fechaPago && fechaPago !== fechasIniciales.pago) {
        try {
          await invoicesApi.updateFechas(Number(editId), { fechaPago });
        } catch (e) { toast({ title: 'La factura se guardó, pero no se pudo cambiar la fecha de pago', description: detalleDelError(e), variant: 'destructive' }); }
      }
      if (res.success && res.data) {
        toast({ title: esCorreccion ? '✓ Factura corregida' : editId ? '✓ Borrador guardado' : (esProforma ? '✓ Presupuesto generado' : '✓ Factura emitida'), description: res.data.codigo || '' });
        invoicesApi.openPdf(res.data.id, true).catch(() => {});
        navigate(`${invBase}/facturas${esProforma ? '?tab=proformas' : ''}`);
      } else {
        toast({ title: 'No se pudo guardar', description: detalleDelError(res), variant: 'destructive' });
      }
    } catch (e: any) {
      toast({ title: 'No se pudo guardar', description: detalleDelError(e), variant: 'destructive' });
    } finally { setSaving(false); }
  }

  // Prefill desde la ficha del prospecto: ?leadId=X (típicamente con ?tipo=proforma).
  // Trae el cliente y sus cursos contratados como conceptos, listo para emitir.
  const prefillLeadId = new URLSearchParams(loc.search).get('leadId');
  useEffect(() => {
    if (!pid || !prefillLeadId) return;
    const lid = Number(prefillLeadId);
    if (!lid) return;
    invoicesApi.leadFiscalData(lid).then((res) => {
      if (res.success && res.data) pickLead({ id: lid, nombre: res.data.nombre || '', email: res.data.email, telefono: res.data.telefono });
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, prefillLeadId]);

  // Al cambiar de proyecto, el cliente elegido ya no aplica (pertenece a otro).
  const prevPidRef = useRef<number | null>(null);
  useEffect(() => {
    if (prevPidRef.current != null && prevPidRef.current !== projectId) {
      setLeadId(null); setHits([]); setOpenHits(false);
    }
    prevPidRef.current = projectId;
  }, [projectId]);

  // Modo edición: cargar el borrador y precargar todos los campos del formulario.
  useEffect(() => {
    if (!editId) return;
    invoicesApi.getOne(Number(editId)).then((res) => {
      if (!res.success || !res.data) return;
      const f = res.data as import('../api/invoices.api').Invoice;
      setEditEstado(f.estado || null);
      // Diego, 19/11/2026: el admin corrige también una emitida (la ruta exige su permiso).
      setEditEmitida(false);
        const d10 = (v?: string | null) => (v ? String(v).slice(0, 10) : '');
        setFechaEmision(d10(f.fecha_emision));
        setFechaPago(d10(f.fecha_pago));
        setFechasIniciales({ emision: d10(f.fecha_emision), pago: d10(f.fecha_pago) });
        setMargenFecha(f.margen_fecha ?? null);
        setHuecosSerie(f.huecos_serie ?? []);
        setCambiosFecha(f.cambios_fecha ?? []);
        setNumeroEditado(f.numero ?? null);
        setNumeroManual('');
      setDocTipo(f.tipo === 'proforma' ? 'proforma' : 'factura');
      const noVal = (v?: string | null) => !v || v === '—';
      setTipo(f.cliente_tipo === 'empresa' ? 'empresa' : 'persona');
      setNombre(f.cliente_nombre === '(por completar)' ? '' : (f.cliente_nombre || ''));
      setNif(noVal(f.cliente_nif) ? '' : (f.cliente_nif || ''));
      setNifOriginal(noVal(f.cliente_nif) ? '' : (f.cliente_nif || ''));
      setDireccion(noVal(f.cliente_direccion) ? '' : (f.cliente_direccion || ''));
      setCiudad(noVal(f.cliente_ciudad) ? '' : (f.cliente_ciudad || ''));
      setCp(noVal(f.cliente_cp) ? '' : (f.cliente_cp || ''));
      setPais(paisDelCliente(f.cliente_pais, f.cliente_telefono));
      setEmail(f.cliente_email || '');
      setTelefono(f.cliente_telefono || '');
      setLlevaIva(Number(f.iva_pct) > 0);
      setIvaIncluido(!!f.iva_incluido);
      // Un abono se guarda en negativo pero se EDITA en positivo: es como se
      // lee en el papel y como lo piensa quien corrige. El signo lo vuelve a
      // poner el servidor al guardar, asi que no depende de esta pantalla.
      setEsAbono(f.tipo === 'rectificativa');
      // El precio se lee de las DOS claves. Los abonos importados lo guardan en
      // `precio` y no en `precio_unitario`, asi que la pantalla los leia como 0 €
      // y luego se negaba a guardar por «falta un concepto con precio»: los seis
      // abonos de ISEIE estaban bloqueados por esto. El PDF ya toleraba las dos.
      if (Array.isArray(f.items) && f.items.length) setItems(f.items.map((it) => ({
        descripcion: it.descripcion,
        cantidad: Number(it.cantidad) || 1,
        precio_unitario: Math.abs(Number(it.precio_unitario ?? (it as { precio?: number | string }).precio ?? 0) || 0),
      })));
      if (f.metodo_pago) setMetodoPago(f.metodo_pago as typeof metodoPago);
      if (f.moneda) setMoneda(f.moneda);
        // En positivo, igual que los conceptos: un abono se guarda negativo pero
        // se teclea en positivo. Sin el valor absoluto el campo salia con «-285»
        // y el aviso decia «falta el importe en euros» sobre un campo relleno —
        // era el unico motivo por el que el abono en dolares no se podia guardar.
        if (f.total_divisa != null) setTotalEur(f.total != null ? String(Math.abs(Number(f.total))) : '');
      if (f.notas) setNotas(f.notas);
      if (f.issuer_id) setIssuerId(f.issuer_id);
      if (f.project_id) setProjectId(f.project_id);
      setRegimenAuto(false); // en edición no pisar el IVA con el motor automático
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  // Cargar facturas rectificables de la sociedad emisora (normales, ya emitidas).
  useEffect(() => {
    if (!esRect || !issuerId) { setRectList([]); return; }
    invoicesApi.list({ issuerId, limit: 200 }).then((r) => {
      if (r.success) setRectList((r.data || []).filter((i) =>
      // Las proformas TAMBIEN se rectifican: llevan numero y salen emitidas, asi
      // que si una se manda mal hay que poder abonarla. Solo quedan fuera las
      // rectificativas —no se rectifica un abono— y lo que aun es borrador o ya
      // esta cancelado.
        i.tipo !== 'rectificativa' && i.estado !== 'borrador' && i.estado !== 'cancelada'));
    }).catch(() => {});
  }, [esRect, issuerId]);

  const rectOrig = rectList.find((i) => i.id === rectOriginalId) || null;

  async function emitirAbono() {
    if (!rectOriginalId) { toast({ title: 'Elige la factura a rectificar', description: 'Está arriba, en «Factura a rectificar».', variant: 'destructive' }); return; }
    if (!rectMotivo.trim()) { toast({ title: 'Indica el motivo del abono', description: 'Escríbelo en «Motivo del abono»: sale en el documento.', variant: 'destructive' }); return; }
    const parcialNum = rectParcial.trim() ? Number(rectParcial) : null;
    if (parcialNum != null && (!(parcialNum > 0) || (rectOrig && parcialNum > Number(rectOrig.total)))) {
      toast({ title: 'Importe parcial inválido', description: 'Debe ser mayor que 0 y no superar el total de la factura.', variant: 'destructive' }); return;
    }
    setSaving(true);
    try {
      const res = await invoicesApi.rectificar(rectOriginalId, { motivo: rectMotivo.trim(), parcial: parcialNum, issuerId: issuerId || undefined });
      if (res.success && res.data) {
        toast({ title: '✓ Abono emitido', description: res.data.codigo });
        invoicesApi.openPdf(res.data.id).catch((e: unknown) => toast({ title: 'No se pudo abrir el PDF', description: (e as { message?: string })?.message, variant: 'destructive' }));
        navigate(`${invBase}/facturas`);
      } else {
        toast({ title: 'No se pudo guardar', description: detalleDelError(res), variant: 'destructive' });
      }
    } catch (e: any) {
      toast({ title: 'No se pudo guardar', description: detalleDelError(e), variant: 'destructive' });
    } finally { setSaving(false); }
  }

  if (!pid) return <div className="p-8 text-muted-foreground">Selecciona un proyecto.</div>;

  const TIPOS: { key: Tipo; label: string; desc: string; icon: any }[] = [
    { key: 'persona', label: 'Persona física', desc: 'Cliente individual con DNI', icon: User },
    { key: 'empresa', label: 'Empresa', desc: 'Razón social + NIF', icon: Buildings },
    { key: 'contado', label: 'Contado', desc: 'Sin datos de cliente', icon: Money },
  ];

  // Gating fiscal España: se PERMITE emitir aunque falte el NIF/datos (aviso
  // informativo). SOLO se bloquea si el CIF/NIF puesto es inválido (typo).
  const selectedIssuer = issuers.find((i) => i.id === issuerId);
  const fs = selectedIssuer?.fiscal_status;
  const fiscalBlock = fs ? !fs.ready : false;
  const fiscalMissing = fs && fs.missing.length ? fs.missing : null;

  return (
    <div className="space-y-4 pb-8 max-w-4xl">
      <PageHeader title={editId ? 'Editar factura' : esRect ? 'Nuevo abono' : esProforma ? 'Nuevo presupuesto' : 'Nueva factura'} subtitle={activeProject?.nombre || ''}
        actions={(
          <Link to={`${invBase}/facturas`} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">
            <ArrowLeft size={14} weight="bold" /> Volver
          </Link>
        )}
      />

      {editEmitida && (
        <div role="alert" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning-soft-foreground">
          <b>Esta factura ya está emitida: no se puede cambiar.</b> Ni el importe, ni el número, ni el cliente,
          ni la fecha. Si hay que dejarla sin efecto, vuelve a Facturas y pulsa «Anular» indicando el motivo:
          queda apuntado quién y por qué, y sale su abono.
        </div>
      )}

      {/* Tipo de documento: factura fiscal vs proforma (presupuesto).
          En EDICIÓN el tipo es FIJO (no se puede convertir una factura emitida en
          proforma al editarla); solo se muestra como etiqueta. */}
      <div className="inline-flex flex-wrap rounded-lg border border-border bg-muted/30 p-1 text-sm font-semibold">
        {editId ? (
          <span className="px-4 h-8 inline-flex items-center rounded-md bg-primary text-primary-foreground shadow">
            {esProforma ? 'Proforma' : esRect ? 'Abono' : 'Factura'}
          </span>
        ) : ([['factura', 'Factura'], ['proforma', 'Proforma'], ['rectificativa', 'Abono']] as const).map(([k, label]) => (
          <button key={k} type="button" onClick={() => setDocTipo(k)}
            className={`px-4 h-8 rounded-md transition ${docTipo === k ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'}`}>
            {label}
          </button>
        ))}
        <span className="self-center basis-full sm:basis-auto px-1 pt-1 sm:pt-0 sm:pl-3 text-xs font-normal text-muted-foreground">
          {editId ? 'El tipo no se cambia al editar una factura ya emitida'
            : esRect ? 'Factura rectificativa (abono) · importe negativo · serie R'
            : esProforma ? 'Proforma sin validez fiscal · serie propia (PRO)'
            : 'Documento fiscal con numeración correlativa'}
        </span>
      </div>

      {/* Proyecto de la factura — manda sobre cliente/leads, cursos y emisores */}
      {projectOptions.length > 0 && (
        <div className="bg-card border border-border rounded-lg p-4">
          <Field label="Proyecto" htmlFor="factura-proyecto"
            hint="Los clientes, cursos y empresas emisoras se filtran por este proyecto. Solo se listan proyectos de la misma sociedad (no se factura cruzado entre sociedades).">
            <Select<number | null>
              id="factura-proyecto"
              value={projectId ?? null}
              onChange={(v) => { if (v) setProjectId(v); }}
              placeholder="Elige el proyecto"
              ariaLabel="Proyecto"
              options={projectOptions.map((p) => ({ value: p.id, label: p.nombre }))}
            />
          </Field>
        </div>
      )}

      {/* Emisor */}
      {issuers.length > 0 && (
        <div className="bg-card border border-border rounded-lg p-4">
          <Field label="Empresa que emite" htmlFor="factura-empresa">
            {/* Con alias se enseña el alias: dos emisoras pueden compartir razón
                social y NIF —misma sociedad, distinto logo— y así se distinguen.
                En la factura siempre sale la razón social real. */}
            <Select<number | null>
              id="factura-empresa"
              value={issuerId ?? null}
              onChange={(v) => { if (v) setIssuerId(v); }}
              ariaLabel="Empresa que emite"
              options={issuers.map((iss) => ({
                value: iss.id,
                label: `${iss.alias || iss.razon_social} — ${iss.nif}${iss.serie ? ` · serie ${iss.serie}` : ''}${iss.es_default ? ' (por defecto)' : ''}`,
              }))}
            />
          </Field>
          {fiscalMissing && !esProforma && (
            <div className={`mt-2 flex items-start gap-2 rounded-md px-3 py-2 text-xs border ${fiscalBlock ? 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-400' : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400'}`}>
              <span className="font-bold">{fiscalBlock ? '⛔' : '⚠'}</span>
              {fiscalBlock ? (
                <span><b>No se puede emitir</b>: el CIF/NIF de la sociedad no tiene formato válido para España. Corrígelo en <b>Empresas emisoras</b>.</span>
              ) : (
                <span>Aviso: faltan datos ({fiscalMissing.join(', ')}). <b>Se puede emitir igual</b>; en esta factura se guardarán en blanco. Al ponerlos luego, las facturas ya emitidas no cambian.</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── ABONO / RECTIFICATIVA: elegir factura original + motivo ── */}
      {esRect && (
        <div className="bg-card border border-border rounded-lg p-4 space-y-3">
          <div>
            <Field label="Factura a rectificar" required htmlFor="abono-factura"
              hint="El abono copia los datos de la factura original en negativo. Elige de esta sociedad emisora.">
              <Select<number | null>
                id="abono-factura"
                value={rectOriginalId ?? null}
                onChange={setRectOriginalId}
                ariaLabel="Factura a rectificar"
                options={[
                  { value: null, label: 'Elige la factura…' },
                  ...rectList.map((i) => ({
                    value: i.id,
                    label: `${i.codigo} · ${i.cliente_nombre} · ${new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(i.total))}`,
                  })),
                ]}
              />
            </Field>
            {rectList.length === 0 && <p className="mt-1 px-1 text-xs text-amber-600">No hay facturas rectificables en esta sociedad.</p>}
          </div>
          {rectOrig && (
            <div className="text-xs rounded-md border border-border bg-muted/30 px-3 py-2">
              Rectificando <strong>{rectOrig.codigo}</strong> — {rectOrig.cliente_nombre} · total {new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(rectOrig.total))}
            </div>
          )}
          <FilaCampos>
            <Field label="Motivo del abono" required className="sm:col-span-2" htmlFor="abono-motivo">
              <textarea autoComplete="off" id="abono-motivo" value={rectMotivo} onChange={(e) => setRectMotivo(e.target.value)} rows={2}
                placeholder="Ej: anulación por error, devolución, corrección de importe…"
                className={cn(inputClass, 'h-auto py-2 resize-none', !rectMotivo.trim() && 'border-destructive/50')} />
            </Field>
            <Field label="Importe a rectificar (opcional)" hint="Vacío = abono total. Rellena solo para un abono parcial." htmlFor="abono-parcial">
              <input autoComplete="off" id="abono-parcial" type="number" step="0.01" value={rectParcial} onChange={(e) => setRectParcial(e.target.value)}
                placeholder={rectOrig ? `Total: ${Number(rectOrig.total)}` : 'Vacío = total'}
                className={inputClass} />
            </Field>
          </FilaCampos>
        </div>
      )}

      {/* Tipo */}
      {!esRect && (<>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {TIPOS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} onClick={() => setTipo(t.key)}
              className={`text-left border rounded-lg p-3 transition ${tipo === t.key ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-border hover:bg-muted'}`}>
              <Icon size={18} weight="bold" className={tipo === t.key ? 'text-primary' : 'text-muted-foreground'} />
              <div className="font-semibold text-sm mt-1">{t.label}</div>
              <div className="text-xs text-muted-foreground">{t.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Cliente */}
      {tipo !== 'contado' && (
        <div className="bg-card border border-border rounded-lg p-4 space-y-3">
          <Field label="Cliente" htmlFor="factura-buscar-cliente" hint="Busca por nombre o email para traer sus datos; lo que falte lo completas abajo.">
            <div className="relative">
              <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input autoComplete="off" id="factura-buscar-cliente" value={search} onChange={(e) => { setSearch(e.target.value); setLeadId(null); }} onFocus={() => hits.length && setOpenHits(true)}
                placeholder="Buscar cliente o escribir nombre nuevo…" className={`${inputClass} pl-8`} />
              {openHits && hits.length > 0 && (
                <div className="absolute z-10 mt-1 w-full bg-card border border-border rounded-md shadow-lg max-h-56 overflow-auto">
                  {hits.map((h) => (
                    <button key={h.id} onClick={() => pickLead(h)} className="block w-full text-left px-3 py-2 text-sm hover:bg-muted">
                      {h.nombre}{h.email ? <span className="text-muted-foreground"> · {h.email}</span> : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Field>

          {/* Asociar el documento a una venta del cliente (p. ej. proforma de una
              conversión pendiente de pago). El concepto se escribe libre abajo. */}
          {!editId && leadId && leadConvs.length > 0 && (
            <Field label="Asociar a venta del cliente (opcional)" className="mb-3" htmlFor="factura-venta"
              hint="Queda ligada a esa venta y sus pagos; el concepto de la factura puede ser distinto al del producto.">
              <Select<number | ''>
                id="factura-venta"
                value={assocConvId}
                onChange={setAssocConvId}
                ariaLabel="Asociar a venta del cliente"
                options={[
                  { value: '', label: 'Sin asociar (documento suelto)' },
                  ...leadConvs.map((c) => {
                    const pend = Number(c.importe_total) - Number(c.importe_pagado);
                    return {
                      value: c.id,
                      label: `${c.producto_contratado} · pendiente ${pend.toFixed(2)}€${Number(c.importe_pagado) <= 0 ? ' (sin pago)' : ''}`,
                    };
                  }),
                ]}
              />
            </Field>
          )}

          <FilaCampos>
            <CampoTexto label={tipo === 'empresa' ? 'Razón social' : 'Nombre y apellido'} value={nombre} onChange={(v) => { setNombre(v); if (v !== search) setSearch(v); }} required />
            <CampoTexto label={tipo === 'empresa' ? 'NIF / CIF' : 'DNI / NIF'} value={nif} onChange={setNif} error={errorNif} />
            <CampoTexto label="Dirección" value={direccion} onChange={setDireccion} full />
            <CampoTexto label="Ciudad" value={ciudad} onChange={setCiudad} />
            <CampoTexto label="Código postal" value={cp} onChange={setCp} />
            <CampoTexto label="País" value={pais} onChange={(v) => { setPais(v); setLlevaIva(!!v.toLowerCase().match(/españa|espana|spain|^es$/)); }} />
            <CampoTexto label="Email (opcional)" value={email} onChange={setEmail} />
            <CampoTexto label="Teléfono (opcional)" value={telefono} onChange={setTelefono} />
          </FilaCampos>
          {tipo === 'empresa' && !pais.toLowerCase().match(/españa|espana|spain|^es$/) && (
            <label className="flex items-start gap-2 mt-3 p-2.5 rounded-md border border-border bg-muted/20 cursor-pointer">
              <input type="checkbox" checked={viesOk} onChange={(e) => setViesOk(e.target.checked)} className="mt-0.5" />
              <span className="text-xs text-muted-foreground">
                <b className="text-foreground">NIF-IVA validado en VIES</b> — empresa intracomunitaria con VAT válido.
                Aplica <b>exención intracomunitaria (IVA 0%)</b>. Marca solo si has verificado el NIF-IVA en VIES;
                si no, se factura como B2C con IVA.
              </span>
            </label>
          )}
        </div>
      )}

      {/* Conceptos */}
      <div className="bg-card border border-border rounded-lg p-4 space-y-2">
        <p className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Conceptos</p>
        {/* Cabecera de columnas para que se entienda qué es cada campo. En el
            móvil sobra: cada línea va en dos filas (el concepto arriba; la
            cantidad, el precio y el subtotal debajo) y los campos dicen qué son
            (#106). */}
        <div className="hidden sm:grid grid-cols-12 gap-2 items-center px-0.5">
          <span className="col-span-6 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Concepto</span>
          <span className="col-span-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground text-center">Cantidad</span>
          <span className="col-span-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground text-right">Precio unit.</span>
          <span className="col-span-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground text-right">Subtotal</span>
        </div>
        {items.map((it, idx) => {
          const subtotal = (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0);
          return (
          <div key={idx} className="grid grid-cols-7 sm:grid-cols-12 gap-2 items-center">
            <input autoComplete="off" value={it.descripcion} onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, descripcion: e.target.value } : x))} placeholder="Ej: Producto/servicio: servicio académico, [programa]" aria-label={`Concepto ${idx + 1}`} className={`${inputClass} col-span-7 sm:col-span-6 min-w-0`} />
            <input autoComplete="off" type="number" min="1" value={it.cantidad} onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, cantidad: Number(e.target.value) } : x))} placeholder="1" aria-label={`Cantidad del concepto ${idx + 1}`} className={`${inputClass} col-span-2 min-w-0 text-center`} />
            <div className="col-span-2 relative min-w-0">
              <input autoComplete="off" type="number" step="0.01" min="0" value={it.precio_unitario} onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, precio_unitario: Number(e.target.value) } : x))} placeholder="0,00" aria-label={`Precio unitario del concepto ${idx + 1}`} className={`${inputClass} pr-6 text-right`} />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">{simboloMoneda}</span>
            </div>
            <span className="col-span-2 sm:col-span-1 text-sm text-right tabular-nums font-medium">{subtotal.toFixed(2)}&nbsp;{simboloMoneda}</span>
            <button onClick={() => setItems(items.length > 1 ? items.filter((_, i) => i !== idx) : items)} title="Quitar línea" className="col-span-1 text-muted-foreground hover:text-red-500 text-lg leading-none">×</button>
          </div>
          );
        })}
        {/* Total de conceptos (suma de subtotales). El IVA se aplica más abajo. */}
        <div className="flex justify-end pt-1 border-t border-border mt-1">
          <span className="text-sm font-bold tabular-nums">Total conceptos: {items.reduce((s, it) => s + (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0), 0).toFixed(2)} {simboloMoneda}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button onClick={() => setItems([...items, { descripcion: '', cantidad: 1, precio_unitario: 0 }])} className="text-xs text-primary hover:underline">+ añadir concepto</button>
          {products.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">o añade un curso:</span>
              {/* El desplegable del CRM, como el resto (#106). Elegir añade la
                  línea y el desplegable vuelve a «elegir». */}
              <div className="w-72 max-w-full">
                <Select<number | null>
                  value={null}
                  onChange={(id) => {
                    const p = products.find((x) => x.id === id);
                    if (!p) return;
                    const line = { descripcion: `Producto/servicio: servicio académico, ${p.nombre}`, cantidad: 1, precio_unitario: Number(p.precio ?? 0) || 0 };
                    // Si la única fila está vacía, la reemplaza; si no, añade.
                    setItems((prev) => (prev.length === 1 && !prev[0].descripcion.trim() && !Number(prev[0].precio_unitario))
                      ? [line] : [...prev, line]);
                  }}
                  ariaLabel="Añadir un curso del catálogo"
                  options={[
                    { value: null, label: 'Elige del catálogo…' },
                    ...products.map((p) => ({ value: p.id, label: `${p.nombre}${p.precio ? ` · ${Number(p.precio)}€` : ''}` })),
                  ]}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* IVA + Pago */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-card border border-border rounded-lg p-4 space-y-2">
          <Field label="IVA / Régimen fiscal" htmlFor="factura-regimen"
            hint={regimenSel?.coletilla ? `📎 Coletilla: ${regimenSel.coletilla}` : undefined}>
            <div className="space-y-2">
              {regimenSel && (
                <div className="flex justify-end">
                  {regimenAuto
                    ? <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary" title="Resuelto por el motor fiscal según país, CP y tipo de cliente">🤖 automático</span>
                    : <button type="button" onClick={() => setRegimenAuto(true)} className="text-xs font-semibold text-primary hover:underline">↺ automático</button>}
                </div>
              )}
              {regimenes.length > 0 && (
                <Select<number | null>
                  id="factura-regimen"
                  value={regimenId ?? null}
                  onChange={pickRegimen}
                  ariaLabel="IVA / Régimen fiscal"
                  options={[
                    { value: null, label: 'Manual (elegir IVA abajo)' },
                    ...regimenes.map((r) => {
                      const iva = r.aplica_iva ? `${Number(r.iva_pct)}% IVA` : 'sin IVA';
                      // «España — 21% IVA» ya lo dice en el nombre: salía dos veces.
                      return { value: r.id, label: r.nombre.includes(iva) ? r.nombre : `${r.nombre} — ${iva}` };
                    }),
                  ]}
                />
              )}
              {!regimenSel && (
                <>
                  <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={llevaIva} onChange={(e) => setLlevaIva(e.target.checked)} /> Lleva IVA (21%)</label>
                  {!llevaIva && <p className="px-1 text-xs text-muted-foreground">Operación exenta de IVA.</p>}
                </>
              )}
              {llevaIva && <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={ivaIncluido} onChange={(e) => setIvaIncluido(e.target.checked)} /> El precio ya incluye IVA</label>}
            </div>
          </Field>
        </div>
        <div className="bg-card border border-border rounded-lg p-4 space-y-3">
          <Field label="Método de pago" htmlFor="factura-metodo">
            <Select<string>
              id="factura-metodo"
              value={metodoPago}
              onChange={(v) => setMetodoPago(v as 'transferencia')}
              ariaLabel="Método de pago"
              options={[
                { value: 'transferencia', label: 'Transferencia bancaria' },
                { value: 'deposito', label: 'Depósito bancario' },
                { value: 'tarjeta', label: 'Tarjeta' },
                { value: 'tarjeta_stripe', label: 'Tarjeta (Stripe)' },
                { value: 'efectivo', label: 'Efectivo' },
                { value: 'bizum', label: 'Bizum' },
                { value: 'paypal', label: 'PayPal' },
                { value: 'fraccionado', label: 'Fraccionado' },
                { value: 'otro', label: 'Otro' },
              ]}
            />
          </Field>
          <Field label="Moneda" htmlFor="factura-moneda">
            <Select<string>
              id="factura-moneda"
              value={moneda}
              onChange={setMoneda}
              placeholder={moneda}
              ariaLabel="Moneda"
              options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} · ${c.label}` }))}
            />
          </Field>
          {/* Doble moneda: al facturar en divisa, el importe en EUROS es obligatorio.
              Es el que manda en la contabilidad; la divisa es solo lo que se muestra. */}
          {moneda !== 'EUR' && (
            <div className="p-2.5 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 space-y-1.5">
              <p className="px-1 text-xs text-amber-800 dark:text-amber-300">
                Los conceptos van en <strong>{moneda}</strong> (importes manuales, sin conversión automática).
                Indica también el total en euros: es el que cuenta para la contabilidad y los reportes.
                En la factura saldrá <strong>{totalConceptos.toFixed(2)} {moneda} ({(Number(totalEur) || 0).toFixed(2)} €)</strong>.
              </p>
              <Field label="Total en euros" required htmlFor="factura-total-eur">
                <input autoComplete="off" id="factura-total-eur" type="number" step="0.01" min="0" value={totalEur} onChange={(e) => setTotalEur(e.target.value)}
                  placeholder="0.00"
                  className={cn(inputClass, !totalEur && 'border-amber-400')} />
              </Field>
            </div>
          )}
          {/* Fechas de la factura: se editan aquí, en el panel (antes había un botón aparte). */}
          {editId && puedeFechas && (
            <FilaCampos>
              <Field label="Fecha de emisión" htmlFor="factura-fecha-emision">
                <input id="factura-fecha-emision" type="date" value={fechaEmision} onChange={(e) => setFechaEmision(e.target.value)} className={inputClass} />
              </Field>
              <Field label="Fecha de pago" htmlFor="factura-fecha-pago">
                <input id="factura-fecha-pago" type="date" value={fechaPago} onChange={(e) => setFechaPago(e.target.value)} className={inputClass} />
              </Field>
            </FilaCampos>
          )}
          {editId && numeroEditado != null && !esProforma && !esRect && (
            <Field label="Número de factura" htmlFor="factura-numero">
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-32">
                  <input autoComplete="off" id="factura-numero" inputMode="numeric"
                    value={numeroManual} placeholder={String(numeroEditado)}
                    onChange={(e) => setNumeroManual(e.target.value.replace(/[^0-9]/g, ''))}
                    className={inputClass} />
                </div>
                <span className="text-xs text-muted-foreground">
                  {numeroManual && Number(numeroManual) !== numeroEditado
                    ? <>Pasa de la {numeroEditado} a la <b className="text-foreground tabular-nums">{numeroManual}</b> al guardar, junto con la fecha.</>
                    : <>Ahora es la <b className="text-foreground tabular-nums">{numeroEditado}</b>. Escribe otro para moverla a un hueco de la serie.</>}
                </span>
              </div>
            </Field>
          )}
          {editId && puedeFechas && (
            <AvisoFechaEnOrden margen={margenFecha} fecha={fechaEmision} original={fechasIniciales.emision}
              huecos={huecosSerie} numeroActual={Number(numeroManual) || numeroEditado}
              onUsarHueco={esProforma || esRect ? undefined : (n) => setNumeroManual(String(n))}
              onUsarFecha={(f) => setFechaEmision(f)} />
          )}
          {editId && cambiosFecha.length > 0 && (
            <section aria-label="Cambios" className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cambios</h3>
              <ol className="space-y-1.5 text-sm">
                {cambiosFecha.map((c, i) => <li key={i} className="pl-3 border-l-2 border-border">{lineaDelCambio(c)}</li>)}
              </ol>
            </section>
          )}
          <Field label="Pie de pago" htmlFor="factura-pie">
            <textarea autoComplete="off" id="factura-pie" value={piePago} onChange={(e) => setPiePago(e.target.value)} rows={2} placeholder="IBAN, vencimiento…" className={`${inputClass} h-auto py-2 resize-none`} />
          </Field>
        </div>
      </div>
      </>)}

      <div className="flex justify-end gap-2">
        <Link to={`${invBase}/facturas`} className="h-10 px-4 rounded-md border border-border bg-card text-sm inline-flex items-center">Cancelar</Link>
        {esRect ? (
          <button onClick={emitirAbono} disabled={saving || !rectOriginalId || !rectMotivo.trim()} className="h-10 px-5 rounded-md bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5">
            <FloppyDisk size={15} weight="bold" /> {saving ? 'Emitiendo abono…' : 'Emitir abono'}
          </button>
        ) : (
          <button onClick={() => generar()} disabled={saving || editEmitida || (!esProforma && fiscalBlock)} title={editEmitida ? NO_SE_CAMBIA_EMITIDA : !esProforma && fiscalBlock ? 'El CIF/NIF de la sociedad no es válido' : undefined} className="h-10 px-5 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5">
            <FloppyDisk size={15} weight="bold" /> {saving ? 'Guardando…' : editId ? 'Guardar cambios' : (esProforma ? 'Generar presupuesto' : 'Generar factura')}
          </button>
        )}
      </div>

      {/* Aviso: se va a emitir sin asociar a una venta. */}
      {avisoVenta && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" onClick={() => setAvisoVenta(false)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-xl border border-border w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-base mb-1">Este documento no está asociado a ninguna venta</h3>
            {leadConvs.length > 0 ? (
              <>
                <p className="text-sm text-muted-foreground mb-3">
                  Si lo emites así <b>no aparecerá en la ficha del cliente</b>. Elige a qué venta pertenece:
                </p>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {leadConvs.map((c) => (
                    <button key={c.id} onClick={() => { setAssocConvId(c.id); setAvisoVenta(false); }}
                      className="w-full text-left p-2.5 rounded-md border border-border hover:bg-muted/50">
                      <div className="text-sm font-medium truncate">{c.producto_contratado || 'Venta'}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {Number(c.importe_total || 0).toFixed(2)} € · cobrado {Number(c.importe_pagado || 0).toFixed(2)} €
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground mb-3">
                Este cliente <b>todavía no tiene ninguna venta registrada</b>. Puedes emitirlo igualmente:
                cuando crees la venta, el documento <b>se asociará solo</b>.
              </p>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button onClick={() => setAvisoVenta(false)} className="h-9 px-3 rounded-md border border-border bg-card text-sm">Cancelar</button>
              <button onClick={() => { setAvisoVenta(false); generar(true); }}
                className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                Emitir sin asociar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CampoTexto({ label, value, onChange, required, full, error }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; full?: boolean; error?: string | null }) {
  // Un id propio para que la etiqueta enfoque su campo (#106).
  const id = useId();
  return (
    <Field label={label} required={required} className={full ? 'sm:col-span-2' : undefined} htmlFor={id} error={error || undefined}>
      <input autoComplete="off"
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={(required && !value) || error ? true : undefined}
        className={cn(inputClass, ((required && !value) || error) && 'border-destructive/50')}
      />
    </Field>
  );
}
