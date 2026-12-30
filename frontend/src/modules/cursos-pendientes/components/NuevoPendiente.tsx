import { useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import { toast } from '@/shared/hooks/useToast';
import { cursosApi, TIPOS, type ResumenCampus, type TipoCurso } from '../api/cursosPendientes.api';

/**
 * Un pendiente nuevo: para cuando se vende algo que todavía no existe en el campus.
 * Una formación, un pendiente abierto por campus: si ya hay uno de esa formación,
 * el servidor no crea otro y avisa (las alumnas se suman desde su ficha).
 */
export default function NuevoPendiente({ campus, campusInicial, onCerrar, onCreado }: {
  campus: ResumenCampus[];
  campusInicial: number | null;
  onCerrar: () => void;
  onCreado: () => void;
}) {
  const [proyecto, setProyecto] = useState<number | ''>(campusInicial ?? (campus.length === 1 ? campus[0].project_id : ''));
  const [nombre, setNombre] = useState('');
  const [tipo, setTipo] = useState<TipoCurso>('curso');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    if (!proyecto || !nombre.trim()) return;
    setGuardando(true);
    try {
      const r = await cursosApi.crear({ project_id: proyecto, nombre: nombre.trim(), tipo });
      toast(r.nuevo
        ? { title: 'Pendiente creado', description: 'Ahora hay que asignarle una tutora.' }
        : { title: 'Ya había uno abierto', description: 'Esa formación ya tiene un pendiente abierto en ese campus: no se ha duplicado.' });
      onCreado();
    } catch (e) {
      toast({ title: 'No se pudo crear', description: (e as Error).message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  return (
    <Dialogo
      open
      onClose={onCerrar}
      bloqueado={guardando}
      titulo="Nuevo pendiente"
      accion={{ texto: guardando ? 'Guardando…' : 'Crear', disabled: guardando || !proyecto || !nombre.trim(), onClick: guardar }}
    >
      <Field label="Campus" required htmlFor="np-campus">
        <select id="np-campus" value={proyecto} onChange={(e) => setProyecto(e.target.value ? Number(e.target.value) : '')} className={inputClass}>
          <option value="">Elige el campus</option>
          {campus.map((c) => <option key={c.project_id} value={c.project_id}>{c.campus}</option>)}
        </select>
      </Field>
      <Field label="Formación" required hint="Tal como se vendió." htmlFor="np-nombre">
        <input id="np-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={255} className={inputClass} />
      </Field>
      <Field label="Tipo" htmlFor="np-tipo" hint="Para medir la carga: un máster pesa más.">
        <select id="np-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoCurso)} className={inputClass}>
          {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
    </Dialogo>
  );
}
