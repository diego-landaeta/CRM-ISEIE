import client from '@/shared/api/client';

/** El envío de los enlaces del mes. Las horas (`campo`, `hasta`…) son de Madrid. */
export type PersonaDelEnvio = {
  colaborador_id: number; nombre: string; email: string; tipo: string | null;
  estado: 'pendiente' | 'fuera' | 'enviado' | 'subida'; enviado_at: string | null; preparada: boolean;
};
export type EmpresaDelEnvio = {
  issuer_id: number; razon_social: string; campo: string; cambiada: boolean; cambiado_por: string | null; personas: PersonaDelEnvio[];
};
export type EnvioDelMes = {
  periodo: string; ahora: string; hasta: string; de_serie: string; correos: boolean; empresas: EmpresaDelEnvio[];
};
type R<T> = Promise<{ success: boolean; data: T }>;
const BASE = '/facturas-colaborador/envio';

export const envioMesApi = {
  ver: () => client.get(BASE) as unknown as R<EnvioDelMes>,
  fecha: (issuerId: number, cuando: string | null) => client.put(`${BASE}/fecha`, { issuerId, cuando }) as unknown as R<EnvioDelMes>,
  persona: (issuerId: number, colaboradorId: number, fuera: boolean) =>
    client.put(`${BASE}/persona`, { issuerId, colaboradorId, fuera }) as unknown as R<EnvioDelMes>,
  ahora: (issuerId: number, colaboradorId: number | null = null) =>
    client.post(`${BASE}/ahora`, { issuerId, colaboradorId }) as unknown as R<{ preparados: number; mandados: number; estado: EnvioDelMes }>,
};
