# Guía de interfaz y verificación

La marca de referencia es el logotipo que ya incluye el repositorio. La ilustración del valle y el transporte por cable sitúa el acceso en Medellín sin mostrar personas. La paleta es una propuesta para el producto, sin carácter de manual oficial.

## Decisiones y componentes

- **Identidad.** El azul de acción `#245AD2` distingue la operación principal. Amarillo `#F7CA49` y rojo `#DD3949` aparecen como acentos. Para éxito, advertencia y error usa los tokens `--status-*`, con texto e icono. En claro, las superficies blancas descansan sobre `#F4F6FA`. En oscuro, las superficies `#142136` se distinguen del fondo `#0B1423`.
- **Escala.** Plus Jakarta Sans variable, ya disponible en el proyecto, usa el subconjunto latino local. Etiquetas de 13 px, contenido de 14 a 16 px, títulos de 26 px y cifras tabulares. El espaciado parte de 4 px. Los controles usan radio de 8 px y los paneles de 14 px. El archivo [tokens.css](../src/styles/tokens.css) reúne escalas, colores, capas, sombras, alturas y transiciones.
- **Apariencia.** [appearance.js](../public/appearance.js) se ejecuta antes de los estilos. Los selectores `[data-appearance]` del acceso y de la cuenta comparten `crm.apariencia` con valores `auto`, `light` y `dark`. Se observa la preferencia del dispositivo. Si se bloquea el almacenamiento se conserva la selección durante la visita. Los gráficos escuchan `crm:theme` y usan `--plot*`.
- **Navegación.** [shell.css](../src/styles/shell.css) define acceso, menú y cabecera. La barra se contrae en escritorio y muestra el rótulo al enfocar cada icono. Por debajo de 64 rem se abre sobre el contenido. Los puntos de corte principales son 40, 48, 64 y 80 rem. [workspace.css](../src/styles/workspace.css) adapta indicadores, informes, listados, diálogos y guía.
- **Controles.** Reutiliza `.btn` con `.btn-primary` o `.btn-secondary`, `.ui-icon-btn` con nombre accesible, `.ui-input`, `.ui-select`, `.ui-textarea`, controles nativos de opción y `input[type=checkbox][role=switch]`. Agrupa campos con sus etiquetas, explica los obligatorios y conserva los valores si falla el guardado. Usa `aria-busy` durante las escrituras.
- **Datos.** Emplea `.ui-card` para agrupar información relacionada y `.ui-badge` para estados. En móvil, `.responsive-ledger` y `rotularFila` presentan la misma fila con rótulos en donantes y aportes. En tablas más anchas habilita desplazamiento local con nombre y foco. Usa [paginación](../src/utils/paginacion.js), [filtros](../src/utils/filtros.js) y los formateadores de moneda y fecha existentes. El contacto se revela a petición.
- **Respuesta.** En [componentes](../src/components/) están los estados de carga, vacíos, avisos, errores y confirmaciones. Los diálogos y la ficha lateral deben tener nombre, foco inicial, cierre predecible y retorno de foco. El resumen de importación de donantes usa un diálogo nativo. La referencia de lote y las decisiones de conciliación de aportes permanecen en el flujo de donaciones.

### Para añadir una vista

1. Conserva la comprobación de permisos en navegación y en cada operación. Usa HTML semántico y clases como `bg-surface text-ink border-line`. Inserta datos con `textContent` o el escape existente. Nunca incluyas información personal en etiquetas flotantes.
2. Reutiliza los iconos locales de [Font Awesome Free 6.4.0](../src/styles/icons/LICENSE.txt). Para ampliar el subconjunto, añade el mapeo a `icons.css` y regenera el WOFF2 desde la misma versión con `pyftsubset`, conservando los caracteres existentes, los nombres y la licencia. No se necesita un CDN ni se agregaron paquetes npm.
3. Incluye los estados de carga, error y ausencia de resultados. Prueba filtros y teclado, actualiza los destinos por rol en [tutorialCatalog.js](../src/modules/tutorial/tutorialCatalog.js) y amplía [las pruebas de navegador](../tests/browser/crm.py).

## Ampliación de registro y aportes

El panel de nuevos donantes usa botones para abrir los listados, transfiere el foco al encabezado y muestra los cambios en regiones de estado. La evolución mensual presenta valores textuales junto al gráfico. El historial conserva la ficha lateral y abre su tabla mediante un selector de vista. El asistente usa un diálogo nativo con títulos de paso, vista previa y confirmación. Los controles de exportación usan campos etiquetados y selección por teclado.

| Evidencia en Chromium | Recorrido |
| --- | --- |
| [Nuevos donantes](interfaz/ampliacion-registros.webp) | Indicadores, período, gráfica y listado filtrado. |
| [Historial móvil en tema oscuro](interfaz/ampliacion-historial-movil.webp) | Vista detallada, filtros y desplazamiento local. |
| [Vista previa de importación](interfaz/ampliacion-importacion.webp) | Cambios propuestos antes de confirmar. |
| [Configuración de informes](interfaz/ampliacion-exportacion.webp) | Alcance, formato, agrupación y selección de columnas. |

