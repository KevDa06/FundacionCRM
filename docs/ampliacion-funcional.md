# Registro de donantes, historial e intercambio de datos

## Nuevos donantes

En el tablero, abre **Nuevos donantes** y elige mes, año o rango personalizado. Los períodos incluyen ambas fechas y se calculan en `America/Bogota`. El registro usa `fecha_registro`. Si falta, usa el día local de `created_at`. La primera donación es la menor fecha de aporte y puede ser anterior al registro del perfil.

| Indicador | Definición |
| --- | --- |
| En el período | Personas distintas del directorio registradas durante el rango, independientemente de su vinculación o estado. |
| Período anterior | Para mes o año, el mes o año anterior completo. Para un rango personalizado, los días inmediatamente anteriores de igual duración. |
| Con donaciones | Personas incluidas en el período que tienen al menos una donación registrada en su historial. |
| Sin donaciones | Personas incluidas en el período con cero donaciones registradas. |
| Variación | `(registros comparables actuales / registros comparables anteriores − 1) × 100`. Si la base es cero, aparece como no disponible. Si el mes o año sigue abierto, se comparan días transcurridos equivalentes. |
| Evolución mensual | Registros por mes, incluidos los meses en cero. Para la selección de mes se muestran hasta 12 meses, incluido el elegido. Para año o rango se incluyen los meses del intervalo elegido. |

Abre un indicador para ver su listado. Filtra por nombre, tipo, vinculación, periodicidad o estado. Puedes ordenar y recorrer las páginas, seleccionar filas para exportar o abrir la ficha desde el nombre. El conteo, la fecha de primera donación y los importes corresponden al historial de la persona. Los importes se muestran por moneda.

## Ficha e historial

La ficha muestra cantidad total de donaciones, importes por moneda y fecha del último aporte. Conserva el promedio en la moneda de consulta y muestra los importes de mes y año por separado. Elige **Detallada** para consultar una página de aportes. Filtra por fecha, moneda, destinación o medio de pago. Para ordenar por monto, compara los importes originales teniendo en cuenta la moneda.

Administración, operación y desarrollo pueden seleccionar observaciones en la ficha y en los informes. Lector puede consultar el resumen e historial sin esa columna en la ficha nueva. Esta presentación utiliza los permisos existentes de lectura de tablas para los módulos anteriores. La comprobación de RLS sigue vigente en cada consulta. El historial se puede descargar con filtros o completo, para una persona por vez.

## Importar un archivo

En **Herramientas → Importar datos**, sigue los ocho pasos. Elige el tipo, descarga una plantilla, carga el archivo, asocia las columnas, valida, revisa, confirma y consulta el resultado. Hasta 10 MiB, 128 columnas y 1000 filas por hoja. Para XLSX se comprueba también el contenedor y el límite descomprimido. En CSV usa UTF-8. XLSX y CSV permiten mapear encabezados anteriores. El flujo anterior admite XLS en el grupo de opciones anteriores.

| Plantilla 2.0 | Hojas de entrada | Reglas |
| --- | --- | --- |
| Registro de donantes | Donantes | Nombre y documento en el asistente. El documento se guarda como texto, con sus ceros iniciales. Valores como periodicidad y vinculación se consultan en la plantilla. |
| Registro de donaciones | Donaciones | Documento, fecha, monto y moneda. Los archivos anteriores pueden asociar un ID, correo o nombre inequívoco. Si la destinación se completa, debe coincidir con el catálogo. La base bloquea cambios a esa entrada durante la escritura de cada lote. |
| Registro combinado | Donantes y Donaciones | XLSX. Une `Donaciones.Documento_Donante` con `Donantes.Documento` o con un documento existente. Revisa ambos resultados después de confirmar. |
| Actualizar donantes existentes | Actualizar | Documento del donante, estado y periodicidad. Los valores en blanco conservan el dato actual. La vista previa presenta el valor previo y el propuesto. Si otro usuario cambió el perfil en ese lapso, vuelve a validarlo antes de actualizar. |

Las plantillas Excel separan instrucciones, ejemplos ficticios y listas de valores permitidos de las hojas de entrada. Las listas del catálogo se generan al descargar. La hoja de entrada está lista para llenar. Para CSV descarga los encabezados o abre la plantilla XLSX para consultar las instrucciones y ejemplos. Conserva las fechas como `YYYY-MM-DD` y las monedas como `COP`, `USD` o `EUR`.

Revisa el CSV de errores para identificar hoja, fila, campo y motivo. Las coincidencias entre donaciones generan avisos. Se pueden registrar aportes legítimos iguales en filas distintas. Si el proceso se interrumpe, conserva el archivo, el mapeo, el orden y la referencia de lote al reintentar. Usa otra referencia si dos lotes distintos contienen los mismos datos. La reconciliación identifica filas por lote y posición. Las operaciones combinadas guardan primero las altas y luego los aportes que tengan un donante confirmado. Un error parcial puede dejar filas ya guardadas.

## Exportar informes

En **Herramientas → Informes configurables**, selecciona el informe y el rango cuando corresponda. Las fechas inicial y final son inclusivas.

| Informe | Fecha del rango | Qué incluye |
| --- | --- | --- |
| Listado general y nuevos donantes | Fecha de registro | Personas del directorio que coinciden con el alcance, con o sin aportes. |
| Resumen por donante | Fecha del aporte | Una fila por persona, con el conteo y los totales por moneda del período. Sin aportes, el conteo es cero. |
| Seguimiento | Fecha del aporte | El mismo resumen y el primer recordatorio pendiente o la fecha programada del perfil. Incluye personas sin aportes. |
| Padrinos y sus aportes | Fecha del aporte | Personas con vinculación de padrino, incluidas quienes no aportaron en el período. |
| Donantes que donaron y no donaron | Fecha del aporte | Todas las personas del alcance y su condición de aporte solo para el período elegido. |
| Historial detallado | Fecha del aporte | Una fila por donación que coincide con el alcance. |
| Donaciones por destinación | Fecha del aporte | Cantidad e importe de las donaciones coincidentes, agrupados por destinación y moneda. |

