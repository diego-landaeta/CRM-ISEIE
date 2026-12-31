import { useEffect, useState, type FormEvent } from 'react';
import { Seccion } from '@/shared/components/ui/Seccion';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import { toast } from '@/shared/hooks/useToast';
import { horasApi, errorDe, type AjustesGenerales, type ModoCapturas, type PersonaAjustes, type Ensayo } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { CAMPO } from '../formato';

type Campos = Record<string, string>;
const aTexto = (o: object, claves: string[]): Campos => Object.fromEntries(
  claves.map((c) => [c, String((o as Record<string, unknown>)[c] ?? '')]),
);
const numero = (v: string) => (v === '' ? null : Number(v));

const DEL_CONTADOR = ['capturas', 'cada_min', 'pausa_min'];
const GENERALES = [...DEL_CONTADOR, 'guardar_dias', 'dias_tras_pago'];
const contador = (c: Campos) => ({
  capturas: (c.capturas || null) as ModoCapturas | null, cada_min: numero(c.cada_min), pausa_min: numero(c.pausa_min),
});

/** Los tres ajustes del contador, iguales en lo general y en cada persona. */
function CamposDelContador({ campos, cambiar, conGeneral, apagados }: {
  campos: Campos; cambiar: (c: Campos) => void; conGeneral?: boolean; apagados?: boolean;
}) {
  const vacio = conGeneral ? 'Lo general' : undefined;
  return (
    <>
      <label className="grid gap-1 text-xs text-muted-foreground">
        Capturas
        <select className={`${CAMPO} text-foreground`} disabled={apagados} value={campos.capturas} onChange={(e) => cambiar({ ...campos, capturas: e.target.value })}>
          {conGeneral && <option value="">{vacio}</option>}
          <option value="completas">Completas</option>
          <option value="borrosas">Borrosas</option>
          <option value="sin">Sin capturas</option>
        </select>
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground">
        Una captura cada (minutos)
        <input type="number" min={1} max={10} className={`${CAMPO} text-foreground`} disabled={apagados} placeholder={vacio} value={campos.cada_min} onChange={(e) => cambiar({ ...campos, cada_min: e.target.value })} />
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground">
        Se para sin actividad a los (minutos)
        <input type="number" min={1} max={30} className={`${CAMPO} text-foreground`} disabled={apagados} placeholder={vacio} value={campos.pausa_min} onChange={(e) => cambiar({ ...campos, pausa_min: e.target.value })} />
      </label>
    </>
  );
}

async function guardar(fn: () => Promise<unknown>) {
  try {
    await fn();
    toast({ title: 'Ajustes guardados' });
    return true;
  } catch (e) {
    toast({ title: 'No se pudo guardar', description: errorDe(e), variant: 'destructive' });
    return false;
  }
}

function Generales() {
  const { datos, error, recargar } = useCarga(horasApi.ajustes, []);
  const [campos, setCampos] = useState<Campos | null>(null);
  useEffect(() => { if (datos) setCampos(aTexto(datos.general || {}, GENERALES)); }, [datos]);
  const puede = !!datos?.puede_generales;

  function enviar(e: FormEvent) {
    e.preventDefault();
    const c = campos!;
    const body: Partial<AjustesGenerales> = { ...contador(c) };
    if (c.guardar_dias) body.guardar_dias = Number(c.guardar_dias);
    if (c.dias_tras_pago) body.dias_tras_pago = Number(c.dias_tras_pago);
    guardar(() => horasApi.guardarAjustes(body));
  }

  return (
    <Seccion titulo="Generales" detalle={datos && !puede ? 'Valen para todas las empresas: solo los cambia un superadmin.' : 'Valen para todas las personas que no tengan los suyos.'}>
      {error && <NoSeHaPodidoLeer que="los ajustes" onReintentar={recargar} />}
      {!error && !campos && <p className="text-sm text-muted-foreground">Cargando ajustes…</p>}
      {campos && (
        <form onSubmit={enviar} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <CamposDelContador campos={campos} cambiar={setCampos} apagados={!puede} />
          <label className="grid gap-1 text-xs text-muted-foreground">
            Plazo máximo sin pago (días, aún no borra)
            <input type="number" min={1} max={365} className={`${CAMPO} text-foreground`} disabled={!puede} value={campos.guardar_dias} onChange={(e) => setCampos({ ...campos, guardar_dias: e.target.value })} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Tras pagar la factura, borrar a los (días)
            <input type="number" min={0} max={90} className={`${CAMPO} text-foreground`} disabled={!puede} value={campos.dias_tras_pago} onChange={(e) => setCampos({ ...campos, dias_tras_pago: e.target.value })} />
          </label>
          {puede && <div className="sm:col-span-2 lg:col-span-3"><Button type="submit">Guardar generales</Button></div>}
        </form>
      )}
      {puede && <Borrado />}
    </Seccion>
  );
}

