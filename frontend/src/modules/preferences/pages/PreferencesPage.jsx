import { useProjectContext } from '@/contexts/ProjectContext';
import { usePreferences } from '../hooks/usePreferences';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda L).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { tonoElegido } from '@/shared/components/ui/Segmentado';
import { Eye, Sliders } from '@phosphor-icons/react';
import AvisosPorCorreo from '../components/AvisosPorCorreo';
import MisEquipos from '../components/MisEquipos';
import { Pantalla } from '@/shared/components/ui/Seccion';

export default function PreferencesPage() {
  const { activeProject } = useProjectContext();
  const { preferences, update, loading } = usePreferences(activeProject?.id);

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Mis preferencias"
        subtitle="Personaliza cómo ves el CRM. Solo afecta a tu cuenta."
        actions={<VerRecorrido id="preferencias" listo={!loading} />}
      />

        {/* Los avisos por correo van los PRIMEROS: es lo unico de esta
            pantalla que cambia lo que le LLEGA a alguien, y por tanto lo
            que de verdad se viene a buscar aqui. El resto es como se ve. */}
        <div data-recorrido="preferencias-avisos"><AvisosPorCorreo /></div>

      <div data-recorrido="preferencias-equipos"><MisEquipos /></div>

      <div className="space-y-4 border-b border-border py-4 px-4 lg:px-6" data-recorrido="preferencias-densidad">
        <div className="flex items-center gap-2">
          <Sliders size={16} className="text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Densidad de tablas</h3>
        </div>
        <div className="flex gap-2">
          {['comfortable', 'compact'].map(d => (
            <button key={d} onClick={() => update({ table_density: d })}
              className={`inline-flex border items-center justify-center gap-2 h-8 px-3 rounded-[7px] text-sm font-medium border-border ${tonoElegido(preferences.table_density === d)}`}>
              {d === 'comfortable' ? 'Cómodo' : 'Compacto'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4 border-b border-border py-4 px-4 lg:px-6" data-recorrido="preferencias-tema">
        <div className="flex items-center gap-2">
          <Eye size={16} className="text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Tema preferido</h3>
        </div>
        <div className="flex gap-2">
          {[
            { v: null, label: 'Auto (sistema)' },
            { v: 'light', label: 'Claro' },
            { v: 'dark', label: 'Oscuro' },
          ].map(t => (
            <button key={t.label} onClick={() => update({ theme_preference: t.v })}
              className={`inline-flex border items-center justify-center gap-2 h-8 px-3 rounded-[7px] text-sm font-medium border-border ${tonoElegido(preferences.theme_preference === t.v)}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="border-b border-border px-4 py-4 lg:px-6">
        <h3 className="mb-1 text-sm font-semibold">Apartados del menú ocultos</h3>
        <p className="text-xs text-muted-foreground mb-3">Los que no quieres ver en tu menú lateral.</p>
        <p className="text-sm text-muted-foreground italic">{preferences.hidden_sidebar_items.length} ocultos.</p>
      </div>

      <div className="border-b border-border py-4 px-4 lg:px-6">
        <h3 className="mb-1 text-sm font-semibold">Filtros guardados</h3>
        <p className="text-xs text-muted-foreground mb-3">Filtros personalizados de listados.</p>
        {preferences.saved_filters.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">No tienes filtros guardados aún. Aparecen aquí cuando guardas un filtro desde Leads.</p>
        ) : (
          <ul className="space-y-1">
            {preferences.saved_filters.map(f => (
              <li key={f.id} className="text-sm">{f.name} · {f.scope}</li>
            ))}
          </ul>
        )}
      </div>

      {loading && <p className="text-xs text-muted-foreground">Cargando…</p>}
    </Pantalla>
  );
}
