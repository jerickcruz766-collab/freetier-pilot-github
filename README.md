# FreeTier Pilot

![Portada de FreeTier Pilot](docs/assets/pilot-banner.jpg)

FreeTier Pilot ayuda a preparar, comprobar y retomar una primera tarea web con ChatGPT o Claude. El panel de Chrome funciona localmente y puedes practicar con ejemplos sin abrir un chat ni configurar claves.

[Descargas y notas de versión](https://github.com/jerickcruz766-collab/freetier-pilot-github/releases)

## Instala y prueba la alpha

| Dónde | Versión | Qué puedes probar |
| --- | --- | --- |
| Chrome | 0.1.2 | Panel lateral con instrucciones, comprobaciones y cápsulas. [Guía de Chrome](docs/18-alpha-chrome.md) |
| Claude Desktop | 0.2.0-alpha.3 | Paquete MCPB con cuatro herramientas. El paquete pasó las pruebas MCP y la validación de manifiesto. [Instalación](docs/19-desktop-y-openai.md#claude-desktop) |
| OpenAI | 0.2.0-alpha.3 | Plugin local probado en Codex. La prueba en un chat de ChatGPT Desktop sigue pendiente. [Estado de escritorio](docs/19-desktop-y-openai.md#openai) |

Los paquetes se distribuyen como archivos adjuntos en **Releases** cuando se publica una versión. Para la alpha de Chrome:

1. Descomprime `FreeTier-Pilot-0.1.2-chrome.zip`.
2. En Chrome, abre `chrome://extensions`. Activa **Modo de desarrollador** y pulsa **Cargar descomprimida**. Selecciona la carpeta con `manifest.json`.
3. Abre **FreeTier Pilot** desde el menú de extensiones y elige **Practicar**.

Para una tarea propia, elige **Crear**, prepara las instrucciones y pégalas en tu chat. Luego importa la respuesta para comprobarla. Puedes usar una cápsula para retomar la misma tarea en Chrome o en una herramienta de escritorio. [Guía de uso](docs/18-alpha-chrome.md) · [Cambios entre versiones](CHANGELOG.md)

Pilot analiza texto y estructura. La simulación de Chrome comprueba controles reconstruidos y deja pendientes las pruebas que requieren observar el artefacto real. La edición y verificación se mantienen locales. El chat que elijas recibe el texto que tú compartas. [Privacidad](PRIVACY.md)

## Compila y verifica

Para contribuir, usa Node.js 24, npm y, para las pruebas opcionales de interfaz, Python 3.11 o posterior. En Windows, puedes usar `npm.cmd` en los mismos comandos.

```sh
npm ci
npm run check
npm test
npm run package
npm run package:desktop
npm run test:desktop
```

Los paquetes se generan en `.output/releases/` y `.output/desktop/`. Las pruebas de navegador y Codex usan perfiles temporales. [Prueba en Chrome](docs/18-alpha-chrome.md#reproduce-la-verificación) · [Prueba en Codex](docs/19-desktop-y-openai.md#compilación-y-pruebas)

## Código y licencia

- `packages/core` prepara instrucciones, analiza artefactos y comparte el formato de cápsula.
- `apps/extension` contiene el panel de Chrome. `apps/desktop` contiene las herramientas de escritorio.
- `tests` y `scripts` contienen las comprobaciones y el empaquetado.

[Licencia MIT](LICENSE) · [Adaptaciones de ECC](docs/21-adaptaciones-ecc.md) · [Cómo contribuir](CONTRIBUTING.md)
