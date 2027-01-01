import { useEffect, useState, useCallback } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FloppyDisk, ArrowsClockwise } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { invoicesApi } from '../api/invoices.api';
import type { InvoiceSequence, Issuer } from '../api/invoices.api';
import { toast } from '@/shared/hooks/useToast';
import PasoAPaso, { Ruta } from '@/shared/components/ui/PasoAPaso';

export default function InvoicingConfigPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null; nombre?: string } };
  const { user } = useAuth() as { user: { role?: string } | null };
  const pid = activeProject?.id;
  // Base de facturación (/finanzas en ISEIH, /accounting en ISEIE).
  const invBase = useLocation().pathname.split('/facturas')[0];
  const canEdit = ['admin', 'superadmin', 'soporte'].includes(user?.role || '');

  const [piePagoDefault, setPiePagoDefault] = useState('');
  const [serieDefault, setSerieDefault] = useState('A');
  const [metodoDefault, setMetodoDefault] = useState('transferencia');
  const [facturaFuera, setFacturaFuera] = useState(false);
  const [sequences, setSequences] = useState<InvoiceSequence[]>([]);
  const [saving, setSaving] = useState(false);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [editingIssuer, setEditingIssuer] = useState<Partial<Issuer> | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [issuerNumInicial, setIssuerNumInicial] = useState('');
  const [regimenes, setRegimenes] = useState<import('../api/invoices.api').FiscalRegimen[]>([]);
  const [savingRegimen, setSavingRegimen] = useState<number | null>(null);

  // Reset secuencia
  const [resetAno, setResetAno] = useState(new Date().getFullYear());
  const [resetSerie, setResetSerie] = useState('A');
  const [resetUltimo, setResetUltimo] = useState(0);
  const [resetting, setResetting] = useState(false);

  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!pid) return;
    const [cfg, seqs, iss, regs] = await Promise.all([
      invoicesApi.getConfig(pid),
      invoicesApi.listSequences(pid),
      invoicesApi.listIssuers(pid),
      invoicesApi.listRegimenes(pid).catch(() => ({ success: false, data: [] as import('../api/invoices.api').FiscalRegimen[] })),
    ]);
    if (cfg.success && cfg.data) {
      setPiePagoDefault(cfg.data.factura_pie_default || '');
      setSerieDefault(cfg.data.factura_serie_default || 'A');
      setMetodoDefault(cfg.data.factura_metodo_default || 'transferencia');
      setFacturaFuera(cfg.data.factura_fuera_crm === true);
    }
    if (seqs.success) setSequences(seqs.data || []);
    if (iss.success) setIssuers(iss.data || []);
    if (regs.success) setRegimenes(regs.data || []);
  }, [pid]);

  function patchRegimen(id: number, p: Partial<import('../api/invoices.api').FiscalRegimen>) {
    setRegimenes((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  }
  async function saveRegimen(r: import('../api/invoices.api').FiscalRegimen) {
    setSavingRegimen(r.id);
    try {
      await invoicesApi.updateRegimen(r.id, { nombre: r.nombre, aplicaIva: r.aplica_iva, ivaPct: Number(r.iva_pct), coletilla: r.coletilla });
      toast({ title: '✓ Régimen guardado' });
    } catch (e: any) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSavingRegimen(null); }
  }

  async function saveIssuer() {
    if (!editingIssuer) return;
    if (!editingIssuer.razon_social?.trim() || !editingIssuer.nif?.trim()) {
      toast({ title: 'Faltan datos', description: 'Razón social y NIF son obligatorios', variant: 'destructive' });
      return;
    }
    try {
      const body = {
        razonSocial: editingIssuer.razon_social, nif: editingIssuer.nif,
        direccion: editingIssuer.direccion, ciudad: editingIssuer.ciudad, cp: editingIssuer.cp,
        pais: editingIssuer.pais || 'España', email: editingIssuer.email, telefono: editingIssuer.telefono,
        iban: editingIssuer.iban, bic: editingIssuer.bic, pieDefault: editingIssuer.pie_default, esDefault: editingIssuer.es_default,
        serie: editingIssuer.serie, logoUrl: editingIssuer.logo_url, projectId: pid,
      };
      const res = editingIssuer.id
        ? await invoicesApi.updateIssuer(editingIssuer.id, body)
        : await invoicesApi.createIssuer(body);
      if (!res.success) {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
        return;
      }
      // Si hay un archivo de logo seleccionado, subirlo al servidor usando el id resultante.
      const savedId = res.data?.id ?? editingIssuer.id;
      if (logoFile && savedId) {
        setUploadingLogo(true);
        try {
          await invoicesApi.uploadIssuerLogo(savedId, logoFile);
        } catch (e: any) {
          toast({ title: 'Logo no subido', description: e?.data?.error || e?.message, variant: 'destructive' });
        } finally { setUploadingLogo(false); }
      }
      // Si se indicó "número inicial" y la empresa tiene serie, sembramos la
      // secuencia de esa serie para que la próxima factura arranque desde ahí.
      const serie = (editingIssuer.serie || '').trim();
      const numIni = parseInt(issuerNumInicial, 10);
      if (serie && Number.isFinite(numIni) && numIni >= 0) {
        try {
          await invoicesApi.setSequence({ projectId: pid, ano: new Date().getFullYear(), serie, ultimoNumero: numIni });
        } catch (e: any) {
          toast({ title: 'Serie guardada, pero no pude fijar el número', description: e?.data?.error || e?.message, variant: 'destructive' });
        }
      }
      toast({ title: editingIssuer.id ? '✓ Empresa actualizada' : '✓ Empresa añadida' });
      setEditingIssuer(null);
      setLogoFile(null);
      setIssuerNumInicial('');
      await load();
    } catch (e: any) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  async function removeIssuer(id: number) {
    if (!confirm('¿Eliminar esta empresa emisora? Las facturas ya emitidas conservan sus datos.')) return;
    try {
      await invoicesApi.deleteIssuer(id);
      toast({ title: 'Empresa eliminada' });
      await load();
    } catch (e: any) {
      toast({ title: 'Error', description: e?.message, variant: 'destructive' });
    }
  }
  const cargar = useCallback(() => { setFallo(false); load().catch(() => setFallo(true)); }, [load]);
  useEffect(() => { cargar(); }, [cargar]);

  async function saveConfig() {
    if (!pid) return;
    setSaving(true);
    try {
      const res = await invoicesApi.updateConfig({
        projectId: pid, piePagoDefault, serieDefault, metodoDefault, facturaFueraCrm: facturaFuera,
      });
      if (res.success) {
        toast({ title: '✓ Configuración guardada' });
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } finally { setSaving(false); }
  }

  async function resetSequence() {
    if (!pid) return;
    if (!confirm(`Set ${resetAno}/${resetSerie} → próxima factura será ${resetAno}/${String(resetUltimo + 1).padStart(4, '0')}. ¿Continuar?`)) return;
    setResetting(true);
    try {
      const res = await invoicesApi.setSequence({ projectId: pid, ano: resetAno, serie: resetSerie, ultimoNumero: resetUltimo });
      if (res.success) {
        toast({ title: '✓ Secuencia actualizada' });
        await load();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } finally { setResetting(false); }
  }

  if (!pid) return <div className="p-8 text-muted-foreground">Selecciona un proyecto.</div>;
  if (!canEdit) return <div className="p-8 text-muted-foreground">Solo admin/superadmin/soporte puede ver esta página.</div>;

  return (
    <Pantalla>
      <PageHeader
        title="Configuración de facturación"
        subtitle={`Valores por defecto y numeración correlativa — ${activeProject?.nombre || ''}`}
        actions={(
          <Link to={`${invBase}/facturas/plantillas`} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            Diseñador<span className="max-sm:sr-only"> de facturas</span>
          </Link>
        )}
      />

      {fallo && <NoSeHaPodidoLeer que="los ajustes" onReintentar={cargar} />}

      <div className="border-b border-border bg-card px-4 py-5 lg:px-6">
        <PasoAPaso
          id="facturacion-configuracion"
          abiertoAlEmpezar={issuers.length === 0}
          que={<>Los datos con los que el CRM emite las facturas de este campus: qué empresa factura (razón social, NIF, dirección, IBAN y logo), con qué serie y desde qué número. Sin al menos una empresa no se puede facturar.</>}
          pasos={[
            <>Ten a mano la <Ruta>tarjeta de identificación fiscal</Ruta> de la empresa: de ahí salen la razón social exacta, el NIF/CIF y el domicilio fiscal. El IBAN, del banco; el logo, en PNG o JPG.</>,
            <>En <Ruta>Empresas emisoras</Ruta>, pulsa <Ruta>+ Añadir empresa</Ruta> y rellena razón social y NIF (obligatorios), dirección, ciudad, país e IBAN. Marca <Ruta>Empresa por defecto</Ruta> en la que más se use y pulsa <Ruta>Guardar</Ruta>. Repite con cada empresa que facture.</>,
            <>En <Ruta>Valores por defecto</Ruta>, pon la <Ruta>Serie por defecto</Ruta> (una letra o palabra corta: A, FAC…), el método de pago habitual y el <Ruta>Pie de pago</Ruta> con los datos del banco. Pulsa <Ruta>Guardar valores por defecto</Ruta>.</>,
            <>Revisa en <Ruta>Regímenes fiscales y coletillas</Ruta> el IVA y el texto legal de cada caso, y guarda cada uno.</>,
            <>Si vienes de otro programa de facturas, en <Ruta>Numeración correlativa</Ruta> (o en la serie de la empresa, si cada una lleva la suya) pon el año, la serie y el <Ruta>último número usado</Ruta>, y pulsa <Ruta>Aplicar</Ruta>: la siguiente factura seguirá esa numeración. Si empiezas de cero, no toques nada.</>,
          ]}
          alGuardar={<>Cada factura nueva lleva los datos de la empresa elegida (la «por defecto» sale ya puesta) y el siguiente número de su serie, sin huecos. Cambiar la empresa no toca las facturas ya emitidas.</>}
          comprobar={<>Crea un <Ruta>Nuevo presupuesto</Ruta> (Proforma) de prueba y descarga el PDF: mira que salgan bien la empresa, el NIF, la dirección y el logo. Ojo, a diferencia de una factura, la proforma también lleva número y queda emitida (se puede rectificar si hace falta), así que resérvala para un caso real. En <Ruta>Secuencias activas</Ruta>, abajo, se ve el último número usado de cada serie.</>}
        />
      </div>

      <div className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-4">
        <h3 className="font-semibold text-sm">Valores por defecto</h3>

        <div>
          <label htmlFor="cfg-serie" className="block text-xs font-semibold text-muted-foreground">Serie por defecto</label>
          <input id="cfg-serie" value={serieDefault} onChange={(e) => setSerieDefault(e.target.value)} maxLength={10}
            className="w-32 h-9 px-2 rounded-md border border-border bg-background text-sm mt-1" />
          <p className="text-xs text-muted-foreground mt-1">Ej: A, B, FAC, 2026...</p>
        </div>

        <div>
          <label htmlFor="cfg-metodo" className="block text-xs font-semibold text-muted-foreground">Método de pago por defecto</label>
          <select id="cfg-metodo" value={metodoDefault} onChange={(e) => setMetodoDefault(e.target.value)}
            className="w-full max-w-md h-9 px-2 rounded-md border border-border bg-background text-sm mt-1">
            <option value="transferencia">Transferencia bancaria</option>
            <option value="deposito">Depósito bancario</option>
            <option value="tarjeta">Tarjeta</option>
            <option value="tarjeta_stripe">Tarjeta (Stripe)</option>
            <option value="efectivo">Efectivo</option>
            <option value="bizum">Bizum</option>
            <option value="paypal">PayPal</option>
            <option value="fraccionado">Pago fraccionado</option>
            <option value="otro">Otro</option>
          </select>
        </div>

        <div>
          <label htmlFor="cfg-pie" className="block text-xs font-semibold text-muted-foreground">Pie de pago por defecto</label>
          <textarea id="cfg-pie" value={piePagoDefault} onChange={(e) => setPiePagoDefault(e.target.value)} rows={5}
            placeholder="Ej:&#10;Datos de pago:&#10;Banco Santander&#10;IBAN ES12 3456 7890 1234 5678 9012&#10;Concepto: Factura N.º (codigo)&#10;Vencimiento: 30 días"
            className="w-full px-3 py-2 rounded-md border border-border bg-background text-sm mt-1 font-mono" />
          <p className="text-xs text-muted-foreground mt-1">Aparece al pie del PDF. Editable por factura.</p>
        </div>

        <label className="flex max-w-2xl items-start gap-2 text-sm">
          <input type="checkbox" checked={facturaFuera} onChange={(e) => setFacturaFuera(e.target.checked)} className="mt-0.5 h-4 w-4 flex-none" />
          <span>
            Este campus no factura desde el CRM
            <span className="block text-xs text-muted-foreground">Sus facturas se hacen en otro programa. Las ventas y los cobros se registran igual, pero aquí no se emite ninguna factura ni salen como pendientes. Las que ya existen no se tocan.</span>
          </span>
        </label>

        <button onClick={saveConfig} disabled={saving}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
          <FloppyDisk size={14} /> {saving ? 'Guardando…' : 'Guardar valores por defecto'}
        </button>
      </div>

      {/* EMPRESAS EMISORAS (multi-emisor) */}
      <div className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm">Empresas emisoras</h3>
            <p className="text-xs text-muted-foreground mt-0.5">Empresas desde las que se pueden emitir facturas. Al crear una factura se elige cuál usar.</p>
          </div>
          <button onClick={() => { setLogoFile(null); setEditingIssuer({ pais: 'España', es_default: issuers.length === 0 }); }}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-sm font-medium text-primary hover:bg-muted">
            + Añadir empresa
          </button>
        </div>

        {issuers.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">Aún no hay empresas. Añade al menos una para poder elegir el emisor al facturar.</p>
        ) : (
          <div className="divide-y divide-border border-y border-border">
            {issuers.map(iss => (
              <div key={iss.id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="text-sm font-medium flex items-center gap-2">
                    {iss.razon_social}
                    {iss.es_default && <span className="text-[11px] font-medium px-1.5 py-px rounded-full bg-success-soft text-success-soft-foreground">Por defecto</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">{iss.nif}{iss.ciudad ? ` · ${iss.ciudad}` : ''}{iss.iban ? ` · ${iss.iban}` : ''}</div>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => { setLogoFile(null); setEditingIssuer(iss); }} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Editar</button>
                  <button onClick={() => removeIssuer(iss.id)} className="h-7 px-2.5 rounded-[7px] text-xs font-medium text-destructive hover:bg-destructive-soft">Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {editingIssuer && (
          <div className="border-l-2 border-primary pl-4 py-1 space-y-2">
            <h4 className="text-xs font-medium text-muted-foreground">{editingIssuer.id ? 'Editar empresa' : 'Nueva empresa'}</h4>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Razón social *" value={editingIssuer.razon_social || ''} onChange={e => setEditingIssuer({ ...editingIssuer, razon_social: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="NIF / CIF *" value={editingIssuer.nif || ''} onChange={e => setEditingIssuer({ ...editingIssuer, nif: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="Dirección" value={editingIssuer.direccion || ''} onChange={e => setEditingIssuer({ ...editingIssuer, direccion: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm col-span-2" />
              <input placeholder="Ciudad" value={editingIssuer.ciudad || ''} onChange={e => setEditingIssuer({ ...editingIssuer, ciudad: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="Código postal" value={editingIssuer.cp || ''} onChange={e => setEditingIssuer({ ...editingIssuer, cp: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="País" value={editingIssuer.pais || ''} onChange={e => setEditingIssuer({ ...editingIssuer, pais: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="Email" value={editingIssuer.email || ''} onChange={e => setEditingIssuer({ ...editingIssuer, email: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="Teléfono" value={editingIssuer.telefono || ''} onChange={e => setEditingIssuer({ ...editingIssuer, telefono: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              <input placeholder="IBAN" value={editingIssuer.iban || ''} onChange={e => setEditingIssuer({ ...editingIssuer, iban: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              {/* Sale debajo del IBAN en las facturas por transferencia (Carlos, 30/09). */}
              <input placeholder="BIC/SWIFT" value={editingIssuer.bic || ''} onChange={e => setEditingIssuer({ ...editingIssuer, bic: e.target.value.toUpperCase() })} className="h-9 px-2 rounded border border-border bg-background text-sm font-mono" />
              <input placeholder="Logo (URL de la imagen)" value={editingIssuer.logo_url || ''} onChange={e => { setEditingIssuer({ ...editingIssuer, logo_url: e.target.value }); setLogoFile(null); }} className="h-9 px-2 rounded border border-border bg-background text-sm col-span-2" />
            </div>
            {/* Numeración propia de esta empresa emisora */}
            <div className="border-t border-border/60 pt-2 mt-1">
              <p className="text-xs font-semibold text-muted-foreground mb-1">Numeración de facturas de esta empresa</p>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Serie (ej: A, FAC, 2026)" value={editingIssuer.serie || ''} maxLength={10} onChange={e => setEditingIssuer({ ...editingIssuer, serie: e.target.value })} className="h-9 px-2 rounded border border-border bg-background text-sm" />
                <input placeholder="Nº desde el que arranca (último emitido)" type="number" min={0} value={issuerNumInicial} onChange={e => setIssuerNumInicial(e.target.value)} className="h-9 px-2 rounded border border-border bg-background text-sm" />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Cada empresa lleva su propia serie/correlativo. Ej: si en tu sistema anterior ibas por la <b>200</b>, pon serie <code className="px-1 bg-muted rounded">A</code> y número <code className="px-1 bg-muted rounded">200</code> → la próxima será <code className="px-1 bg-muted rounded">A 0201</code>. Los abonos usan serie <code className="px-1 bg-muted rounded">R{(editingIssuer.serie || 'A').trim() || 'A'}</code>.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border text-sm cursor-pointer hover:bg-muted">
                Subir logo del servidor
                <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden"
                  onChange={e => { const f = e.target.files?.[0] || null; setLogoFile(f); }} />
              </label>
              <span className="text-xs text-muted-foreground">{logoFile ? `Archivo: ${logoFile.name}` : 'O pega una URL arriba'}</span>
              {(logoFile || editingIssuer.logo_url) && (
                <img
                  src={logoFile ? URL.createObjectURL(logoFile) : (editingIssuer.logo_url as string)}
                  alt="logo"
                  className="h-10 max-w-[160px] object-contain border border-border rounded bg-white"
                  onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              )}
            </div>
            <textarea placeholder="Pie de página por defecto (instrucciones de pago, etc.)" value={editingIssuer.pie_default || ''} onChange={e => setEditingIssuer({ ...editingIssuer, pie_default: e.target.value })} rows={2} className="w-full px-2 py-1.5 rounded border border-border bg-background text-sm" />
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={!!editingIssuer.es_default} onChange={e => setEditingIssuer({ ...editingIssuer, es_default: e.target.checked })} />
              Empresa por defecto (se preselecciona al facturar)
            </label>
            <div className="flex gap-2">
              <button onClick={saveIssuer} disabled={uploadingLogo} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">{uploadingLogo ? 'Subiendo logo…' : 'Guardar'}</button>
              <button onClick={() => { setEditingIssuer(null); setLogoFile(null); }} className="h-9 px-3 rounded-md border border-border text-sm hover:bg-muted">Cancelar</button>
            </div>
          </div>
        )}
      </div>

      {/* REGÍMENES FISCALES + COLETILLAS */}
      <div className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
        <div>
          <h3 className="font-semibold text-sm">Regímenes fiscales y coletillas</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Textos legales que se imprimen en la factura según el caso (España exento, Canarias, UE B2B, fuera UE…). Editables — valida los textos con tu asesoría.</p>
        </div>
        {regimenes.length === 0 ? (
          <p className="text-xs text-muted-foreground italic">Sin regímenes cargados.</p>
        ) : (
          <div className="divide-y divide-border border-y border-border">
            {regimenes.map((r) => (
              <div key={r.id} className="py-3 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <input value={r.nombre} onChange={(e) => patchRegimen(r.id, { nombre: e.target.value })} disabled={!canEdit}
                    className="flex-1 min-w-[180px] h-8 px-2 rounded border border-border bg-background text-sm font-medium" />
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={r.aplica_iva} onChange={(e) => patchRegimen(r.id, { aplica_iva: e.target.checked })} disabled={!canEdit} /> Lleva IVA
                  </label>
                  <input type="number" min={0} max={21} value={Number(r.iva_pct)} onChange={(e) => patchRegimen(r.id, { iva_pct: Number(e.target.value) })} disabled={!canEdit}
                    className="w-16 h-8 px-2 rounded border border-border bg-background text-sm" title="% IVA" />
                  <span className="text-xs text-muted-foreground">% IVA</span>
                  {canEdit && (
                    <button onClick={() => saveRegimen(r)} disabled={savingRegimen === r.id}
                      className="ml-auto h-8 px-2.5 rounded-[7px] text-sm font-medium text-primary hover:bg-muted disabled:opacity-50">
                      {savingRegimen === r.id ? '…' : 'Guardar'}
                    </button>
                  )}
                </div>
                <textarea value={r.coletilla || ''} onChange={(e) => patchRegimen(r.id, { coletilla: e.target.value })} disabled={!canEdit}
                  rows={2} placeholder="Coletilla legal (déjala vacía si no aplica, ej. 21% España)"
                  className="w-full px-2 py-1.5 rounded border border-border bg-background text-xs" />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-4">
        <h3 className="font-semibold text-sm">Numeración correlativa</h3>
        <p className="text-xs text-muted-foreground">
          Permite indicar desde qué número arrancan las facturas. Útil para migrar desde otro sistema
          (ej: si ya emitiste 200 facturas, configura <code className="px-1 bg-muted rounded">último = 200</code> →
          la próxima será 0201).
        </p>

        <div className="grid grid-cols-2 gap-3 items-end sm:grid-cols-4">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Año</label>
            <input type="number" value={resetAno} onChange={(e) => setResetAno(Number(e.target.value))}
              className="w-full h-9 px-2 rounded-md border border-border bg-background text-sm mt-1" />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Serie</label>
            <input value={resetSerie} onChange={(e) => setResetSerie(e.target.value)} maxLength={10}
              className="w-full h-9 px-2 rounded-md border border-border bg-background text-sm mt-1" />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Último número usado</label>
            <input type="number" min="0" value={resetUltimo} onChange={(e) => setResetUltimo(Number(e.target.value))}
              className="w-full h-9 px-2 rounded-md border border-border bg-background text-sm mt-1" />
          </div>
          <button onClick={resetSequence} disabled={resetting}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[7px] text-sm font-medium text-primary hover:bg-muted disabled:opacity-50">
            <ArrowsClockwise size={14} /> {resetting ? '…' : 'Aplicar'}
          </button>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-muted-foreground mb-2">Secuencias activas</h4>
          {sequences.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">Aún no se ha emitido ninguna factura en este proyecto.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-y border-border">
                <tr>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Año</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Serie</th>
                  <th className="px-3 py-2 text-right text-xs text-muted-foreground">Último número</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Próxima factura</th>
                </tr>
              </thead>
              <tbody>
                {sequences.map(s => (
                  <tr key={`${s.ano}-${s.serie}`} className="border-b border-border/60 last:border-0">
                    <td className="px-3 py-2">{s.ano}</td>
                    <td className="px-3 py-2 font-mono">{s.serie}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.ultimo_numero}</td>
                    <td className="px-3 py-2 font-mono text-primary">{s.ano}/{String(s.ultimo_numero + 1).padStart(4, '0')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Pantalla>
  );
}
