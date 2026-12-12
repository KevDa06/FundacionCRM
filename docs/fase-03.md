# Fase 3 · Ensayo de Supabase y actualización del bloque B

Base `379405a7e0219aa87b3a584a039544e1b8b14492`. Se conservaron las siete migraciones originales. El bloque B añade una octava migración y sustituye el resultado pendiente de la fase 3.1.

La evidencia de esta fase es histórica. Para el inventario y resultados actuales consultar la [matriz](calidad.md). El runner actual exige nueve migraciones y al menos 16 casos RLS, 6 de integridad y 23 de administración.

## Repetir el ensayo

En Linux x64 con Node 22.13 o posterior dentro de la rama 22, npm 10 u 11, Deno 2.5.6, Docker local en `/var/run/docker.sock` y Compose v2, ejecutar desde la raíz del repositorio. El host debe ser de pruebas y permitir la descarga de las imágenes y módulos públicos. Usar un checkout sin archivos de entorno reales.

```sh
npm ci
npm run lint
npm test
npm run build
npm audit --json
deno lint supabase/functions/gestion-usuarios/index.ts
deno check --frozen --lock=supabase/functions/deno.lock supabase/functions/gestion-usuarios/index.ts
node tests/integration/local/run.js
```

Cada invocación crea un proyecto Compose con identificador aleatorio, instala el esquema y genera usuarios, ejecuta `npm run test:integration` con las doce variables efímeras y destruye contenedores, red, volúmenes y temporales en el bloque de limpieza. Repetir el último comando tras verificar la limpieza de la primera ejecución. El proceso propaga los fallos de Vitest y comprueba el informe JSON temporal. Rechaza pruebas omitidas o pendientes y exige al menos 15 casos de permisos, 6 de integridad y 23 de administración. Una salida distinta de cero bloquea la entrega. Ante una interrupción forzada, revisar `docker compose ls` y comprobar la etiqueta de proyecto aleatoria `crmtest…` antes de retirar exclusivamente los recursos de ese ensayo.

En un equipo con recursos normales se utiliza la imagen de Edge Runtime fijada en Compose. Si se dispone de una copia compacta verificada específicamente para el host, ejecutar `CRM_COMPACT_EDGE=1 node tests/integration/local/run.js`. Es una adaptación al almacenamiento VFS de esta máquina. La copia se obtuvo de la imagen oficial v1.69.15, consolidando sus capas y excluyendo símbolos de depuración. Se mantuvieron el ejecutable y las bibliotecas de ejecución. La variable solo selecciona esa etiqueta local. El flujo de GitHub usa la imagen oficial completa y queda pendiente de ensayo en un runner.

### Límites del entorno

Se verificaron Docker 29.9.2 rootless, Compose 2.40.3, dos CPU de cuota, 8 GiB de RAM y 6,7 GiB libres al inicio. Supabase CLI 3.6.0 se instaló fuera del repositorio y completó `init` en una copia vacía. El controlador VFS agotó el espacio al extraer una capa Nix de `public.ecr.aws/supabase/postgres:17.6.1.054`. Por ello se usó Compose con PostgreSQL 17.12 Alpine, GoTrue v2.177.0, PostgREST v12.2.12, Edge Runtime v1.69.15 y Nginx. Este último proporciona las rutas de API y permite interrumpir escrituras concretas de Auth y PostgREST. Se levantan dos réplicas de Edge.

PostgreSQL arranca con datos en memoria temporal y cero tablas en public. El archivo `platform.sql` crea roles de plataforma, esquemas y pgcrypto. GoTrue crea las tablas de autenticación. `claims.sql` suministra las funciones de plataforma que leen los claims que PostgREST establece tras validar el JWT. La imagen, privilegios por defecto, proxy, inicialización y empaquetado pueden diferir del servicio administrado. La función se empaqueta con `deno bundle --frozen` y el lockfile local de pruebas, que incluye los módulos de ejecución de esm.sh. Deno señala que el empaquetado es experimental. La comprobación de tipos ordinaria sigue usando el lockfile de la función.

### Aislamiento

