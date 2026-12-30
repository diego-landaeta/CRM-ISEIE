/**
 * Sube lo pendiente: primero los tramos y luego sus capturas. Lo que el CRM
 * rechaza (409, 422) se aparta; con un fallo de red o de acceso se para y todo
 * queda para la siguiente vez.
 */
export async function sincronizar(cola, api) {
  const resultado = { subidos: 0, apartados: 0, parado: null, hoy: null };
  const envios = [
    ...cola.lista('tramos').map((t) => ['tramos', t]),
    ...cola.lista('capturas').map((c) => ['capturas', c]),
  ];
  for (const [tipo, envio] of envios) {
    try {
      if (tipo === 'tramos') {
        const r = await api.tramo(envio);
        resultado.hoy = r?.hoy ?? resultado.hoy;
        // Si mientras subía se alargó, el fichero ya es otro y no se quita.
        const ahora = cola.lista('tramos').find((t) => t.id === envio.id);
        if (ahora && (ahora.fin !== envio.fin || ahora.abierto !== envio.abierto)) continue;
      } else {
        await api.captura(envio, cola.imagen(envio.id));
      }
      cola.quitar(tipo, envio.id);
      resultado.subidos += 1;
    } catch (err) {
      const que = err.que || 'reintentar';
      if (que !== 'apartar') return { ...resultado, parado: { que, mensaje: err.message } };
      cola.apartar(tipo, envio, err.message);
      resultado.apartados += 1;
    }
  }
  return resultado;
}