/** El ensayo: qué se borraría hoy. No borra nada. */
function Borrado() {
  const [visto, setVisto] = useState<Ensayo | null>(null);
  async function mirar() {
    try {
      setVisto((await horasApi.ensayoDeBorrado()).data ?? null);
    } catch (e) {
      toast({ title: 'No se pudo comprobar', description: errorDe(e), variant: 'destructive' });
    }
  }
  return (
    <div className="mt-3 space-y-2 text-sm">
      <Button type="button" variant="outline" onClick={mirar}>Ver qué capturas se borrarían</Button>
      {visto && (
        <p className="text-muted-foreground">
          Se borrarían {visto.capturas} capturas de meses pagados. El borrado automático está {visto.activo ? 'encendido' : 'apagado'}.
        </p>
      )}
      {!!visto?.meses.length && (
        <ul>{visto.meses.map((m) => <li key={`${m.user_id}-${m.mes}`}>{m.persona} · {m.mes} · {m.capturas}</li>)}</ul>
      )}
    </div>
  );
}

function PorPersona() {
  const { datos, error, recargar, releer } = useCarga(horasApi.personas, []);
  const [elegida, setElegida] = useState<PersonaAjustes | null>(null);
  const [campos, setCampos] = useState<Campos | null>(null);
  const [conservar, setConservar] = useState(false);

  function elegir(id: string) {
    const p = datos?.find((x) => String(x.user_id) === id) || null;
    setElegida(p);
    setCampos(p ? aTexto(p, DEL_CONTADOR) : null);
    setConservar(!!p?.conservar);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (await guardar(() => horasApi.guardarPersona(elegida!.user_id, { ...contador(campos!), conservar }))) releer();
  }

  return (
    <Seccion titulo="Por persona" detalle="La tarifa por hora no se pone aquí: sale de su ficha en Facturas de colaboradores.">
      {error && <NoSeHaPodidoLeer que="las personas" onReintentar={recargar} />}
      {!error && !datos && <p className="text-sm text-muted-foreground">Cargando personas…</p>}
      {datos?.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay nadie que use el contador.</p>}
      {!!datos?.length && (
        <select className={`${CAMPO} w-full sm:w-72`} value={elegida?.user_id ?? ''} onChange={(e) => elegir(e.target.value)} aria-label="Persona">
          <option value="">Elige una persona</option>
          {datos.map((p) => <option key={p.user_id} value={p.user_id}>{p.nombre}</option>)}
        </select>
      )}
      {elegida && campos && (
        <form onSubmit={enviar} className="mt-3 grid gap-3 sm:grid-cols-3">
          <CamposDelContador campos={campos} cambiar={setCampos} conGeneral />
          <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input type="checkbox" checked={conservar} onChange={(e) => setConservar(e.target.checked)} />
            No borrar sus capturas aunque el mes esté pagado
          </label>
          <div className="sm:col-span-3"><Button type="submit">Guardar para {elegida.nombre}</Button></div>
        </form>
      )}
    </Seccion>
  );
}

export default function Ajustes() {
  return (
    <>
      <Generales />
      <PorPersona />
    </>
  );
}
