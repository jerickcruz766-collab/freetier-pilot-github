# FreeTier Pilot para Chrome

**0.1.2.** Alpha local del recorrido web. [Instalación y compilación](../README.md#instala-y-prueba-la-alpha)

## Primer recorrido

1. Abre el panel desde el menú de extensiones. Pulsa **Practicar** para revisar una respuesta de ejemplo con tres fallos de formato. Después pulsa **Cargar ejemplo corregido**.
2. Para usar tu chat, vuelve a **Inicio** y elige **Crear**. Confirma el objetivo, pulsa **Preparar instrucciones** y revisa el texto editable. Pulsa **Copiar instrucciones**. Si aparece **Copia manual**, usa el atajo indicado.
3. Pega y envía el texto desde tu chat. Puedes anotar el envío y establecer tu propio límite de turnos en **Restricciones y turnos**.
4. Pega la respuesta y pulsa **Comprobar texto pegado**, o selecciona los archivos correspondientes. Si un criterio falla, abre **Revisar mensaje de reparación**. Copia ese mensaje, envíalo tú y comprueba la nueva respuesta.
5. Para retomar el trabajo, usa **Revisar cápsula**. Elige **Resumen sin archivos para otro chat** para llevar el objetivo y los criterios a otro chat, o **JSON** para reabrir el proyecto con **Continuar**. Revisa el texto antes de compartirlo.

En **Reparar**, escribe el objetivo y el fallo, indica el resultado esperado e importa los archivos originales. El brief incluye el original. La respuesta corregida se importa por separado.

Cuando compruebes otra versión, abre **Cambios desde la revisión anterior** para ver qué se corrigió, qué volvió a fallar y qué conviene volver a comprobar. [Ejemplo de comparación](21-adaptaciones-ecc.md#tarea-de-prueba)

| Entrada | Entregable inicial | Qué se comprueba |
| --- | --- | --- |
| Lista con reglas | Cinco nombres numerados | Cantidad, numeración y longitud |
| Aplicación web | Formulario para añadir una tarea | Campo y lista en HTML. Validez del campo vacío en una representación local |
| Página de marketing | Oferta y enlace al menú | Enlace y destino de la sección del menú |
| Página de comunidad | Próxima actividad y enlace a su sección | Enlace y destino de la sección de actividades |
| Página estática | HTML y archivos asociados | Estructura, encabezado, sintaxis y patrones de recursos reconocidos |

## Cómo leer el informe

- **Cumple** indica que pasó la comprobación indicada. **Por corregir** indica que el informe encontró una diferencia.
- **Estática** analiza texto y estructura. El detector de red busca patrones conocidos. Puede señalar usos locales de una API y omitir URLs construidas dinámicamente.
- **Simulación** comprueba un control o un enlace reconstruido. El HTML de entrada queda inerte en un `template` y el sandbox ejecuta su propio código fijo. La persistencia, el envío de formularios, la lógica original, el diseño y el contenido requieren comprobaciones adicionales.
- **Pendiente · Revisión humana** deja visible el criterio que una persona debe confirmar. El informe identifica cuándo el texto editado todavía no se ha comprobado. Al reabrir un proyecto o una cápsula se recalculan las comprobaciones estáticas y puedes repetir la simulación.

## Formatos y recuperación

- **Lista.** Pega la respuesta o selecciona un archivo TXT.
- **Página web.** Pega un documento HTML o selecciona archivos UTF-8 HTML, CSS y JavaScript. El ZIP admite hasta 20 entradas, 256 KiB por archivo de texto y 1 MiB total. Usa referencias relativas y conserva las carpetas dentro del ZIP. La importación copia el texto a la tarea local.
- **Cápsula.** El archivo JSON incluye instrucciones, notas, artefactos y evidencias. El importador vuelve a calcular los hashes de contenido y valida el esquema. El límite de la cápsula es 5 MiB.
- **Canal de pruebas.** Exporta la cápsula JSON antes de cambiar de instalación. Puedes cargar la versión anterior en un perfil de prueba y reabrir una cápsula de esquema compatible. Esta alpha es la primera versión del esquema.

## Privacidad

El objetivo, las restricciones, el texto que pegas, los archivos, las notas y el registro de envíos se procesan dentro de la extensión. El borrador se guarda en la memoria de la sesión del navegador y se recupera en la misma ventana al reabrir el panel. Cerrar la ventana o reiniciar el navegador elimina el borrador de esa sesión.

**Guardar en este navegador** conserva una copia en IndexedDB del perfil hasta que la borres. **Borrar proyecto** elimina el borrador activo y su copia guardada. Las cápsulas descargadas, el portapapeles y el texto que tú pegues en un chat tienen su propio ciclo de vida. Revisa los archivos y advertencias de posibles credenciales antes de compartirlos.

El paquete usa los permisos `sidePanel` y `storage`. Sus operaciones locales prescinden de telemetría, cuentas, claves de API y permisos sobre sitios. Si quieres informar de un problema durante el piloto, usa casos ficticios y comparte solo la versión, el paso y el mensaje observado.

## Estado de la alpha

| Superficie | Estado | Qué se comprobó |
| --- | --- | --- |
| Chrome for Testing 158.0.8127.88, Windows | Verificada para alpha | Instalación desde ZIP descomprimido en perfil limpio, panel nativo, tres recetas web, comparación de versiones e importación y exportación |
| Portapapeles de Chrome | Verificado | Clipboard API con un clic. Fallo forzado de API, selección del texto y diálogo de copia manual |
| Privacidad y aislamiento | Verificación técnica | 0 solicitudes HTTP/HTTPS del recorrido documentado y 0 errores graves de consola. Los recursos externos de la página de prueba quedaron inertes |
| Accesibilidad de Chrome | Parcial | Teclado y foco en el recorrido inicial, contraste forzado y distribución a 320 y 640 píxeles |
| ChatGPT y Claude web con cuentas reales | Pendiente | El trayecto manual se probó con respuestas de ejemplo |
| Chrome Web Store | Pendiente | La alpha se instala desde carpeta descomprimida |

[Evidencia de la versión](21-adaptaciones-ecc.md#evidencia)

## Reproduce la verificación

Usa Node 24, npm y Python 3.11 o posterior. Ejecuta los comandos de compilación del README. Define `$pilotChrome` y `$pilotDriver` con las rutas a Chrome for Testing y a ChromeDriver de la misma versión. La prueba usa un perfil temporal.

```powershell
python -B -X utf8 tests/extension_smoke.py --chrome $pilotChrome $pilotDriver
```

Para probar los bytes del ZIP, descomprímelo en una carpeta independiente y añade `--build` con la ruta a esa carpeta. [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/)
