import client from '@/shared/api/client';

export type AQuien = 'gestion' | 'equipo';
export type Programada = {
  version: string; campo: string; a_quien: AQuien; enviado_at: string | null; error: string | null; programado_por: string | null;
};

/** La hora puesta para la nota de una versión y a quién le llegaría. */
export async function traerProgramada(version: string, aQuien: AQuien): Promise<{ programada: Programada | null; personas: Array<{ id: number; nombre: string }> }> {
  return (await client.get(`/novedades/${version}/programada?aQuien=${aQuien}`)).data;
}

/** `cuando`: hora de Madrid («2026-12-30T09:00»); null la quita. */
export async function programarNota(version: string, cuando: string | null, aQuien: AQuien) {
  return (await client.put(`/novedades/${version}/programada`, { cuando, aQuien })).data;
}

export async function enviarNotaAhora(version: string, aQuien: AQuien): Promise<{ personas: number; correos: number }> {
  return (await client.post(`/novedades/${version}/enviar`, { alcance: 'equipo', aQuien })).data;
}
