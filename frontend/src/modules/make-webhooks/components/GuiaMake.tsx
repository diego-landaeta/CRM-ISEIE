import PasoAPaso, { EnlaceFuera, Ruta } from '@/shared/components/ui/PasoAPaso';

/**
 * El paso a paso de un conector de Make (#893): de la lista, para empezar, y
 * del detalle, donde están la URL y el secret. Sustituye al cuadro azul que
 * había en el detalle, que no decía cómo se pasa de Pruebas a Activo.
 */
export default function GuiaMake({ abiertoAlEmpezar = false }: { abiertoAlEmpezar?: boolean }) {
  return (
    <PasoAPaso
      id="make"
      abiertoAlEmpezar={abiertoAlEmpezar}
      que={<>Un conector de Make es una dirección del CRM a la que un escenario de Make manda prospectos (de Facebook Lead Ads, de un formulario de Elementor, de una hoja de cálculo…). Primero se prueba en <strong>Pruebas</strong>, que solo guarda el payload para inspección; en <strong>Activo</strong> aplica el mapeo y crea leads.</>}
      pasos={[
        <>Aquí, en la lista, pulsa <Ruta>Nuevo conector</Ruta> y entra en él. Nace en <Ruta>Pruebas</Ruta>.</>,
        <>En <EnlaceFuera href="https://www.make.com/">make.com</EnlaceFuera>, abre el escenario que recibe los formularios y añade al final el módulo <Ruta>HTTP › Make a request</Ruta>.</>,
        <>En ese módulo: <Ruta>URL</Ruta> = la <Ruta>URL del webhook</Ruta> de este conector (botón de copiar); <Ruta>Method</Ruta> = <code>POST</code>; en <Ruta>Headers</Ruta>, una cabecera <code>X-Make-Secret</code> con el <Ruta>Secret</Ruta> de este conector.</>,
        <><Ruta>Body type</Ruta> = <Ruta>Raw</Ruta> / <Ruta>JSON</Ruta>, y en el cuerpo los datos del formulario (nombre, correo, teléfono, curso… y la asesora si la trae).</>,
        <>En Make, lanza un test y vuelve aquí: en <Ruta>Último payload recibido</Ruta> sale lo que ha llegado.</>,
        <>En <Ruta>Mapeo de campos CRM - Make</Ruta>, di qué dato de Make va a cada campo del CRM y pulsa <Ruta>Guardar</Ruta>.</>,
        <>Cambia el modo a <Ruta>Activo</Ruta> y, en Make, activa el escenario.</>,
      ]}
      alGuardar={<>En Pruebas cada envío solo se guarda, para mirarlo; no crea leads. En Activo, cada envío aplica el mapeo y crea un lead en este proyecto. El secret se puede rotar (el icono de las flechas); entonces hay que cambiarlo también en Make.</>}
      comprobar={<>Arriba del detalle se cuentan los recibidos, los leads creados y los errores. Con el conector en Activo, manda un envío de prueba: «leads creados» sube y aparece en el historial de envíos, con enlace al lead. Si sube «errores», mira el mensaje junto al envío.</>}
    />
  );
} 

