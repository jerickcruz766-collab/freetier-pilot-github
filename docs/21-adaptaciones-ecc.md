# Adaptaciones de ECC en FreeTier Pilot

**2 de diciembre de 2026.** Chrome **0.1.2** y escritorio **0.2.0-alpha.3**. Los tres paquetes incluyen la licencia MIT de ECC y la referencia a las habilidades de Affaan Mustafa que inspiraron cada adaptación. [Licencia y procedencia](../licenses/ecc/ADAPTATIONS.md)

| Adaptación | Cómo usarla |
| --- | --- |
| Definir qué comprobar | Empieza con aplicación web, marketing o comunidad. El brief sugiere qué hacer en la página para comprobar el criterio de la receta. Si escribes tu propio criterio, Pilot lo conserva. |
| Volver a comprobar después de reparar | En Chrome, importa una versión y después la siguiente. Abre **Cambios desde la revisión anterior**. Cada importación vuelve a aplicar los mismos criterios. En escritorio, puedes aportar ambos textos a **Comprobar una respuesta** mediante `files` y `previous_files`. |
| Continuar en otro chat | En Chrome, abre **Revisar cápsula** y elige **Resumen sin archivos para otro chat**. En escritorio, el Markdown predeterminado de **Preparar una cápsula de continuación** es compacto. Conserva el objetivo, las notas, los criterios y sus estados y el próximo paso. |

La comparación detecta qué se corrigió y qué volvió a fallar. Si un control ya no aplica a la segunda versión, queda pendiente de repetirse. El siguiente paso prioriza las regresiones detectadas. En Chrome, cada importación se compara con la anterior durante el recorrido activo. Al reabrir el proyecto, la comparación usa los originales que se hayan conservado. Para reimportar y recalcular las comprobaciones, usa una cápsula JSON con los archivos elegidos.

## Tarea de prueba

1. Prepara una página de marketing para una panadería con un enlace a su menú. El criterio humano es que se entienda la oferta y que el enlace lleve al menú.
2. En la primera versión, conserva el título y cambia el destino del enlace a `#otro`. Incluye un script sintácticamente válido.
3. En la segunda, corrige el enlace a `#menu`, cambia el encabezado principal por un párrafo y retira el script. Pilot detecta el enlace corregido, el encabezado que dejó de cumplir y el control de JavaScript pendiente de repetir.
4. Exporta el resumen. Debería proponer recuperar el encabezado y mantener pendiente la prueba humana.

## Evidencia

- **Núcleo.** TypeScript y 13 pruebas unitarias aprobadas.
- **Chrome.** Recorrido automatizado desde el ZIP descomprimido en Chrome for Testing 158.0.8127.88. Probó el panel nativo, las tres recetas, una regresión después de reparar, la reapertura de una cápsula y la exportación del resumen. Registró cero solicitudes HTTP/HTTPS y cero errores graves. Se comprobó la API del portapapeles en este perfil y el recorrido incluye copia manual.
- **OpenAI.** Codex instaló el ZIP en un perfil temporal y llamó a las cuatro herramientas por MCP. El flujo corrigió el enlace de marketing, preparó el resumen y recuperó una cápsula con cuatro comprobaciones estáticas aprobadas y una revisión humana pendiente.
- **Escritorio.** 17 pruebas de los paquetes OpenAI y Claude, incluidas las de comparación y continuidad. La CLI oficial de MCP Bundle validó el manifiesto de Claude.
- **Continuidad entre Chrome y escritorio.** Una tarea de marketing se exportó de Chrome, se reparó con el servidor MCP de escritorio y se reimportó en Chrome. Conservó el identificador y el criterio, con cuatro comprobaciones estáticas aprobadas y una revisión humana pendiente.
- **Distribución.** Se reprodujeron los SHA-256 de los tres paquetes al compilar de nuevo. Los hashes de las alphas anteriores coinciden con sus archivos por versión.

Quedan pendientes los recorridos con un modelo en conversaciones de ChatGPT y Claude Desktop para esta versión. La comparación de ahorro de tiempo y turnos requiere las sesiones del piloto.
