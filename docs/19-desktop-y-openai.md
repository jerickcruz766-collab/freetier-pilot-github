# FreeTier Pilot para escritorio

**0.2.0-alpha.3.** El ZIP de OpenAI y el MCP Bundle de Claude ejecutan el mismo servidor local. El nuevo paquete se probó en Codex y por MCP. La instalación real de Claude Free descrita más abajo corresponde a **0.2.0-alpha.1**. [Adaptaciones de ECC y evidencia actual](21-adaptaciones-ecc.md)

## Qué incluye

| Herramienta | Resultado |
| --- | --- |
| Preparar instrucciones | Brief editable y su SHA-256. Para reparar, acepta el fallo, el criterio y el original |
| Comprobar una respuesta | Evidencia estática de los archivos recibidos, reparación del fallo elegido y comparación con los archivos anteriores cuando se proporcionan |
| Preparar una cápsula de continuación | JSON compatible con el esquema 1 de Chrome y resumen Markdown para otro chat. Puede actualizar una cápsula conservando su tarea. Los archivos y el texto se incluyen cuando se solicitan |
| Revisar una cápsula existente | Verifica esquema y hashes y recalcula el informe con los archivos incluidos |

Las herramientas trabajan con el texto que recibe el servidor. El servidor funciona por stdio, rechaza patrones conocidos de credenciales y prescinde de historial, cuentas propias, red y ejecución de artefactos. La persona decide qué comparte con el chat anfitrión. Los resultados de interacción, diseño y persistencia siguen como revisión manual en escritorio. El estado se transporta mediante la cápsula.

## OpenAI

El paquete portable incluye el manifiesto, la guía conversacional y el servidor con sus dependencias. `plugin.json` y `mcp.json` pasan los esquemas Agent Plugins 1.0.0. Se probó en **Codex 0.167.0 para Windows** con un perfil temporal. Codex instaló el ZIP desde un marketplace local, encontró las cuatro herramientas y ejecutó un caso de marketing. El informe detectó el enlace incorrecto, propuso la reparación y recuperó la versión corregida desde una cápsula con cuatro comprobaciones estáticas aprobadas y una humana pendiente. La prueba llamó a las herramientas directamente en Codex app-server y no pidió inferencia a un modelo.

### ChatGPT Desktop

La instalación en el chat de ChatGPT Desktop sigue pendiente. OpenAI exige que la organización esté autorizada para presentar un plugin de MCP local. El paquete usa el formato portable y la ruta ${PLUGIN_ROOT}. Para revisión pública faltan autorización, identidad editorial, materiales de ficha y pruebas dentro de ChatGPT Desktop. [Paquetes portables](https://developers.openai.com/plugins/build/plugins) · [Envío de plugins de escritorio](https://developers.openai.com/plugins/deploy/desktop-only)

## Claude Desktop

El archivo **FreeTier-Pilot-0.2.0-alpha.1-claude-desktop.mcpb** se validó con la CLI oficial de MCP Bundle. En la prueba de instalación, **Claude Desktop 5.11492.5 en Windows con plan Free** mostró el servidor **En ejecución** y ofreció FreeTier Pilot en el menú de plugins de un chat nuevo.

El manifiesto y el binario instalados coinciden byte por byte con el paquete. En un subproceso MCP iniciado desde la copia instalada descubrimos las cuatro herramientas y reabrimos una cápsula de marketing. El resultado fue **4 comprobaciones aprobadas, 0 por corregir y 1 revisión humana pendiente**. Queda por comprobar la invocación de las herramientas por el modelo en una conversación real de Claude.

En Claude Desktop, abre **Configuración → Aplicación de escritorio → Extensiones → Gestionar**. En los ajustes avanzados, usa **Instalar extensión** y selecciona el archivo MCPB. [Guía oficial de Claude Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

## Compilación y pruebas

Ejecuta estos comandos en la raíz de FreeTier Pilot.

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd test
npm.cmd run package:desktop
npm.cmd run test:desktop
python -B -X utf8 tests/codex-desktop-smoke.py
```

El último comando usa Codex local y crea su propio perfil temporal. Los paquetes, el inventario CycloneDX y `SHA256SUMS.txt` quedan en `.output/desktop/`. La comprobación automatizada cubre preparación, reparación, aislamiento de los artefactos, continuidad, hashes, rutas inválidas, tamaños y patrones de credenciales. Cada paquete incluye avisos y licencias de las dependencias integradas.
