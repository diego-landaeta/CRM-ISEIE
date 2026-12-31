import { useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import { toast } from '@/shared/hooks/useToast';
import { errorDe, horasApi, type Sistema } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';

const NOMBRE: Record<Sistema, string> = { windows: 'Windows', linux: 'Linux' };

/** El programa del contador: sin él no se cuentan horas, por eso va arriba del todo. */
export default function Descarga() {
  const { datos, error } = useCarga(() => horasApi.instaladores(), []);
  const [bajando, setBajando] = useState(false);

  const bajar = async (sistema: Sistema) => {
    setBajando(true);
    try {
      // Se pide otra vez: la firma caduca a los 15 minutos.
      const elegido = (await horasApi.instaladores()).data?.find((i) => i.sistema === sistema);
      if (!elegido) throw new Error('El programa ya no está en el servidor. Avisa a soporte.');
      const a = document.createElement('a');
      a.href = horasApi.urlInstalador(elegido);
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast({ title: 'Descarga en marcha', description: `Pesa ${elegido.mb} MB. Mírala en las descargas del navegador.` });
    } catch (e) {
      toast({ title: 'No se pudo descargar', description: errorDe(e), variant: 'destructive' });
    } finally {
      setBajando(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-3 text-sm lg:px-6">
      <div className="min-w-0 flex-1 basis-72">
        <p className="font-medium">Programa para el ordenador</p>
        <p className="text-muted-foreground">
          Las horas se cuentan con este programa. Instálalo, entra con tu correo y tu contraseña del CRM y pulsa Iniciar.
        </p>
        {datos?.some((i) => i.sistema === 'linux') && (
          <p className="text-xs text-muted-foreground">En Linux, antes de abrirlo, permite ejecutarlo como programa en sus propiedades.</p>
        )}
      </div>
      {datos?.map(({ sistema, mb }) => (
        <Button key={sistema} type="button" size="sm" variant="outline" disabled={bajando} onClick={() => bajar(sistema)}>
          <DownloadSimple className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Descargar para {NOMBRE[sistema]} ({mb} MB)
        </Button>
      ))}
      {(error || datos?.length === 0) && <p className="text-muted-foreground">La descarga no está disponible ahora. Avisa a soporte.</p>}
    </div>
  );
}
