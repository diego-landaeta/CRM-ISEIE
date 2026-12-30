import type { Conector } from '../api/connectors.api';

/**
 * De quién es un conector o una conexión de Claude: todo el sistema, una
 * empresa entera o un campus. Diego, 29/09: «que puedas ver quién gestiona o
 * quién creó un MCP y en dónde». El «en dónde» es esto.
 */
export default function ParaQuien({ c }: { c: Pick<Conector, 'alcance' | 'empresa' | 'proyecto'> }) {
  if (c.alcance === 'sistema') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-info-soft text-info-soft-foreground">
        Todo el sistema
      </span>
    );
  }
  if (c.alcance === 'empresa') {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-info-soft text-info">
        Toda {c.empresa || 'la empresa'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-info-soft text-info-soft-foreground">
      {c.proyecto || 'Un campus'}
    </span>
  );
}
