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

Si la conexión cae al guardar donaciones, recargar los datos y volver a usar el mismo archivo sin editar. El sistema deriva identificadores para conciliar las donaciones por donante, fecha, monto, moneda, medio, comprobante y destinación. Para un donante provisional generado desde una importación, usa el contenido del archivo y la posición de la primera fila que lo referencia. El reintento confirma registros existentes y conserva sus valores. Las importaciones anteriores a este mecanismo dependen de la detección de duplicados en la vista previa. Si el donante se creó y el importe sigue pendiente, verificar el reporte antes de añadir registros manualmente.

Revisar aparte los recordatorios de una importación de donantes que terminó parcialmente. El reporte avisa de un error de guardado, pero estos recordatorios requieren conciliación manual. El sistema no borra donantes provisionales tras un fallo. Esto evita perder un registro que ya quedó asociado a otro aporte.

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

## Evidencia de esta revisión

La regresión local aprobó 159 pruebas ordinarias y 42 de integración. Una reconstrucción efímera aplicó las ocho migraciones, ejecutó la integración y restauró el respaldo sintético en la segunda base. Coincidieron los conteos de Auth, perfiles, la fila conocida y 21 políticas. La función de sesiones respondió a la comprobación SQL sin sesión. El ensayo no cubre roles de un clúster independiente, reinicio de Auth contra la base restaurada, objetos Storage ni la configuración del proyecto administrado.

En Chromium local con datos sintéticos, los gráficos cargaron y el cambio de filtro funcionó a 1366 y 375 px sin errores de JavaScript ni CSP de scripts. El JavaScript principal pasó de 866,92 a 661,90 kB y de 242,82 a 172,32 kB gzip frente al build del Bloque B. Chart.js carga aparte. Continúa el aviso de tamaño de Vite. Quedan pendientes la aceptación institucional, la comprobación administrada del P0-01 y el ensayo operativo del P0-02.
