import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Key, UsersThree } from '@phosphor-icons/react';
import * as tasksApi from '@/modules/tasks/api/tasks.api';
import usePermission from '@/shared/hooks/usePermission';

/**
 * Tus equipos del tablero, con tu cargo (Diego, 26/10/2026: «la tarjeta y el
 * perfil enseñan Equipo · Cargo»), y el atajo para cambiar la contraseña, que
 * vive en «Mi perfil».
 */
export default function MisEquipos() {
  const [equipos, setEquipos] = useState(null);
  const { can } = usePermission();
  // Sin tablero no hay equipos: no se pregunta, que el servidor da 403 (#631).
  const conTablero = can('tasks.view_own') || can('tasks.view_all');
  useEffect(() => {
    if (!conTablero) { setEquipos(false); return undefined; }
    let vivo = true;
    tasksApi.getMyTeams().then((e) => { if (vivo) setEquipos(e); }).catch(() => { if (vivo) setEquipos(false); });
    return () => { vivo = false; };
  }, [conTablero]);

  return (
    <div className="space-y-2 border-b border-border bg-card px-4 py-4 lg:px-6">
      <div className="flex items-center gap-2">
        <UsersThree size={16} className="text-muted-foreground" aria-hidden="true" />
        <h3 className="text-sm font-semibold">Tus equipos</h3>
      </div>
      {equipos === false ? (
        <p className="text-sm text-muted-foreground">Tu rol no tiene tablero de tareas.</p>
      ) : equipos === null ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : equipos.length === 0 ? (
        <p className="text-sm text-muted-foreground">No estás en ningún equipo del tablero.</p>
      ) : (
        <ul className="space-y-1">
          {equipos.map((e) => (
            <li key={e.team_id} className="text-sm">
              <span className="font-semibold">{e.team_name}</span> · {e.cargo}
              <span className="text-muted-foreground"> ({e.empresa})</span>
            </li>
          ))}
        </ul>
      )}
      <Link to="/perfil" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
        <Key size={14} /> Cambiar tu contraseña
      </Link>
    </div>
  );
}
