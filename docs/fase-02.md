# FundaciónCRM · Fase 2

Línea base histórica. Para la instalación y las pruebas vigentes, consulta el [README](../README.md#instalación-local). El plan preliminar de esta fase quedó documentado como antecedente. El procedimiento reproducible actual está en la [guía de integración](fase-03.md#repetir-el-ensayo) y la [guía de recuperación](entrega-v1.md#recuperación).

## Verificación reproducible

Desde la raíz del repositorio, con Node.js 22.13 o posterior dentro de la rama 22 y npm 10 u 11, prepara un entorno sin variables VITE de ningún servicio real. Registra el commit, la plataforma y las versiones de herramientas. Ejecuta `npm ci`, `npm run lint`, `npm test`, `npm run build` y `npm audit --json`. Conserva los códigos de salida, los conteos de ambos ejecutores de pruebas y la tabla de Vite. Para medir el total como suma de archivos y prescindir del tamaño de directorios, en Linux usa `find dist -type f -printf '%s\n' | awk '{total += $1} END {print total}'`. Las mediciones gzip de la tabla corresponden al cálculo de Vite.

### Edge Function

Instala Deno 2.5.6 con el instalador oficial o el gestor de herramientas de tu entorno. CI lo instala en un trabajo independiente para que el chequeo no dependa de npm ni de credenciales. Ejecuta ambos comandos desde la raíz.

```bash
deno lint supabase/functions/gestion-usuarios/index.ts
deno check --frozen --lock=supabase/functions/deno.lock supabase/functions/gestion-usuarios/index.ts
```

El chequeo usa los imports versionados de la función y el lockfile registra sus dependencias remotas. Con una caché vacía requiere acceso a los orígenes de importación. Si el entorno Cloud usa una CA administrada instalada en el sistema, ejecuta el chequeo con `DENO_TLS_CA_STORE=system`. El lint y la comprobación de tipos no ejecutan el servidor. La compatibilidad con el runtime administrado de Supabase, Auth, CORS y las operaciones de usuarios se verificará mediante la ejecución de la función en el entorno aislado en Fase 3.

### Instalación y dependencias

- El lockfile oficial del frontend es `package-lock.json`. La URL versionada de SheetJS 0.20.3 y la integridad del tarball siguen en el lockfile.
- En la línea base se conservó `bun.lock` mientras se revisaban posibles consumidores. GitHub Actions y el comando de instalación de Vercel usan npm. `metadata.json` se conserva como metadato heredado porque su uso en importaciones externas sigue sin verificarse.
- npm 11.19.1 informó que `esbuild@0.28.2`, dependencia transitiva de Vite, tiene un `postinstall` sin decisión explícita en `allowScripts`. `npm install-scripts ls` reprodujo el aviso. En una copia aislada de Linux x64, npm 10.9.11 completó `npm ci --ignore-scripts` y generó el mismo `dist/` usando las dependencias opcionales de plataforma. Si una plataforma futura necesita el script, revisa el paquete y su integridad antes de decidir sobre ese script concreto. CI y el repositorio mantienen su política actual.

### Línea base del 11 de diciembre de 2026

Base Git `9d5c809668e789dc07075e77c590e7dff80dec3d`. Fase 1 usó Node 24.22.3 y npm 11.19.1. Fase 2 se midió en Linux x64 con Node 22.24.0, npm 11.19.1, Vite 7.3.8, Vitest 5.1.2 y Deno 2.5.6.

| Verificación | Fase 1 | Fase 2 |
|---|---|---|
| `npm ci` | Correcta | Correcta, 149 paquetes |
| `npm run lint` | Correcto | Correcto, 59 archivos JS revisados |
| Vitest ordinario | 43 aprobadas | 43 aprobadas, 0 fallidas, 0 omitidas |
| Node Test Runner | 109 aprobadas | 109 aprobadas, 0 fallidas, 0 omitidas |
| Integración RLS | 5 omitidas por falta de entorno | 5 pendientes, suite sin ejecutar |
| `npm run build` | Correcto con aviso de tamaño | Correcto con el mismo aviso |
| `npm audit --json` | 0 avisos | 0 vulnerabilidades reportadas por npm |
| Edge Function | Sin chequeo independiente | Lint y chequeo estricto correctos |

| Salida | kB | kB gzip |
|---|---:|---:|
| JavaScript principal | 855,74 | 243,86 |
| SheetJS | 499,55 | 162,96 |
| PapaParse | 19,30 | 7,15 |
| CSS principal | 85,92 | 19,70 |
| HTML principal | 191,11 | 25,66 |

El total de archivos de `dist/` fue de 2.272.097 bytes. En Chromium con Playwright y datos sintéticos se repitieron el acceso, las nueve vistas a 1.366 y 375 píxeles, el alta, búsqueda, edición y borrado de una persona con dos vinculaciones, dos descargas Excel y una previsualización CSV (una fila válida y una rechazada). Se volvió a observar el defecto de foco del resumen de inicio documentado en Fase 1.

La comparación recursiva de archivos del build con la Fase 1 dio una coincidencia byte a byte. Vite sigue advirtiendo sobre fragmentos superiores a 500 kB. La auditoría npm cubre avisos del registro y no incluye los imports URL de Deno ni los activos CDN.

## Integración Supabase para Fase 3

| Opción | Coste y complejidad | Codex y GitHub Actions | Aislamiento, secretos y reconstrucción |
|---|---|---|---|
| A. Supabase CLI y Docker local | Sin cuota de proveedor. Descarga inicial, consumo de CPU y disco | Docker responde en el entorno Cloud revisado. Falta verificar capacidad para iniciar el conjunto de servicios. Útil para iterar antes de CI | Stack efímero, URL de loopback, claves locales. Reconstrucción con migraciones y fixtures |
| B. Proyecto Supabase remoto exclusivo de pruebas | Puede usar cuota gratuita si el plan y la organización lo permiten. Revisar límites y titularidad | Accesible si las políticas de red permiten el tráfico. Adecuado para confirmar diferencias del servicio gestionado | Requiere referencia independiente, secretos y control de acceso, limpieza y medidas contra uso accidental de producción |
| C. Supabase CLI efímera en GitHub Actions | Consume minutos y descargas de imágenes. Esfuerzo inicial de automatización | Compatible en principio con runners Linux con Docker. Falta comprobar recursos, tiempos e imágenes en una ejecución real | Un stack por job, secretos efímeros, destrucción al finalizar, reproducción automática |

A permite probar PostgreSQL, Auth, RLS, RPC y la Edge Function local. C reproduce la misma estrategia en CI. B ofrece el runtime administrado para comprobar diferencias de comportamiento cuando exista una necesidad concreta. **Conviene iniciar con A y trasladar el mismo procedimiento a C tras un ensayo reproducible.**

### Secuencia propuesta para cuando se autorice la Fase 3

1. En una copia desechable, registrar la versión de Supabase CLI, Docker y las imágenes de los servicios que resuelva la CLI. Revisar que Docker apunte al host de pruebas local. Limpiar las variables heredadas de Supabase y Vite y no copiar archivos de entorno. Verificar que la copia no esté vinculada a un proyecto remoto.
2. Desde la raíz de esa copia, ejecutar `supabase init` si falta `supabase/config.toml`. Revisar el identificador del proyecto, los puertos y la configuración de seed. Ejecutar `supabase start` y usar `supabase db reset --local` para reconstruir únicamente la base desechable. Consultar `supabase status` sin guardar su salida con claves en logs. Repetir la reconstrucción a partir de las siete migraciones.
3. Crear las cinco cuentas ficticias por medio de Auth en el entorno local mediante una herramienta de preparación autorizada. Después verificar sus filas en `profiles`, con el mismo UUID y roles admin, operador, lector, desarrollador y un perfil inactivo con el rol operativo acordado. Preparar el inactivo de modo que pueda autenticarse para verificar el rechazo por perfil inactivo en RLS. La verificación de bloqueo por Auth es un caso diferente. Las claves administrativas locales se usan solo en la preparación del servidor.
4. Preparar fixtures con etiquetas sintéticas y resultados esperados. Incluir personas con ambas vinculaciones, donaciones de diferentes monedas, recordatorios y una destinación. Garantizar filas conocidas para comprobar lecturas permitidas, persistencia y auditoría. Reiniciar entre ensayos. La suite actual escribe datos y algunos casos aplican operaciones a múltiples filas, por lo que requiere un entorno desechable.
5. Exportar las doce variables del proceso de prueba desde un archivo local fuera de Git o un gestor de secretos. Usar como `TEST_SUPABASE_URL` la URL HTTP de loopback de la API y como `TEST_SUPABASE_ANON_KEY` la clave pública emitida por ese stack. Configurar los pares `TEST_ADMIN_EMAIL` / `TEST_ADMIN_PASSWORD`, `TEST_OPERADOR_EMAIL` / `TEST_OPERADOR_PASSWORD`, `TEST_LECTOR_EMAIL` / `TEST_LECTOR_PASSWORD`, `TEST_INACTIVO_EMAIL` / `TEST_INACTIVO_PASSWORD` y `TEST_DESARROLLADOR_EMAIL` / `TEST_DESARROLLADOR_PASSWORD`.
6. Para A o C, validar que el destino exacto corresponda al origen loopback anunciado por ese stack y restringir la salida de red del proceso de prueba a ese origen cuando el runner lo permita. Para B, exigir una referencia de proyecto de pruebas explícitamente aprobada y comprobarla antes de cargar el entorno. La comparación con `VITE_SUPABASE_URL` de la suite es complementaria y solo funciona si esa variable se define. Cualquier prueba debe abortar si la identidad del entorno es ambigua.
7. Ejecutar `npm run test:integration` y archivar el número de casos ejecutados y su resultado. Ejecutar la función localmente con `supabase functions serve gestion-usuarios` cuando corresponda, usando las claves locales y un origen de pruebas autorizado. Verificar Auth, RPC y Edge Function con los casos de aceptación de Fase 3. Registrar migraciones aplicadas, versiones y resultados sin valores de credenciales.
8. Detener el stack de pruebas según la ayuda de la versión de CLI utilizada. Antes de retirar volúmenes, comprobar el identificador exacto del proyecto desechable. En CI usar un job aislado y no habilitar el workflow remoto existente hasta decidir qué entorno y qué evidencias utilizar.

### Qué verificar en las migraciones y en la suite

| Migración | Comprobación prevista |
|---|---|
| `20260905` | Tablas de personas, donaciones y recordatorios, claves foráneas e importes |
| `20260906` | Perfiles asociados a Auth, auditoría, destinaciones y políticas iniciales |
| `20260907` | RPC de gestión, login e importación. Revisar definiciones efectivas tras todas las sustituciones |
| `20260908` | Constraints y permisos efectivos de perfiles activos y roles operativos |
| `20261201` | Normalización de vinculaciones, restricciones e índices |
| `20261210` | Aprovisionamiento de perfiles, jerarquía y validaciones de importación de la versión final |
| `20261211` | Aislamiento de auditoría, permisos de ejecución, paginación y resumen de dashboard |

La suite comprueba cinco escenarios agrupados por anónimo, lector, operador, inactivo y admin con participación del desarrollador. Algunos resultados negativos aceptan tanto error como cero filas. En Fase 3 conviene contrastarlos con fixtures cuya existencia y acceso correcto estén acreditados. Faltan pruebas directas de las RPC, del ciclo administrativo completo vía Edge Function y de la persistencia de sesiones tras cambios de estado. P0-01 sigue abierto.

## Plan preliminar de respaldo y recuperación

| Componente | Alcance de recuperación |
|---|---|
| Esquema PostgreSQL | Migraciones, constraints, extensiones, funciones, triggers, permisos y RLS. Contrastarlos con la versión esperada |
| Datos PostgreSQL | Personas, donaciones, recordatorios, perfiles, destinaciones y auditoría. Conservar relaciones y política de retención |
| Supabase Auth | Identidades y asociación con `profiles`. Confirmar qué incluye el mecanismo elegido y qué sesiones o credenciales deberán renovarse |
| Supabase Storage | Inventariar buckets y objetos si se habilitan. Una copia de PostgreSQL puede contener metadatos sin los archivos |
| Código y configuración | Versión desplegable, Edge Functions, variables y ajustes de Auth, orígenes admitidos, dominio, DNS, Vercel y acceso institucional. Recuperar secretos desde su almacén y rotarlos cuando proceda |

La fundación debe evaluar tres alternativas.

- Respaldos administrados de Supabase según el plan, incluida recuperación a un punto en el tiempo si está disponible. Confirmar periodicidad, retención, alcance de Auth y destino de restauración.
- Exportación lógica cifrada de la base con el cliente PostgreSQL o tooling oficial compatible. Confirmar si el procedimiento exporta roles, permisos y esquemas gestionados o si necesitan un tratamiento separado.
- Copia independiente de objetos y configuración si forman parte de la operación. Conservar claves fuera de Git y controlar acceso y caducidad de copias.

### Ensayo futuro en aislamiento

1. Aprobar el escenario y un destino desechable sin conectividad a producción. Cargar datos sintéticos con recuentos y resultados de referencia.
2. Crear una copia del destino de ensayo y registrar su fecha, alcance, método y versión. Validar que se puede leer y detectar corrupción mediante una suma de comprobación.
3. Restaurar en una segunda instancia aislada compatible. Recuperar configuración y elementos externos con valores de prueba. Confirmar el orden de restauración y evitar aplicar por segunda vez cambios de esquema incluidos en la copia.
4. Verificar recuentos, relaciones, importes, perfiles y sus UUID, permisos RLS, login, auditoría y objetos si existen. Comprobar el funcionamiento del frontend y la función en ese destino.
5. Registrar el último dato recuperado, la duración efectiva, discrepancias y responsables. Repetir o corregir si el resultado no satisface los objetivos. Retirar las copias y recursos según la política aprobada.

La fundación debe aprobar el **RPO** o pérdida máxima de datos tolerable, el **RTO** o tiempo máximo para recuperar el servicio, la periodicidad y retención de copias, el presupuesto y el responsable titular y suplente. La evidencia de cierre incluirá bitácora del ensayo, versión y alcance del respaldo, suma, resultados comparados, tiempo medido y aceptación institucional. P0-02 sigue abierto.
