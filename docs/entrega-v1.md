# Preparación de entrega de FundaciónCRM 1.0.0

## Arquitectura y operación

La aplicación web usa JavaScript modular y Vite. Vercel entrega los recursos estáticos. Supabase Auth emite las sesiones. PostgREST aplica RLS y las funciones SQL al acceder a PostgreSQL. La Edge Function gestion-usuarios coordina cambios de cuentas con Auth y profiles. El frontend se organiza en módulos de interfaz, servicios de datos y estado compartido. Las claves administrativas se mantienen en el servidor.

| Componente | Ubicación | Responsabilidad |
|---|---|---|
| Inicio, navegación y datos | src/app y src/controllers | Cargar la sesión, sincronizar vistas y conectar eventos |
| Dominio e interfaz | src/modules y src/services | Donantes, donaciones, recordatorios, destinaciones, administración y reportes |
| Datos | supabase/migrations | profiles vincula Auth por UUID. Un donante puede tener múltiples roles, donaciones y recordatorios. Las donaciones pueden referenciar una destinación. La auditoría conserva eventos |
| Configuración | vercel.json y .env.example | Compilación, CSP y parámetros públicos de conexión |
| Pruebas | tests/integration/local | Crear servicios en Docker con credenciales desechables y destruirlos al terminar |

Usar Node.js 22 y npm. Ejecutar npm ci, npm run lint, npm test y npm run build desde una copia limpia. Para Auth, RLS y Edge usar el procedimiento de [Fase 3](fase-03.md). Revisar las migraciones en orden y la prueba en [staging administrado](validacion-staging-pr5.md) antes de promover una versión.

### Importaciones y soporte