**Todos los autorizados** aplica el rango y las reglas del informe. **Con los filtros activos del listado** agrega los criterios del directorio para informes de personas y los de Donaciones para historial y destinaciones. El servidor vuelve a evaluar esos criterios al exportar. En los resúmenes por persona, los filtros del directorio seleccionan a las personas y el rango selecciona sus aportes. **Seleccionados** limita el informe a las personas o donaciones marcadas que correspondan al rango. La selección se consulta por páginas y se envía en lotes de hasta 200 identificadores. El resumen por donante agrupa los importes en columnas por moneda. El historial y los grupos por destinación permiten agrupar por moneda al exportar. En Excel se genera una hoja por moneda, mientras el CSV se ordena por ella. Las columnas de contacto, comprobante y observaciones se habilitan individualmente. El sistema comprueba el permiso al consultar y antes de descargar. La auditoría guarda el actor, el formato y el número de filas, sin copiar el contenido del informe.

Los archivos identificados como `Informe_*` sirven para consulta. Para reimportar, usa `Plantilla_*_v2.0` y sus encabezados. Controla el acceso a los archivos descargados mediante las reglas de custodia de la Fundación.

## Operación y publicación

Las migraciones [20261214](../supabase/migrations/20261214_seguimiento_registros_y_aportes.sql) y [20261215](../supabase/migrations/20261215_informes_crm.sql) son aditivas. Crean índices y funciones, y ajustan el valor predeterminado de la fecha de registro a Bogotá. Conservan los datos históricos. Las funciones de lectura usan RLS con `SECURITY INVOKER`. Solo el registro acotado de auditoría usa `SECURITY DEFINER` y comprueba sesión y rol. El permiso de informes corresponde a operador, administrador o desarrollador. Las migraciones históricas, las políticas existentes, las credenciales y la Edge Function se conservan.

Aplica también [20261216](../supabase/migrations/20261216_actualizar_consulta_informes.sql). Sustituye la firma anterior de la consulta de informes en instalaciones que ya registraron `20261215` y actualiza el catálogo de PostgREST. Si los informes sin filtros se descargan y los filtrados muestran que falta una actualización, verifica que `20261216` esté aplicada en el proyecto al que apunta Vercel.

1. En una copia del commit aprobado, instala el CLI de Supabase, configura un proyecto de staging autorizado y verifica su referencia. Si la copia aún carece de configuración local para el CLI, inicia con `supabase init`. Mantén esa configuración fuera del PR.
2. En la copia de staging, ejecuta `supabase link --project-ref <REF_STAGING>`, `supabase migration list --linked` y `supabase db push --linked --dry-run`. Para una base existente, el plan debe enumerar solo las migraciones pendientes en orden. Si ya figuran `20261214` y `20261215`, el plan debe mostrar `20261216`. Si se aplicaron migraciones previas por SQL sin registrarlas, coteja primero el catálogo y el historial real con el administrador. En una base de pruebas vacía, el plan puede incluir las doce migraciones.
3. Ejecuta `supabase db push --linked` en staging. Despliega un preview de Vercel del mismo commit con Node 22 y las variables públicas de staging, con `VITE_ENABLE_MOCK=false`. Prueba el login, los indicadores, los permisos de lector y operador, la auditoría y un archivo sintético. La Edge Function actual se reutiliza.
4. Tras la aprobación institucional, genera y verifica el respaldo. En una copia distinta, ejecuta `supabase link --project-ref <REF_PRODUCCION>`, `supabase migration list --linked` y `supabase db push --linked --dry-run`. Con la referencia confirmada y el plan aprobado, aplica `supabase db push --linked` antes de promover el frontend.
5. Fusiona el PR mediante los controles de `main` y promueve en Vercel el despliegue del commit integrado. Si el proyecto tiene promoción automática desde `main`, coordina la fusión después de aplicar las migraciones. Verifica el frontend con cuentas autorizadas. Ante un fallo del frontend, recupera el despliegue anterior en Vercel. Las migraciones son compatibles con el frontend anterior. Registra la versión y la aprobación en la entrega.

### Límites conocidos

- El tablero nuevo usa agregación en PostgreSQL y la ficha carga el historial por persona. La sincronización global preexistente sigue alimentando módulos anteriores de seguimiento, alertas y conciliación. La eliminación de esa carga requiere migrar sus consumidores.
- La paginación de informes refleja los datos visibles en cada consulta. Para cortes institucionales que requieran una fotografía exacta, coordina la descarga sin escrituras concurrentes.
- La comprobación automatizada de accesibilidad cubre semántica, foco, teclado y disposición en Chromium. Queda por realizar una revisión manual con lectores de pantalla y dispositivos institucionales.

### Documentos de entrega institucional

Actualiza el manual del usuario, la guía de operadores con el procedimiento de importación y descarga, las plantillas oficiales de captura, el inventario de reportes con sus definiciones, la matriz de accesos y custodia de exportaciones, el procedimiento de publicación y recuperación, y el acta de aceptación con las evidencias de pruebas y capturas.

## Registro de cambios

- Nuevos indicadores y listado exportable de altas en el tablero.
- Ficha con resumen por moneda e historial individual consultado bajo demanda.
- Asistente XLSX y CSV con plantillas 2.0, correspondencia de columnas y reporte de errores.
- Ocho informes configurables, registro de descargas y dos migraciones compatibles.
