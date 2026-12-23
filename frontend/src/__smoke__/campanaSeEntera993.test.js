// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';

/*
  #1420: lo que se lee en Notificaciones baja el globo de la campana en el acto,
  no un minuto después. La campana oye `AVISOS_LEIDOS`.
*/
vi.mock('@/shared/api/client', () => ({ default: { patch: vi.fn(async () => ({ success: true })) } }));
const { marcarGrupoLeido, marcarTodasLeidas, AVISOS_LEIDOS } = await import('@/modules/notificaciones/api/avisos.api');
const { default: client } = await import('@/shared/api/client');

describe('la campana se entera de lo leído en Notificaciones (gemela de CRM#1420)', () => {
  it.each([
    ['abrir un aviso', () => marcarGrupoLeido('task_asignada:1')],
    ['«Marcar todas»', () => marcarTodasLeidas()],
  ])('%s avisa a la campana', async (_n, accion) => {
    const oido = vi.fn();
    window.addEventListener(AVISOS_LEIDOS, oido);
    await accion();
    window.removeEventListener(AVISOS_LEIDOS, oido);
    expect(oido).toHaveBeenCalledTimes(1);
  });

  it('si el servidor falla, no avisa: el globo no baja por algo que no se guardó', async () => {
    client.patch.mockRejectedValueOnce(new Error('caído'));
    const oido = vi.fn();
    window.addEventListener(AVISOS_LEIDOS, oido);
    await marcarTodasLeidas().catch(() => {});
    window.removeEventListener(AVISOS_LEIDOS, oido);
    expect(oido).not.toHaveBeenCalled();
  });
});
