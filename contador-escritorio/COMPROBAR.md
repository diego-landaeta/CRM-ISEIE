# Comprobar el contador en un Windows y un Linux de verdad (#1329)

Lo que las pruebas automáticas no ven. Se hace una vez en Windows y otra en Linux (mejor en GNOME con Wayland).

**Antes:** un CRM de pruebas con «Control de horas» encendido, una cuenta con permiso para fichar (con datos inventados) y Node 24. En esta carpeta: `npm ci` y `npm start`.

Marca cada punto y, si falla, anota qué se vio y en qué sistema.

## Ventanas y acceso
- [ ] Se abre la ventana. Entrar con una contraseña mala da un mensaje claro; con la buena, entra.
- [ ] La primera vez sale el aviso y no deja iniciar hasta aceptarlo.
- [ ] Se puede elegir tarea, crear una nueva, iniciar y parar.
- [ ] Cerrar la ventana no para el contador; se vuelve a abrir desde el icono.

## Grabando siempre a la vista
- [ ] El icono de la bandeja sale en gris parado y en rojo grabando (en GNOME puede hacer falta la extensión de iconos).
- [ ] El rótulo «Grabando» sale al iniciar, queda por encima de otras ventanas, también con una a pantalla completa, y desaparece al parar.
- [ ] El rótulo no se puede cerrar ni minimizar.
- [ ] La ventana y su título dicen que está grabando.

## Captura
- [ ] En Linux pide permiso para ver la pantalla una sola vez al iniciar; si se niega, no graba y lo dice.
- [ ] En el CRM («Mi tiempo») aparece una captura por minuto, legible y de la pantalla principal (no en negro).
- [ ] Con los ajustes en «borrosas» salen borrosas; en «sin», no sale ninguna.

## Inactividad y suspensión
- [ ] Sin tocar nada 5 minutos se para, avisa y ese rato no cuenta.
- [ ] En Wayland: o se para por inactividad, o sale el aviso de que no se puede medir. Anotar el escritorio.
- [ ] Suspender 5 minutos grabando: al volver está parado y el rato dormido no cuenta.
- [ ] Bloquear la pantalla también lo para.

## Sin red y cierres
- [ ] Sin red 3 minutos grabando: sigue, y «Pendiente de subir» crece.
- [ ] Al volver la red se sube todo, sin horas ni capturas repetidas.
- [ ] Cerrar a la fuerza grabando y volver a abrir: el tramo queda cerrado donde iba.
- [ ] Borrar en el CRM la tarea que se está grabando sin red: al volver la red, las horas entran.

## Salir
- [ ] «Cerrar sesión» deja de grabar y pide el acceso otra vez.
- [ ] «Salir del programa» quita el icono y el rótulo.