- El proceso apunta al socket Unix local explícito. Compose recibe un entorno de variables limitado y `--env-file /dev/null`. Solo el empaquetado previo puede heredar el proxy de descarga.
- Auth, PostgreSQL, PostgREST y Edge están en una red interna. Solo se publica el gateway en un puerto aleatorio de 127.0.0.1. Los destinos de cada ruta están fijados en su plantilla.
- El orquestador comprueba la dirección devuelta por Docker y una identidad aleatoria de 256 bits antes de crear cuentas. Vitest desactiva la lectura de archivos de entorno. El módulo compartido de fixtures exige la misma identidad, restringe fetch al origen verificado y rechaza redirecciones. La ejecución directa con una URL externa de ejemplo se abortó antes de los casos.
- Las cinco cuentas usan el dominio reservado `crm.example.org` y contraseñas aleatorias. Las variables TEST de URL, clave anónima y pares de email y contraseña para ADMIN, OPERADOR, LECTOR, DESARROLLADOR e INACTIVO se generan en memoria. Los tests reciben la clave pública y los usuarios normales. Las credenciales administrativas locales quedan en la preparación y el servicio de administración que las necesita.
- El inactivo de base es un operador con perfil desactivado y Auth habilitado. Permite distinguir un login correcto de la denegación de datos. Otro usuario temporal prueba la desactivación completa por la función.
- Se conservan como evidencia los totales, el catálogo, los nombres de pruebas y los estados sanitizados. Evitar publicar la configuración expandida de Compose o los entornos internos de los contenedores.

## Base y migraciones

Cada migración se aplica directamente desde Git en orden, con psql y parada al primer error. El runner valida los totales de catálogo y los permisos de ejecución de las funciones privilegiadas. Revisar las expectativas del catálogo si se autoriza una migración futura.

| Archivo por fecha | Resultado en ambas reconstrucciones | Comprobación relacionada |
|---|---|---|
| 20260905 | Aplicada | Entidades y relaciones con cascada |
| 20260906 | Aplicada | Perfiles, eventos de auditoría y catálogo |
| 20260907 | Aplicada | Funciones de administración e importación |
| 20260908 | Aplicada | Roles activos, permisos, montos y monedas |
| 20261201 | Aplicada | Vinculaciones normalizadas y ordenación |
| 20261210 | Aplicada | Creación de perfil y jerarquía administrativa |
| 20261211 | Aplicada | Aislamiento de auditoría, búsquedas y resumen |
| 20261212 | Aplicada | Control de jerarquía, sesiones, reservas y auditoría de perfiles |

El catálogo de public conserva seis tablas con RLS, 21 políticas, 30 índices, 30 restricciones y 22 permisos de tabla de anon y authenticated. Hay 21 funciones públicas y nueve triggers con función pública. El nuevo trigger de perfiles usa una función de crm_interno y se comprueba por su efecto en las sesiones y la auditoría. Se valida search_path y ausencia de EXECUTE público o anónimo en las funciones SECURITY DEFINER.

### Matriz efectiva

La referencia de la aplicación es `src/services/auth.js`, líneas 25 a 58. Las reglas SQL se leen en las migraciones 20260908, 20261210, 20261211 y 20261212. Las operaciones de datos usan PostgREST y sesiones de GoTrue, sin interfaz gráfica. El conjunto operativo incluye donantes, donaciones, recordatorios y destinaciones.

| Perfil | Aplicación | SQL final | Observado |
|---|---|---|---|
| Anónimo | Sin sesión | Sin acceso operativo | Lectura y escrituras rechazadas en las seis tablas y usuarios. RPC críticas rechazadas. Edge sin sesión respondió 401 |
| Lector | Consulta | SELECT operativo | Lectura sí, altas, cambios, borrados, importación, auditoría y administración denegados |
| Operador | CRUD operativo | SELECT, INSERT, UPDATE, DELETE | CRUD real en cuatro tablas, importación permitida, auditoría, modificación del propio rol y administración denegadas |
| Admin | Operación, usuarios y auditoría | CRUD, jerarquía y exclusión de desarrollador | CRUD, importación, administración y auditoría permitidos con límites. Sin filas de desarrollador ni escritura directa en auditoría |
| Desarrollador | Operación y administración | CRUD y acceso de auditoría ampliado | CRUD, importación, alta de administrador y lectura de eventos propios. La vista usuarios excluye desarrolladores |
| Inactivo | Sesión de aplicación rechazada | Sin rol operativo, lectura del perfil propio | Auth válido en el fixture, perfil propio visible, CRUD operativo, auditoría, búsquedas, resumen, importación, Edge y las cuatro RPC administrativas denegados. El auxiliar SQL de jerarquía falla por separado |

Los SELECT negativos sobre filas específicas tienen controles positivos. Las pruebas verifican los estados de los perfiles, códigos de autorización o colecciones vacías cuando corresponde, con retorno explícito de filas para escrituras. Los ejemplos incluyen tres personas, dos vinculaciones individuales y una simultánea, una destinación y un recordatorio. Los aportes de enero de 2025 de 1 COP, 2 USD y 3 EUR suman 21.201 COP con las tasas del sistema.

Se comprobaron las dos búsquedas con paginación y recuento, resumen mensual y global, importación, cuatro RPC de administración, rol actual, condición de administrador, consulta de login propia y rechazo anónimo. Los auxiliares de jerarquía, auditoría y vinculaciones se ejercitaron mediante las políticas y operaciones correspondientes. La evidencia cubre estos casos concretos. Queda por revisar el alcance institucional de consultas de identidad sobre terceros y el conjunto completo de combinaciones entre administradores.