Para repetir las capturas, ejecuta `CRM_EVIDENCIA=docs/interfaz python3 tests/browser/crm.py` con Chromium, Playwright, Pillow y la compilación en modo ficticio servida en `127.0.0.1:4173`. Usa el mismo servidor descrito en [reproducción local](#reproducción-local).

## Verificación

Se usó Chromium 156 en Linux, con datos ficticios del modo local. La comparación parte de `cdcea99`, que incluye el PR #8.

| Área y referencia WCAG 2.2 | Evidencia | Pendiente |
| --- | --- | --- |
| Texto y contraste, 1.4.3 y 1.4.11 | Texto principal sobre superficie 14,96∶1 en claro y 14,77∶1 en oscuro. Texto secundario atenuado 6,02∶1 y 8,81∶1. Borde fuerte 3,20∶1 y 4,82∶1. | Revisar colores forzados del sistema. |
| Reflujo y tamaño, 1.4.10 y 2.5.8 | 16 vistas o estados en ambos temas a 360, 390, 768, 1024, 1366 y 1920 px. Se comprobó también el ancho global de los nueve módulos a 320 px. Sin desbordamiento global detectado. Controles táctiles principales de 44 px. | Dispositivos físicos y zoom al 400 %. |
| Teclado y foco, 2.1.1, 2.4.3, 2.4.7 y 2.4.11 | Tab, Mayús+Tab, Escape, retorno de foco, menú contraído, pausa y reanudación. Revisión visual y recorrido por flechas a 360 y 1366 px con administrador (39 pasos), operador (34) y lector (25). | Teclado físico y lectores de pantalla. |
| Nombres, mensajes y errores, 3.3.1, 4.1.2 y 4.1.3 | axe-core 4.10.3 sin infracciones detectadas en la muestra tras correcciones. Acceso, 16 vistas y 6 estados adicionales a 360 y 1366 px en ambos temas. También se revisaron el menú, la cuenta y un archivo de donantes con filas válidas e inválidas a 360 × 640 px. Se probó el error de carga de Chart.js. | Verificar anuncios con NVDA y VoiceOver. |

La revisión combinó capturas, inspección de foco y teclado automatizado. Se usaron las etiquetas A y AA de axe hasta WCAG 2.2. Las comprobaciones automáticas no cubren todos los criterios. Quedan por validar las tareas con personal administrativo, otros navegadores y el rol técnico en un entorno autorizado. Esta evidencia no certifica conformidad con WCAG ni con las normas ISO.

### Reproducción local

En una copia limpia, sin variables de servicios externos, ejecuta `npm ci`, `npm run lint`, `npm test` y `npm run build`. Pasaron 45 pruebas Vitest y 123 de Node, frente a 45 y 121 en la base. También pasaron las dos pruebas HTTP simuladas de `python scripts/test_validate_managed_staging.py`. La integración aislada requiere Docker y Deno 2.5.6. Deno no estaba instalado en el entorno de desarrollo. En [GitHub Actions](https://github.com/KevDa06/FundacionCRM/actions/runs/48932952982) pasaron las 43 pruebas de integración y las verificaciones de la función Edge. El total de las tres suites pasó de 209 a 211.

Para la interfaz se necesita Python con Playwright y Chromium en `/usr/bin/chromium`. Sirve la compilación de prueba solo en el equipo local. Nunca publiques esa carpeta.

```sh
VITE_ENABLE_MOCK=true npm run build -- --outDir ../crm-prueba-local
python -m http.server 4173 --bind 127.0.0.1 --directory ../crm-prueba-local
# En otra terminal, desde el repositorio
python tests/browser/crm.py
```

La prueba bloquea solicitudes externas y cubre apariencia, errores y carga, navegación, filtros, alta y edición, registro de aporte, gestión de recordatorio, importaciones CSV, descargas XLSX y visibilidad de administrador, operador y lector. El barrido de axe y las capturas se realizaron por separado.

### Tamaño y carga

| Medición | Base | Rediseño |
| --- | ---: | ---: |
| Archivos de producción | 2 285 639 B | 2 199 201 B |
| HTML gzip | 25,49 kB | 25,28 kB |
| CSS gzip | 19,70 kB | 19,90 kB |
| JavaScript principal gzip | 173,87 kB | 175,72 kB |
| Inicio de tema gzip | — | 0,62 kB |
| Primera pintura con contenido, mediana | 184 ms | 136 ms |

Vite 7.3.8, Node 22.24.0, sin credenciales. El tamaño local baja 3,8 % e incluye ahora los iconos que antes se servían por CDN. Chart.js y XLSX mantienen la carga diferida. Persiste el aviso de Vite por el paquete principal superior a 500 kB. La pintura del acceso se midió con siete cargas alternadas por versión tras calentamiento, en modo de prueba, con recursos locales y sin limitar la red. Es una observación de laboratorio sujeta a variación.

## Referencias y límites

Se revisaron el logotipo, el lema, los módulos y las pruebas del repositorio. El contexto de la Fundación procede del encargo. La red bloqueó la consulta de [Cenfol](https://cenfol.org/es-tiempo-de-paz/), [Instagram](https://www.instagram.com/fundacion_tiempo_de_paz/) y [Konecta](https://www.konectafoundation.org/news/protecting-childhood-in-colombia-our-collaboration-with-fundacion-tiempo-de-paz/). Las referencias de Linear, Attio, Stripe y HubSpot orientaron la agrupación de tareas, las fichas y la jerarquía de indicadores a partir de patrones conocidos. No fue posible contrastarlas en línea ni abrir la [norma WCAG](https://www.w3.org/TR/WCAG22/). ISO 9241-210, 9241-110, 25010 y las heurísticas de Nielsen sirvieron de orientación para consistencia, prevención y recuperación de errores.

## Comparación visual

| Antes | Después |
| --- | --- |
| ![Acceso anterior](interfaz/antes-login.webp) | ![Acceso institucional](interfaz/ahora-login.webp) |
| ![Indicadores anteriores](interfaz/antes-dashboard.webp) | ![Indicadores con leyenda y cifras accesibles](interfaz/ahora-dashboard.webp) |
| ![Directorio anterior a 390 px](interfaz/antes-mobile.webp) | ![Directorio oscuro a 390 px](interfaz/ahora-dark.webp) |

![Tablero oscuro en escritorio](interfaz/dark-1366-dashboard.webp)
