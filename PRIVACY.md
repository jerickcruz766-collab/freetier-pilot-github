# Privacidad de FreeTier Pilot

## Extensión de Chrome

FreeTier Pilot procesa en el navegador las instrucciones, las respuestas y los archivos que eliges proporcionar. También maneja las notas del proyecto, las comprobaciones resultantes y el número de envíos que anotas. El borrador permanece en la memoria de la sesión de Chrome, asociado a la ventana mientras está abierta. **Guardar en este navegador** conserva una copia en IndexedDB del perfil hasta que la borras.

La extensión solicita los permisos de almacenamiento y panel lateral. Trabaja sin acceso al historial, a las cookies o al contenido de sitios de terceros. La comprobación estática analiza texto. La simulación reconstruye controles en un entorno aislado y mantiene inerte el contenido importado. La extensión funciona sin enviar información a FreeTier Pilot ni a proveedores de IA. El texto que tú pegas en un chat se rige por las condiciones de ese servicio.

**Borrar proyecto** elimina el borrador activo y la copia guardada del mismo proyecto. Las copias descargadas, el portapapeles y las conversaciones conservan sus propios controles de borrado. Revisa una cápsula antes de descargarla o copiarla.

El **Resumen sin archivos para otro chat** conserva los datos de la tarea que escribiste y los estados de comprobación. El resumen omite los archivos y los detalles observados durante el análisis.

## Paquetes de escritorio

El servidor local recibe el contenido que la aplicación anfitriona le pasa como argumento de una herramienta. Devuelve las instrucciones, comprobaciones o cápsulas solicitadas. Las operaciones del servidor prescinden de red, telemetría y persistencia propia. La aplicación anfitriona decide qué contexto envía al modelo y cómo conserva los resultados en el chat.

Por defecto, la vista previa de una cápsula de escritorio conserva criterios, notas e informe y excluye los archivos guardados, el texto pegado y las instrucciones. Puedes pedir una cápsula completa para continuar la edición y la verificación. Los avisos de credenciales reconocen patrones comunes. Revisa el contenido antes de compartirlo.

[Uso y evidencia de la extensión](docs/18-alpha-chrome.md) · [Uso y evidencia de escritorio](docs/19-desktop-y-openai.md)
