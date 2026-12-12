# Estabilización de FundaciónCRM · Evidencia histórica

Registro de la segunda fase de auditoría. Refleja los comandos y las condiciones de aquel entorno. Para reproducir las comprobaciones actuales, consulta la [guía de integración](fase-03.md#repetir-el-ensayo) y la [matriz de calidad](calidad.md).

# Security Summary

- **Aislamiento RLS de registros de auditoría (`auditoria_operaciones`):**
  - En la migración `supabase/migrations/20261211_estabilizacion_rls_paginacion_y_metricas.sql` se añadió la función `public.es_usuario_desarrollador(p_user_id uuid)` con `STABLE SECURITY DEFINER SET search_path = public` (permisos revocados a `PUBLIC` y `anon`, otorgados solo a `authenticated`).
  - Se reemplazó la política `"auditoria_select_admin_only"` para evaluar `NOT public.es_usuario_desarrollador(auditoria_operaciones.usuario_id)`, evitando que un usuario con rol `admin` (que no puede leer filas `desarrollador` en `public.profiles` debido a RLS) bypassara el filtro de auditoría al evaluar un `NOT EXISTS` subyacente sujeto a RLS.
  - Se reafirmaron los `REVOKE` sobre `auditoria_operaciones` (`anon` sin acceso; `authenticated` sin `INSERT`/`UPDATE`/`DELETE`) y la política `"profiles_delete_admin_hierarchy"`.
- **Prevención de condiciones de carrera en autenticación (`auth.js`, `session.js`, `lifecycle.js`):**
  - Se introdujeron secuencias monotónicas de intentos (`authAttemptSeq`, `perfilReqSeq`) y épocas de sesión (`sesionEpoch` con `getSesionEpoch()` / `avanzarSesionEpoch()`).
  - Ninguna promesa tardía o timeout expirado de `signInWithPassword` o `cargarPerfilUsuario` puede invocar `signOut()` ni sobrescribir `usuarioActual` sobre un intento más reciente o tras un cierre de sesión; `cancelarTemporizadorResumen()` cancela cualquier temporizador pendiente al cerrar sesión.
- **Separación estricta y no silenciosa de pruebas RLS reales:**
  - `npm test` usa `vitest.config.js` (excluyendo `tests/integration/**`) mientras que `npm run test:integration` usa `vitest.integration.config.js` ejecutando `tests/integration/rls.test.js`.
  - Se eliminaron `describe.skip` y los retornos anticipados silenciosos. Si falta cualquiera de las 12 variables `TEST_*` o si `TEST_SUPABASE_URL === VITE_SUPABASE_URL`, la suite falla explícitamente antes de ejecutar casos.
- **Paginación real en servidor y eliminación de truncamientos a 1.000 filas:**
  - `donantesService`, `donacionesService`, `usuariosService` (auditoría) y los módulos UI (`donantes/index.js`, `donaciones/index.js`, `auditoria/index.js`) consultan Supabase con `.range(desde, hasta)`, `{ count: 'exact' }`, ordenamiento determinístico con desempate `id`, RPCs `buscar_donantes_paginados` / `buscar_donaciones_paginadas` y descarte de respuestas tardías fuera de orden.
  - `dataSync.js` (`listarTodos`), `importacion/index.js` (`listarFiltradosCompletos`) y `usuariosService.listarAuditoriaTodos` cargan por lotes de `1000` hasta agotar todos los registros filtrados o totales.
- **Privacidad e higiene del código:**
  - Verificado que no existen documentos personales, correos reales ni secretos en `src/`, `tests/`, `supabase/` ni `public/`. Las instrucciones manuales de limpieza histórica con `git filter-repo` quedaron documentadas en `README.md` (el entorno actual no contiene directorio `.git`).

## PoC Verification

1. **Verificación de aislamiento RLS en auditoría y matriz de roles (`tests/integration/rls.test.js`):**
   - Validación estática en `tests/unit/migrations.test.js` confirmando la definición de `es_usuario_desarrollador(uuid)`, su `SECURITY DEFINER SET search_path = public`, la política `auditoria_select_admin_only` y los índices determinísticos.
   - Validación de fallo explícito en `npm run test:integration`: sin variables `TEST_*`, Vitest aborta y lista exactamente las variables faltantes en lugar de reportar éxito silencioso.
   - Contra un proyecto aislado de Supabase con `npm run test:integration`: la prueba realiza `INSERT`/`UPDATE`/`DELETE` reales con la cuenta `TEST_DESARROLLADOR_*` (generando registros en `auditoria_operaciones`), luego consulta como `TEST_ADMIN_*` y comprueba 0 filas devueltas para `usuario_id = dev.id`, además de validar `anon`, `lector`, `operador` (bloqueo de escalamiento a `admin` en `profiles`) y usuario con `activo = false`.
2. **Verificación de condiciones de carrera en autenticación (`tests/vitest/authRaceConditions.test.js`):**
   - Simulación controlada con promesas diferidas y `authTimeoutMs`/`perfilTimeoutMs`: verifica que un intento fallido por timeout cuyo rechazo/resolución llega tarde NO ejecuta `signOut()` ni pisa la sesión del segundo intento exitoso, y que un `cerrarSesion()` concurrente cancela el arranque en vuelo y el resumen programado.
3. **Verificación de escala >1.000 y >10.000 registros (`tests/vitest/paginacionServidor.test.js`):**
   - Prueba con 10.500 donantes y 10.500 donaciones verificando llamadas `.range(0, 24)`, `.range(1000, 1024)` y `.range(10475, 10499)` con `{ count: 'exact' }`, desempate determinístico por `id` en homónimos sin duplicados ni omisiones entre páginas, carga por lotes en `dataSync.cargarDatosSupabase()` sobre 1.250 registros para KPIs, exportación completa de 1.200 donantes filtrados (>1.000) y descarte de respuestas tardías fuera de orden en UI.