El [asistente 2.0](ampliacion-funcional.md#importar-un-archivo) es el recorrido principal. Las opciones anteriores se muestran bajo un control desplegable y se conservan para archivos heredados.

Cada fila de donaciones se identifica por el contenido del archivo, su posición y la referencia opcional del lote. Dos aportes iguales pueden ocupar filas distintas. Para archivos con contenido idéntico que correspondan a eventos distintos, elegir referencias diferentes. Para reintentar, utilizar el mismo archivo, orden de filas, referencia y opción de coincidencias. Una edición o reordenamiento puede crear un lote distinto.

Si se detecta un registro del mecanismo anterior, decidir si se está reanudando el lote original o registrando un lote nuevo. La reanudación cuenta como aplicada, como máximo, una coincidencia por grupo y conserva los datos guardados. Los registros manuales o importados antes de los identificadores deterministas no tienen evidencia de origen. Revisar las coincidencias de la vista previa con el comprobante antes de confirmar.

Los recordatorios que acompañan a una importación de donantes se concilian al volver a cargar el mismo archivo sin editarlo. Solo se asocian a donantes confirmados de esas mismas filas. Si un donante anterior carece de identificador de lote, revisar sus recordatorios desde la ficha. Los recordatorios gestionados conservan su estado.

Los archivos se limitan a 10 MiB y 128 columnas. Para XLSX, se verifica el ZIP antes de entregarlo a SheetJS, con un máximo de 512 entradas y 48 MiB expandidos. Usa CSV si tu navegador no puede verificar la compresión.

## Monitoreo y mantenimiento

- Tras un cambio, revisar estado de Vercel, salud de Supabase, errores de Auth y alertas de la Edge. Realizar una comprobación sintética en staging y revisar diferencias de acceso por rol.
- Ante una incidencia, registrar fecha, entorno, SHA e identificador de incidencia. Mantener fuera del reporte los archivos, tokens y datos de titulares. Si hay riesgo de exposición, aplicar el protocolo institucional y restringir el acceso afectado.
- La persona responsable de mantenimiento revisa periódicamente dependencias, fallos de CI, respaldos, cuentas administrativas, rotación y expiración de accesos. Registrar verificaciones y responsables en la entrega. La periodicidad y el canal se acuerdan con la fundación.

## Recuperación

| Respaldo | Alcance y verificación |
|---|---|
| Base de datos | Esquema, datos, constraints, índices, funciones, grants, RLS y datos de Auth según el mecanismo del proveedor. Verificar versiones y roles al restaurar |
| Storage | Conservar objetos y metadatos si se usa. El dump SQL solo contiene metadatos. Inventariar los buckets y verificar descargas y permisos en restauración |
| Configuración | Conservar configuraciones de Auth, redes y proveedores, variables protegidas, Edge Functions y configuración de Vercel. Mantener secretos en la bóveda institucional |
| Operación | Responsable designado, recuperación de cuentas institucionales, dominio, accesos y procedimientos de rotación |

1. Aprobar RPO, RTO, responsable, frecuencia y retención. Elegir respaldos gestionados o exportaciones cifradas según el plan, la política institucional y las necesidades de recuperación.
2. Ensayar con un destino aislado y sin acceso al entorno original. Registrar versión, origen autorizado, fecha, duración, restauración de esquema y datos, conteos y comprobaciones de login, roles y RLS. Verificar objetos y configuración si aplican.
3. Para el ensayo SQL local, ejecutar CRM_ENSAYAR_RESTAURACION=1 node tests/integration/local/run.js. Tras las pruebas, vuelca la base sintética y restaura en una segunda base del mismo contenedor efímero. Compara Auth, perfiles, datos, políticas y ejecución de una función. Docker elimina ambas bases al terminar.
4. Para una recuperación operativa, verificar además los servicios administrados y las claves, detener escrituras durante el cambio autorizado y promover tráfico solo tras comprobar el nuevo destino. Recuperar un frontend anterior por separado si se necesita un rollback. Un rollback de Vercel no revierte las migraciones.

## Criterios de entrega

- Validación administrada exitosa y evidencia de Edge, RLS y permisos. Confirmar integración mediante revisión del PR.
- Verificación de teclado, contraste, móvil y tareas de usuario con representantes de la fundación. El tutorial cubre el reintento de importaciones.
- Restauración operativa demostrada, responsables y RPO/RTO aprobados. El simulacro SQL local cubre solo datos y esquema de prueba.
- Revisión de los [borradores de privacidad](privacidad-borradores.md), cuentas y dominio institucionales. Durante la prueba de aceptación, emplear datos sintéticos.
- Aprobar fecha, versión, SHA, entorno, personas responsables y pendientes. Registrar la aceptación institucional y preparar la transferencia de accesos y la capacitación.

La publicación se controla en el orden migración, Edge y frontend. Mantener la promoción automática deshabilitada durante el cambio. Los hallazgos y riesgos anteriores están resumidos en [Bloque B](bloque-b.md).

## Revisión periódica propuesta

| Momento | Quién y qué verificar | Evidencia mínima |
|---|---|---|
| Cada PR | Desarrollo comprueba la matriz afectada, CI, migraciones y reversibilidad. Revisión independiente de cambios de permisos, datos, dependencias y workflows | PR, SHA, pruebas y riesgo residual |
| Semanal y al recibir alertas | Mantenimiento clasifica fallos de CI y avisos npm, Deno, SheetJS y Actions. Corregir en rama aislada, revisar origen y hashes, repetir regresión | Aviso, versión, prioridad, decisión y prueba de cierre |
| Mensual | Operación y fundación contrastan permisos vigentes, accesos técnicos, estado de copias, errores de Auth y Edge, disponibilidad y exportaciones autorizadas | Registro restringido sin datos personales, anomalías y responsable de seguimiento |
| Trimestral y antes de cambios críticos | Operación ensaya restauración aislada y reversión. La fundación revisa finalidad, proveedores, incidentes y cambios en el tratamiento de menores | Resultado frente a RPO/RTO aprobados, acciones y aceptación |

La frecuencia es una propuesta operativa. Ante pérdida de acceso, fallos repetidos o sospecha de divulgación, detener la promoción y seguir [seguridad](../SECURITY.md) sin esperar al ciclo. Acordar alertas, umbrales, turnos y canal con la fundación.

### Publicación y reversión

Para la ampliación de registro, aportes e informes, sigue el [orden de despliegue de las migraciones nuevas](ampliacion-funcional.md#operación-y-publicación).

Con autorización, fijar el SHA aceptado y el último compatible, guardar respaldo verificable y comprobar las migraciones pendientes en staging. Actualizar Edge y luego el frontend. Comprobar HTTPS, cabeceras, origen de API, login, perfiles, descargas y salida con datos sintéticos. Mantener el modo de demostración deshabilitado. Registrar versión, hashes del artefacto real y aprobación. El inventario de CI se genera sin configuración real y no acredita el contenido de otra compilación.

Ante una regresión, pausar escrituras afectadas y retirar tráfico del candidato. Recuperar frontend y Edge compatibles con la base y repetir los controles por rol. Conservar la validación de contraseñas al revertir. Ante incompatibilidad SQL, preparar una corrección hacia adelante revisada o restaurar en destino aislado según el plan aprobado. No ejecutar una reversión destructiva automática. Conciliar las operaciones pendientes antes de reabrir.

## Evidencia histórica de la entrega inicial

La regresión local aprobó 159 pruebas ordinarias y 42 de integración. Una reconstrucción efímera aplicó las ocho migraciones, ejecutó la integración y restauró el respaldo sintético en la segunda base. Coincidieron los conteos de Auth, perfiles, la fila conocida y 21 políticas. La función de sesiones respondió a la comprobación SQL sin sesión. El ensayo no cubre roles de un clúster independiente, reinicio de Auth contra la base restaurada, objetos Storage ni la configuración del proyecto administrado.

En Chromium local con datos sintéticos, los gráficos cargaron y el cambio de filtro funcionó a 1366 y 375 px sin errores de JavaScript ni CSP de scripts. El JavaScript principal pasó de 866,92 a 661,90 kB y de 242,82 a 172,32 kB gzip frente al build del Bloque B. Chart.js carga aparte. Continúa el aviso de tamaño de Vite. Quedan pendientes la aceptación institucional, la comprobación administrada del P0-01 y el ensayo operativo del P0-02.
