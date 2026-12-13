# Calidad, seguridad y riesgos de FundaciónCRM

Revisión del 12 de diciembre de 2026 UTC, desde `458c91d` (PR #9). **Antes de tratar datos reales** siguen abiertos la paridad administrada, la recuperación operativa y la decisión jurídica sobre menores. La ejecución local permite revisar el cambio de código. No acredita preparación para producción.


## Evidencia de la ampliación funcional

| Control | Evidencia local |
| --- | --- |
| Registros, períodos y monedas | Vitest y PostgreSQL cubren el cambio de año en Bogotá, el mes anterior, la base cero, los donantes sin aportes, el primer aporte y montos en monedas distintas. |
| Permisos e integridad | El entorno desechable comprobó RLS, revocación de sesión entre páginas, escritura contra la versión de la vista previa, conciliación de aportes y auditoría de exportaciones. Aplicó las once migraciones y completó la restauración local. |
| Archivos | Pruebas de ida y vuelta con plantilla XLSX, encabezados CSV, ceros iniciales, fechas formateadas, listas de validación, rechazo de hojas con fórmulas y exportación de celdas como texto seguro. |
| Interfaz | Recorrido en Chromium con datos ficticios, foco de teclado, tamaños adaptables, temas y capturas de las cuatro funciones. [Guía y capturas](interfaz.md#ampliación-de-registro-y-aportes). |
| Seguridad de dependencias | Auditoría npm sin avisos en el ensayo local. Escaneo de firmas en el árbol versionado. Lint y comprobación de tipos de la función Edge existente. |

### Regresión de exportaciones del PR #12

La suite de informes siembra 1053 donantes homónimos y verifica el orden, los conteos y los importes por moneda contra una consulta independiente. Recorre los informes de resumen, seguimiento, padrinos y actividad con páginas de 137, 257, 499 y 500 filas. Al pedir 700 filas, la versión inicial detenía la exportación tras recibir el máximo de 500 devuelto por el servidor. La prueba exige ahora recuperar las 1053.

El caso de exportación filtrada genera un CSV con 1010 filas únicas y comprueba que el documento usado para la búsqueda queda fuera de la proyección. También se prueban selección en lotes de hasta 200 identificadores, agrupación de importes fraccionarios, permisos y revocación entre páginas. [Pruebas de integración](../tests/integration/informes.test.js).

### Medición con datos sintéticos

Medición puntual con Node 22, sin red ni Supabase. La importación incluye lectura, mapeo y validación de aportes. La exportación mide la generación del archivo en memoria. En el navegador se ejecutan la lectura y generación en un trabajador. Los tiempos dependen del equipo, del formato y del número de columnas.

| Filas | Importar CSV | Importar XLSX | Exportar CSV | Exportar XLSX |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 38 ms | 30 ms | 2 ms | 26 ms |
| 500 | 64 ms | 89 ms | — | — |
| 1 000 | 65 ms | 131 ms | 2 ms | 52 ms |
| 10 000 | — | — | 47 ms | 284 ms |

La integración local usó PostgreSQL 17.12, GoTrue, PostgREST y dos réplicas de Edge Runtime a partir de la imagen fijada, compactada para el almacenamiento VFS. La base administrada y la revisión manual con tecnologías de asistencia siguen pendientes de aceptación. [Límites de la ampliación](ampliacion-funcional.md#límites-conocidos).


## Cómo leer la matriz

Cada fila evalúa la práctica indicada. **I** implementado con evidencia, **P** parcial, **N** no implementado, **NA** no aplicable por el motivo dado, **E** pendiente de validación externa, **D** depende de una decisión institucional y **NE** no evaluable por falta de acceso al texto. Aplicación directa salvo indicación de alcance parcial, organizativo o NA. **P0** bloquea el uso real, **P1** requiere atención antes de publicar el cambio afectado, **P2** se revisa en mantenimiento y **P3** es una mejora de bajo impacto. Los responsables son funciones propuestas, sin designaciones personales.

Las fichas oficiales enlazadas confirman las ediciones publicadas y su alcance. La **conformidad normativa ISO es NE** en todas las filas, sin acceso al articulado íntegro. Los controles de gestión se refieren a la organización. Los modelos, guías y prácticas de ingeniería orientan decisiones locales. Las referencias ASVS son verificaciones voluntarias de una muestra con nivel 2 como objetivo. WCAG aporta criterios técnicos. La legislación requiere análisis jurídico independiente. No se asigna una puntuación de cumplimiento.

### Defectos y carencias comprobados en la base

| ID y prioridad original | Evidencia inicial | Corrección y verificación |
|---|---|---|
| F1 · P1 | Dos marcadores sintéticos, clave privilegiada y variable ajena, quedaron en el JS pese al rechazo en tiempo de ejecución | `56b8b79` filtra variables, detiene Vite y elimina permisos de cdnjs. [Pruebas de configuración](../tests/unit/configuracionPublica.test.js) y compilaciones con marcadores. No se observó una filtración real |
| F2 · P1 | El bloqueo esperaba a Auth, quedaban datos en diálogos y respuestas tardías podían repoblar listas | `b8998f7` bloquea antes de esperar, limpia y descarta consultas. [Red demorada y cambio de sesión](../tests/vitest/hardeningRegresiones.test.js) y [reingreso con otro rol](../tests/browser/crm.py) |
| F3 · P1 | 31 entradas npm carecían de URL y hash. CI usaba referencias móviles y admitía menos casos de integridad que los existentes | `89b831a`, `0b94db8` y `897ceef`. Cotejo de SHA-512 de los tarballs con el registro, instalación limpia y [CI](../.github/workflows/ci.yml) |
| F4 · P1 | Altas y restablecimientos aceptaban seis caracteres y las RPC no acotaban los bytes de bcrypt | `0b94db8` aplica 8 caracteres y máximo 72 bytes UTF-8 en cliente, Edge y [SQL](../supabase/migrations/20261213_credenciales_administradas.sql). Pruebas de frontera sin alterar contraseñas existentes |
| F5 · P2 | El nombre accesible del botón de avisos excluía el contador | `5ed3c71` conserva el diseño e incluye el número. Chromium comprueba el nombre y el contraste |

### Calidad, arquitectura, interacción y operación

| Referencia y práctica | Estado y evidencia | Riesgo o límite | Acción, responsable y verificación |
|---|---|---|---|
| [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) y [25023:2016](https://www.iso.org/standard/35747.html) · fiabilidad, mantenibilidad y medición | P · regresión, ciclos ESM y tamaños abajo | P2 · analítica carga todos los lotes. Tamaño no mide latencia | Desarrollo mide memoria y tiempo con volúmenes sintéticos crecientes antes de cambiar paginación |
| [ISO/IEC/IEEE 12207:2026](https://www.iso.org/standard/90219.html) y [15289:2019](https://www.iso.org/standard/74909.html) · cambio y entrega | P · [contribución](../CONTRIBUTING.md), PR y [operación](entrega-v1.md) | P2 · sin aceptación institucional acreditada | Mantenimiento vincula versión, SHA, pruebas y acta en cada entrega |
| [ISO/IEC/IEEE 29119-2:2021](https://www.iso.org/standard/79428.html) · procesos de prueba | I · muestra por riesgo F1–F5 y T1–T6, comandos y resultados | P2 · sin cobertura exhaustiva ni aplicación de toda la serie | Calidad reproduce las suites y documenta omisiones y fallos por cambio |
| [ISO/IEC/IEEE 42010:2022](https://www.iso.org/standard/74393.html) · contexto y límites | I · [componentes y datos](entrega-v1.md), [flujos T1–T6](bloque-b.md) | P2 · topología administrada sin observar | Arquitectura coteja servicios, contratos y permisos al cambiar una integración |
| [ISO 9241-210:2019](https://www.iso.org/standard/77520.html) y [9241-110:2020](https://www.iso.org/standard/75258.html) · tareas y recuperación de errores | P · [interfaz](interfaz.md), validación, tutorial y reintentos | P2 · falta comprobar utilidad real | Fundación y diseño observan a usuarios crear, corregir e importar registros sintéticos |
| [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) · 1.4.3, 1.4.10, 2.4.3, 3.3.1, 4.1.2 | P · F5 y recorrido de teclado, errores y reflujo | P1 · axe no determina conformidad | Calidad repite con zoom 400 %, teclado físico, NVDA y VoiceOver. Confirmar orden y anuncios |
| [ISO 22301:2019](https://www.iso.org/standard/75106.html) · continuidad institucional | E · T6, ensayo SQL aislado | P0-02 · pérdida de datos o servicio sin recuperación demostrada | Operación restaura en destino independiente según [plan](entrega-v1.md). Fundación aprueba objetivos de pérdida y tiempo y compara resultados |
| [ISO/IEC 20000-1:2018](https://www.iso.org/standard/70636.html) · gestión del servicio | D · [rutina de mantenimiento](entrega-v1.md) | P1 · sin niveles de servicio, alertas ni guardias comprobadas | Fundación asigna canal, disponibilidad y escalamiento. Operación prueba una alerta y registra respuesta |

### Seguridad, proveedores y privacidad

[ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) y su [catálogo de verificaciones](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/docs_en/OWASP_Application_Security_Verification_Standard_5.0.0_en.csv) son la base técnica. Los identificadores delimitan la muestra, sin declarar cada requisito satisfecho. Los escenarios T remiten al [modelo de amenazas](bloque-b.md).

| Referencia y control | Estado y evidencia | Riesgo o límite | Acción, responsable y verificación |
|---|---|---|---|
| [ISO/IEC 27001:2022](https://www.iso.org/standard/82875.html), [27002:2022](https://www.iso.org/standard/75652.html), [27005:2022](https://www.iso.org/standard/80585.html) · gestión, controles y riesgo | P · T1–T6, matriz y [respuesta](../SECURITY.md) | P1 · sin sistema de gestión auditado | Fundación asigna responsables, revisa accesos y acepta o trata cada riesgo con evidencia |
| [ISO/IEC 27017:2026](https://www.iso.org/standard/27017) · responsabilidad compartida | E · T3–T4, [procedimiento de staging](validacion-staging-pr5.md) | P0-01 · diferencias de roles, Auth, permisos y gateway | Operación ejecuta con autorización las nueve migraciones en destino vacío, contrasta RLS y Edge por separado y verifica cabeceras y origen real |
| [ISO/IEC 27018:2025](https://www.iso.org/standard/27018) · nube como encargada | E · inventario de proveedores en T1–T6 | P1 · aplicación indirecta. Sin evidencia contractual | Fundación solicita a cada proveedor ubicaciones, subencargados, incidentes, devolución y borrado. Contrastar contratos y configuración |
| [ISO/IEC 27701:2025](https://www.iso.org/standard/85819.html) y privacidad desde el diseño · finalidades y minimización | D · [inventario](bloque-b.md) y [borradores](privacidad-borradores.md) | P0 · falta probar legitimidad y representación para menores | Fundación y asesoría validan cada finalidad, campos, roles y evidencia previa. Revisar un expediente ficticio de extremo a extremo |
| ASVS V6.2.1, V6.2.6–8, V7.3.1, V7.4.1 y V14.3.1/3 · autenticación y salida | P · F2, F4, [carreras](../tests/vitest/authRaceConditions.test.js), [administración](../tests/integration/administracion.test.js) | P1 · sesión persistida por el SDK. Inactividad local de 15 minutos no impone expiración absoluta | Operación verifica política efectiva de Auth, MFA disponible, límites de intentos, renovación y cierre en dos dispositivos |
| ASVS V8.2.2 y V8.3.1 · mínimo privilegio, IDOR/BOLA | I local · [RLS](../tests/integration/rls.test.js), [catálogo](../tests/integration/local/catalog.sql) y jerarquía entre cuentas sintéticas | P1 · acceso amplio de lectura por rol, sin segmentación por caso | Fundación ratifica necesidad de lectura y exportación. Desarrollo repite denegaciones por rol, objeto, sesión y RPC |
| ASVS V1.2.4, V2.2.2 y V2.3.3 · consultas e integridad | P · parámetros RPC, restricciones y [concurrencia y conciliación](../tests/integration/integridad.test.js) | P1 · no hay transacción única entre Auth y PostgreSQL | Desarrollo verifica reintentos, versiones y compensación. Operación comprueba cuentas parciales antes de reintentar |
| ASVS V3.4.1–6 y V3.5 · navegador | P · [CSP](../vercel.json), [escape](../tests/unit/security.test.js) y pruebas CORS de Edge | P1 · estilos inline y conexión a subdominios Supabase. CSRF por cookie de sesión NA en estas rutas con token explícito | Operación contrasta orígenes, HSTS y CSP efectivos. Reabrir CSRF si se añaden cookies de autenticación |
| ASVS V5.2.1/3 y V16.5.1 · archivos y errores | I en muestra · [ZIP](../tests/unit/limitesExcel.test.js), [Excel y errores](../tests/unit/proteccionDatos.test.js) | P1 · archivos no confiables, exportaciones fuera del control de RLS | Desarrollo repite límites y reapertura. Fundación verifica destinatario, canal y custodia antes de exportar |
| ASVS V13.3.2 · secretos | P · T1, F1 y F3 | P1 · firmas acotadas sobre árbol de texto. Sin historial, binarios ni bóveda | Propietario revisa permisos de secretos y alertas, rota exposiciones y verifica que el cliente solo recibe configuración pública |
| Ley 1581 y Decreto 1074 · derechos, conservación y transferencias | D · [procedimiento y fuentes](privacidad-borradores.md) | P1 · copias, auditorías y transmisiones pueden sobrevivir a una baja | Fundación valida canal, plazos legales, tabla de retención y flujos por país. Ensayar rectificación y supresión incluyendo terceros |
| Evidencia de autorización dentro del CRM | N · esquema de nueve migraciones sin registro específico | P0 si falta también soporte institucional válido. No se presume que deba residir en el CRM | Fundación demuestra un registro restringido enlazable. No crear campos personales por defecto |

Las fichas de 27001, 22301 y 20000-1 incluyen la enmienda 1 de 2024. Los proyectos de revisión no sustituyen ediciones publicadas. Para Colombia se consultaron la [Ley 1581 de 2012](https://normograma.mintic.gov.co/mintic/compilacion/docs/ley_1581_2012.htm), en especial arts. 4, 7–10, 12, 14–15, 17–18 y 26, el [Decreto 1074 de 2015](https://normograma.mintic.gov.co/mintic/compilacion/docs/decreto_1074_2015.htm), capítulo 25, y la [sentencia C-748/11](https://www.corteconstitucional.gov.co/relatoria/2011/c-748-11.htm). La protección reforzada de menores exige evaluar procedencia e interés superior en cada caso, derechos prevalentes, representación y participación según madurez. Una firma aislada no resuelve esa evaluación. Distinguir transferencia a otro responsable de transmisión a un encargado por cuenta de la fundación. Revisar excepciones, garantías, contratos y deberes de reporte con asesoría colombiana.

### Marcos complementarios y repositorio

| Referencia y alcance | Estado y evidencia | Riesgo o límite | Acción, responsable y verificación |
|---|---|---|---|
| [OWASP Top 10:2025](https://owasp.org/Top10/2025/), [SAMM 2.0](https://owaspsamm.org/model/) y [Cheat Sheets de sesión](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · defensa en profundidad | P · F1–F4 y T1–T6 | P2 · selección por riesgo, sin calificación de madurez | Desarrollo revisa amenazas y añade casos negativos tras incidentes |
| [NIST SSDF 1.1](https://doi.org/10.6028/NIST.SP.800-218), [CIS Controls 8.1](https://www.cisecurity.org/controls/v8-1) y DevSecOps | P · [verificador](../scripts/check-repository.js), auditoría npm, pruebas sin producción, SBOM | P1 · no cubre inventario institucional, historial ni todos los avisos de terceros | Mantenimiento revisa alertas y compara inventario con versiones desplegadas |
| [OpenSSF Scorecard](https://scorecard.dev/) y [SLSA 1.2](https://slsa.dev/spec/) · procedencia | P · permisos de lectura, SHA completos, checksums e inventario de main | P2 · sin atestación firmada, ejecución de Scorecard ni nivel SLSA | Propietario revisa controles de rama y coteja hashes del build autorizado. Evitar integración adicional sin necesidad demostrada |
| [Twelve-Factor](https://12factor.net/) y configuración segura por defecto | I en configuración · Vite, entorno separado y arranque cerrado sin credenciales | P1 · el modo de prueba sigue disponible expresamente. Gestión de procesos de servidor NA para la SPA estática | Operación verifica URL, clave pública y mock desactivado en la entrega |
| SOLID, Clean Code, DRY, KISS, YAGNI y separación de responsabilidades · criterios internos sin edición normativa | P · validación compartida, servicios separados y cero ciclos detectados por el analizador local | P2 · módulos de importación extensos, validación repetida en límites de confianza | Desarrollo extrae lógica al modificarla si hay repetición demostrada. Preservar validación independiente de servidor y pruebas de borde |
| SemVer 2.0.0, Conventional Commits 1.0.0 y Keep a Changelog 1.1.0 | P · [fuentes y política](../CONTRIBUTING.md), plantillas de PR y defecto | P3 · publicación y versión sin aprobar | Mantenimiento vincula cambios, incompatibilidades, revisión y reversión en las notas de cada versión |

**Configuraciones externas del propietario.** GitHub indica visibilidad pública. Proteger `main` contra borrado y force push, requerir PR, revisión independiente y checks `build`, `edge-check` e `integration-rls` después de confirmar sus nombres. Invalidar aprobaciones tras cambios sensibles. Restringir Actions y el entorno `staging` a los orígenes revisados, limitar secretos al paso necesario y confirmar que PR o previews no reciben datos reales. Probar el bloqueo con un PR de control. Mantener la promoción manual.

Verificar disponibilidad gratuita de alertas de Dependabot, detección de secretos, reporte privado y análisis predeterminado de CodeQL para JS. Priorizar alertas antes de activar actualizaciones automáticas que puedan desalinear los lockfiles Deno. No se activaron servicios ni se inspeccionaron ajustes externos. La automatización de Scorecard se difiere por permisos adicionales y solapamiento con CI. CODEOWNERS requiere propietarios reales. El README, la guía de contribución y las notas de entrega concentran las instrucciones sin duplicarlas en AGENTS o un historial reconstruido.

**Inventario y procedencia.** `npm sbom --package-lock-only --sbom-format=cyclonedx` produjo 217 componentes, incluidas dependencias opcionales y de desarrollo. El lock contiene 219 rutas con SHA-512. Los módulos remotos de Edge se revisan aparte en los dos `deno.lock`. El build genera `THIRD-PARTY.md` para el JS y `THIRD-PARTY-STYLES.txt` para CSS y fuentes. Chart.js, Papa Parse, Supabase JS y Tailwind usan MIT. La entrada automática sin versión de Chart.js pertenece al paquete 4.5.1. SheetJS 0.20.3 procede de su CDN con hash fijado y Apache-2.0. Plus Jakarta Sans usa OFL-1.1 y los iconos [Font Awesome Free 6.4.0](../src/styles/icons/LICENSE.txt) conservan sus avisos. El SBOM npm no sustituye los avisos ni verifica derechos de marca.

**P1 institucional.** Confirmar permiso de publicación del logotipo heredado y de la ilustración `valle.svg` de `3463dea`, ambos usados por la aplicación. Los tres recursos sin referencias se trasladaron de `public` a `docs/interfaz/recursos` en `897ceef` y se retiran del árbol actual. Siguen accesibles en el historial. La autorización de publicación requiere confirmación institucional.

## Resultado reproducible

Entorno local Linux x64, Node 22.24.0, npm 11.19.1, Deno 2.5.6 y Vite 7.3.8. Usar los [comandos de desarrollo](../README.md), [integración](fase-03.md) e [interfaz](interfaz.md) con datos sintéticos. No se usaron credenciales de producción.

| Verificación | Resultado y alcance |
|---|---|
| Base → revisión | Vitest 45 → 47, Node 123 → 127, integración 43 → 44. Total 211 → 218. Aparte, 3 pruebas Python offline y 7 recorridos de navegador |
| Integración y recuperación | 15 RLS, 6 integridad, 23 administración, sin omisiones. Nueve migraciones, dos réplicas de Edge, restauración SQL con 21 políticas. Docker VFS agotó espacio con la imagen completa. Se usó una copia temporal de Compose con PostgreSQL 17.12 consolidado desde la imagen fijada y Edge 1.69.15 compacto, con binarios de capas verificadas montados en solo lectura. Mismo runner y pruebas. CI conserva las imágenes completas |
| Verificaciones de entrega | Instalación sin scripts, lint de 62 módulos, actionlint 1.7.12, Deno lint y check congelado, build y verificación de firmas de secretos sin coincidencias. npm audit informó cero avisos conocidos. No descarta vulnerabilidades de dependencias externas al registro |
| Cobertura observada | `node --test --experimental-test-coverage --test-coverage-include='src/**/*.js' tests/unit/*.test.js` registró 38,51 % de líneas, 60,44 % de ramas y 45,07 % de funciones en los archivos instrumentados por Node. Excluye Vitest, navegador, SQL y Edge. No representa cobertura global |
| Navegador | Chromium local con cabeceras del repositorio, red limitada a loopback. axe-core 4.11.0 sin infracciones detectadas en acceso, tablero, cuenta y salida a 320 px en claro y 1366 px en oscuro. Contraste del contador inconcluso en axe, medido aparte en sRGB con 6,42 a 1 en ambos temas. Ver pendientes de [interfaz](interfaz.md) |
| Tamaño | Frente a la medición del PR #9, distribución de 2 199 201 a 1 982 080 bytes al excluir tres recursos no utilizados e incorporar avisos. JS principal de 175,72 a 176,37 kB gzip. Persiste el aviso sobre 500 kB sin comprimir. Sin medición nueva de latencia ni inferencia sobre velocidad real |
