import { useEffect, useState } from 'react';
import { Phone } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { getEstado } from '../api/zadarma.api';
import { abrirTelefono } from '../lib/telefono';

interface Props {
  /** En el menú lateral va ancho y con su nombre: el icono de la cabecera no se encontraba (Diego, 23/12). */
  enMenu?: boolean;
  plegado?: boolean;
  /** En el «Más» del móvil: una fila como las demás, con las clases del menú. */
  claseFila?: string;
  /** En el móvil, cierra el menú al abrir el teléfono. */
  onAbrir?: () => void;
}

/** «Teléfono», en la cabecera y en el menú: escribir un número y llamar. Solo para quien tiene extensión de Zadarma en algún campus. */
export default function BotonTelefono({ enMenu = false, plegado = false, claseFila, onAbrir }: Props) {
  const { can } = usePermission();
  const permiso = can('zadarma.llamar');
  const [puede, setPuede] = useState(false);
  useEffect(() => {
    if (!permiso) { setPuede(false); return undefined; }
    let vivo = true;
    getEstado().then((l) => { if (vivo) setPuede(l.some((c) => c.extension)); });
    return () => { vivo = false; };
  }, [permiso]);
  if (!puede) return null;
  if (claseFila) {
    return (
      <button type="button" onClick={() => { abrirTelefono(); onAbrir?.(); }} aria-label="Llamar por teléfono" className={`${claseFila} w-full text-left`}>
        <Phone size={16} weight="regular" className="flex-shrink-0 text-tenue" />
        <span className="truncate">Teléfono</span>
      </button>
    );
  }
  if (enMenu) {
    return (
      <button type="button" onClick={() => { abrirTelefono(); onAbrir?.(); }} aria-label="Llamar por teléfono" title="Llamar a un número"
        className={`mb-2.5 flex h-8 w-full flex-shrink-0 items-center gap-2 rounded-md border border-border bg-lienzo text-sm font-medium text-foreground transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${plegado ? 'justify-center' : 'px-[9px]'}`}>
        <Phone size={16} weight="fill" className="flex-shrink-0 text-primary" />
        {!plegado && <span className="truncate">Teléfono</span>}
      </button>
    );
  }
  return (
    <button type="button" onClick={() => abrirTelefono()} data-recorrido="telefono-boton" aria-label="Teléfono" title="Teléfono: llamar a un número"
      className="flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Phone size={17} weight="regular" />
    </button>
  );
}