## Evidencia y alcance

La fase 3 reprodujo dos confirmaciones falsas de éxito (24 de 26). Tras corregir Edge en 3.1 pasaron las 26, pero el auxiliar de jerarquía permitió una solicitud de perfil inactivo (37 de 38). En el bloque B la función exige una coincidencia positiva entre actor activo, sesión, destino y jerarquía. Se probaron UPDATE y DELETE sobre una fila existente con solicitantes sin perfil, inactivos, lectores, operadores y administrador. La consulta de identidad respeta la visibilidad del solicitante.

## Qué cambió en gestión de usuarios

En la base, `supabase/functions/gestion-usuarios/index.ts` escribía primero en profiles e ignoraba el error de Auth devuelto por `updateUserById` (líneas originales 368 y 413). También descartaba errores de lectura, usaba un UUID donde el cierre global requiere un JWT y publicaba mensajes de proveedores y excepciones. El cliente de altas podía fabricar una confirmación ante una respuesta vacía. En la reproducción previa, al interrumpir el PUT a GoTrue, el ascenso dio HTTP 200 con perfil operador y Auth lector. La desactivación dio HTTP 200 con perfil inactivo y login todavía posible.

### Fuente y orden de autorización

La migración 20261212 actualiza current_user_role e is_admin. Las políticas operativas, búsquedas, resumen, importación, auditoría y Edge verifican el perfil con la sesión. Un metadato admin anticipado en Auth durante el fallo del PATCH no dio acceso administrativo.

| Solicitud | Orden y resultado | Recuperación |
|---|---|---|
| Ascenso | Verificar Auth, aplicar el cambio condicionado en profiles y comprobar ambos. Con fallo del PUT el lector sigue siendo lector y se devuelve TEMPORAL. Con fallo del PATCH puede adelantarse el metadato de Auth, con permisos operativos anteriores | Repetir la intención original con versión válida. Si la verificación posterior a un aumento falla, se intenta retirar solo ese aumento sobre la misma versión |
| Reducción | Retirar primero el permiso en profiles. Un fallo posterior de Auth devuelve PARCIAL. En la prueba un JWT de operador quedó limitado a lectura | Completar metadatos sin devolver el permiso anterior |
| Mismo rol o repetición | Leer y comparar los dos estados. Omitir escrituras si ya coinciden | La misma versión sigue siendo válida si no se modificó el perfil |
| Desactivación | Inactivar el perfil antes de bloquear Auth. Un fallo del bloqueo da PARCIAL. El login puede seguir disponible, pero las operaciones probadas quedan denegadas | Repetir la desactivación. Confirmar el bloqueo y el rechazo de un nuevo login |
| Activación | Confirmar primero Auth. Mientras el PATCH no se confirme el perfil sigue inactivo en el fallo simulado | Repetir la activación y verificar el rol efectivo |
| Primer PATCH rechazado | Si el perfil permanece igual, se devuelve TEMPORAL. La desactivación no llegó a aplicarse | Verificar y repetir de inmediato. No asumir que el acceso está bloqueado |
| Alta | Crear con bloqueo de Auth, preparar el perfil inactivo del rol solicitado y después activar. El trigger crea inicialmente un operador | Si la preparación falla se intenta eliminar únicamente el alta nueva aún sin cambios y se comprueba el resultado. Ante incertidumbre revisar antes de repetir |
| Contraseña | Validar sesión, rol, objetivo, jerarquía y respuesta de Auth antes de confirmar | Sin repetición automática. Se comprobaron contraseña anterior rechazada y nueva válida |

### Reconciliación y concurrencia

1. Identificar la cuenta por UUID y conservar el objetivo absoluto, por ejemplo, dejar la cuenta inactiva. La interfaz envía `updated_at` como versión. Cada invocación valida la sesión y los permisos. Se mantienen la protección del desarrollador y la antigüedad entre administradores.
2. Si el servidor responde PARCIAL con versión, la interfaz actualiza el listado y ofrece una única confirmación para repetir la acción concreta. Si ya se aplicó la parte local se completa solo la pendiente. Nunca invertir el interruptor para reparar un estado. Para una intervención posterior, un administrador autorizado debe volver a consultar la cuenta y reenviar la misma acción y UUID con la versión actual, verificando antes que el objetivo siga autorizado. No hay cola persistente ni reconciliación automática tras cerrar el navegador.
3. Si aparece CONFLICTO, detener el reintento, releer y decidir de nuevo. Si persiste un fallo, conservar la referencia de incidencia y escalar a soporte. No registrar cuerpos de solicitudes, contraseñas, tokens ni identificadores personales.
4. Dos instancias de Edge coordinan la operación con una reserva por UUID en crm_interno, accesible solo por RPC de service_role. Un propietario distinto no puede liberarla. El plazo de llamadas es 45 s y la reserva caduca en 90 s. Se controla también updated_at, rol y estado usando RLS y la sesión del solicitante para el PATCH.
5. Las rutas SQL de administración verifican is_admin y la jerarquía. No toman la reserva de Edge. No mezclar vías de gestión durante una incidencia. Una escritura de Auth y otra de PostgreSQL pueden intercalarse o perder su respuesta. El ensayo de interrupción bloquea la escritura antes de llegar al proveedor. Queda pendiente simular una pérdida posterior a la confirmación y probar workers administrados.

### Sesiones y recuperación

La [documentación de Supabase](https://supabase.com/docs/guides/auth/sessions) relaciona session_id con auth.sessions. Se comprueba en lectura el identificador y el UID. Cada transición de estado registra un corte en la misma transacción en un esquema privado. La sesión debe haberse creado después del último corte. Un cambio de rol aislado conserva la sesión y se aplica en la siguiente consulta.

En GoTrue 2.177.0 un dispositivo puede renovar tokens después de reactivar al usuario. El identificador de sesión se conserva y el CRM sigue rechazándolo hasta que haya un login nuevo. La renovación durante el bloqueo completo se rechazó. Los controles incluyen dos dispositivos, sesiones obtenidas durante un fallo parcial, el cierre global del propio usuario y un administrador reactivado. No se modifica auth.sessions. Los cortes se registran desde la instalación de la migración. No reconstruyen desactivaciones históricas.

### Revocación en el navegador

El corte de PostgreSQL entra en vigor al confirmar la transacción de desactivación. En la reproducción sobre `faf09d0`, las consultas con el JWT anterior devolvieron cero filas de donantes, recordatorios y perfiles. La RPC `current_user_role()` devolvió `null`. Seguimiento, Cumpleaños, Alertas y Agenda aún mostraban los registros precargados por `cargarDatosSupabase()` sin emitir consultas. La notificación local de Auth no se producía al cambiar el perfil desde otro dispositivo.

La pestaña visible consulta esa RPC cada 10 s, con un plazo de 4 s por intento. El máximo esperado es **14 s** desde el corte con red disponible, servidor dentro del plazo y temporizadores activos. Hay comprobaciones adicionales al recuperar el foco, volver a la pestaña, reconectar y cambiar de módulo. La navegación agrupa cambios rápidos durante 1,5 s. Las solicitudes simultáneas comparten la comprobación en curso. Realtime no garantiza recibir la actualización que oculta la propia fila por RLS. No requiere habilitar publicaciones ni abrir nuevas suscripciones.

Un fallo temporal cubre el contenido hasta poder validar el acceso de nuevo. Una pestaña oculta se cubre y pausa el sondeo hasta volver. Sin conexión o con el navegador suspendido no se puede garantizar un plazo de confirmación. Un rol distinto descarta los datos y vuelve al tablero. Una sesión sin acceso se bloquea y se cierra localmente. Auth solo precisa el motivo del aviso cuando confirma la desactivación. Los archivos ya descargados quedan fuera del control de la aplicación.

Para repetir la integración con Chromium, instalar Playwright para Python y disponer de `/usr/bin/chromium`. Ejecutar `CRM_NAVEGADOR=1 node tests/integration/local/run.js` con los requisitos anteriores. El escenario usa una sesión administrativa separada, otro usuario en el navegador, un fallo HTTP 503 y una respuesta retenida. Solo acepta servicios efímeros en loopback.

La Edge Function admite por defecto `https://fundacioncrm.vercel.app`. Para actualizarla, ejecutar `supabase functions deploy gestion-usuarios --project-ref "$PROJECT_REF"` desde la raíz con la referencia verificada del proyecto. Conservar `ALLOWED_ORIGINS` para orígenes adicionales explícitos separados por comas. No se requieren migraciones adicionales a las nueve existentes. Publicar en Vercel el commit que incluye el control de sesión. Las pestañas abiertas antes del despliegue deben cargar esa versión una vez.

La interfaz solo ofrece repetir el objetivo si se devuelve PARCIAL con versión. Conservar la incidencia aleatoria. No repetir un alta o un cambio de contraseña a ciegas. Los errores de usuario y proveedor se traducen a un catálogo público.

### Validación externa

Antes de autorizar una entrega, verificar en pruebas administradas la lectura de auth.sessions por el propietario de la función, los JWT con session_id, los tiempos de creación, las políticas efectivas, los permisos privados, el gateway y el runtime oficial. Mantener crm_interno fuera de los esquemas expuestos. El orden técnico es migración, Edge y frontend. La versión de Edge necesita la nueva RPC. El workflow ejecuta una reconstrucción por PR, push a main o disparo manual tras build y comprobación de Deno, sin secretos remotos. P0-02 permanece abierto hasta verificar una restauración.
