# FundaciónCRM — Sistema Integral de Gestión de Donantes, Personas y Donaciones

> **Plataforma web (SPA) para la administración centralizada de donantes y beneficiarios, trazabilidad de aportes financieros multimoneda, seguimiento periódico, prevención de deserción y control de acceso basado en roles (RBAC/RLS).**

[Matriz de calidad y riesgos](docs/calidad.md) · [Operación y recuperación](docs/entrega-v1.md) · [Seguridad](SECURITY.md) · [Diseño y accesibilidad](docs/interfaz.md)

---

## 📌 1. Descripción del Proyecto

**FundaciónCRM** es una aplicación modular construida con JavaScript ES6+, Vite 7, Tailwind CSS v4 y PostgreSQL/Supabase. Permite administrar en una única base de datos relacional el directorio de personas vinculadas (Padrinos, Beneficiarios, ambos roles simultáneamente o registros sin clasificación), registrar aportes en COP/USD/EUR, auditar operaciones, controlar el cumplimiento periódico y ejecutar importaciones/exportaciones masivas seguras.

---

## 🚀 2. Características Principales

### 🔐 Autenticación Individual, Fail-Closed y RBAC + RLS
- **Separación estricta producción vs. Mock local:** En compilaciones de producción (`import.meta.env.PROD === true`), el sistema bloquea la activación automática del cliente Mock e ignora overrides manuales de `localStorage`, operando en modo fail-closed salvo que `VITE_ENABLE_MOCK=true` esté configurado explícitamente. Las llaves privilegiadas (`service_role` / `sb_secret_`) son rechazadas en el navegador.
- **Autenticación con epoch y cancelación de carreras:** El flujo de inicio de sesión y carga de perfil (`auth.js`, `session.js`, `lifecycle.js`) asigna identificadores monotónicos de intento y épocas de sesión (`sesionEpoch`), evitando que promesas tardías o timeouts cierren o sobreescriban una sesión válida más reciente.
- **Cuenta individual por usuario:** Cada integrante inicia sesión con su documento y contraseña exacta (sin recorte `.trim()`) contra **Supabase Auth**, recibiendo su propio `auth.uid()` y JWT.
- **Control de acceso por roles:** Roles `admin`, `operador` y `lector` (más soporte técnico con rol `desarrollador` aislado mediante RBAC/RLS sin credenciales ni documentos hardcodeados en el código fuente), validados tanto en la UI como en políticas **Row-Level Security (RLS)** de PostgreSQL, incluyendo aislamiento estricto de `auditoria_operaciones` vía `SECURITY DEFINER` (`es_usuario_desarrollador`) y revocación completa del rol `anon`.
- **Auditoría detallada:** Registro automático en `auditoria_operaciones` (solo lectura vía RLS para `admin`/`desarrollador`) con comparativa de cambios antes/después (incluyendo `vinculaciones`) y paginación en servidor mediante `.range(desde, hasta)` con conteo exacto.

### 👥 Directorio de Personas, Vinculación Multi-Rol y Búsqueda Avanzada
- **Clasificación flexible sin duplicar personas:** Una persona en `public.donantes` puede clasificarse como **Padrino**, **Beneficiario**, **ambos simultáneamente (`['Padrino', 'Beneficiario']`)** o mantenerse como **Sin clasificación (`[]`)** para compatibilidad total con registros heredados e importaciones previas.
- **Búsqueda, filtros combinables y paginación real en servidor:** Búsqueda insensible a tildes/mayúsculas por nombre, documento/NIT, teléfono, correo, notas y vinculación, combinable con filtros de **Vinculación**, **Tipo**, **Periodicidad** (incluyendo próximas ≤ 3 días) y **Estado** (incluyendo registros con campos faltantes), paginación real contra Supabase (`.range(desde, hasta)` + `{ count: 'exact' }` + RPCs paginadas + ordenamiento determinístico con desempate `id`), carga completa por lotes de 1.000 para analítica/KPIs, exportación Excel completa de todos los resultados filtrados y cancelación de respuestas tardías.
- **Ordenamiento independiente:** Ordenamiento dedicado (`Nombre A → Z`, `Nombre Z → A`, `Creación: más recientes`, `Creación: más antiguos`, `Actualización reciente`) y botón **Restablecer**.
- **Ficha 360°:** Visualización completa del perfil, badges de vinculación, recordatorios, métricas por mes/año e historial detallado de aportes.

### 💳 Registro de Donaciones y Filtros Combinados
- **Historial multimoneda:** Aportes en `COP`, `USD` y `EUR` con normalización contable dinámica y emisión de recibos imprimibles (`window.print()`).
- **Motor de búsqueda, filtrado, ordenamiento y paginación:** Búsqueda por donante, documento, comprobante, monto, destinación o notas; filtros combinables por **Destinación**, **Vinculación de la persona**, **Medio de pago**, **Moneda**, **Mes** y **Rango de fechas (Desde / Hasta)**; ordenamiento por fecha, mayor/menor monto normalizado o nombre del donante, con paginación de 25 registros por página, chips activos removibles y contador de resultados.

### 📋 Seguimiento Periódico y Donantes Ocasionales
- **Control por período (Mensual, Semanal, Trimestral y Anual):** Identificación de donadores que cumplieron vs. pendientes, KPIs visuales y mensajes personalizados por WhatsApp.
- **Vinculación y Destinación(es) por período:** Tanto la tabla de periódicos (*Donaron* y *No donaron*) como la de *Donantes Ocasionales* muestran la **Vinculación** de cada persona y las **Destinación(es)** correspondientes exclusivamente al período consultado (agrupando múltiples aportes por persona sin duplicar filas).
- **Exportación analítica a Excel:** Generación bajo demanda (lazy loading de SheetJS) de libro de 4 hojas (`Resumen`, `Donaron`, `Pendientes`, `Ocasionales`) incluyendo `Vinculacion` y `Destinaciones_Periodo`.

### 📊 Dashboard, Alertas, Cumpleaños, Tutoriales e Importación Segura
- **Dashboard con Chart.js 4:** KPIs dinámicos, gráficos de tendencia temporal y distribución por medios de pago con gestión de ciclo de vida (`.destroy()`).
- **Retención y Cumpleaños:** Umbrales configurables (30/60/90 días), agenda de recordatorios de donación, resumen de inicio y felicitaciones por WhatsApp.
- **Importación Excel/CSV endurecida:** Carga diferida de `xlsx` y `papaparse`, límite de 1000 filas por lote, bloqueo de envíos concurrentes, validación atómica de donantes y remapeo de IDs existentes vía documento, validación de montos positivos, monedas permitidas (`COP`, `USD`, `EUR`), fechas, longitudes máximas, neutralización anti-fórmulas y soporte opcional de columna `Vinculacion`.
- **Tutoriales Interactivos RBAC:** Guía interactiva por módulo adaptada a los permisos reales del rol autenticado.

---

## 🛠️ 3. Stack Tecnológico

- **Frontend:** Vanilla JavaScript (ES6+ modular), HTML5 semántico, Tailwind CSS v4, Chart.js 4, Font Awesome.
- **Build y Calidad:** Vite 7, ESLint (Flat Config), Vitest + `node:test`, analizador estático de dependencias (`scripts/lint.js`).
- **Procesamiento de Archivos:** SheetJS (`xlsx`) y `papaparse` con carga dinámica (`import(...)`).
- **Backend / Persistencia:** Supabase (PostgreSQL, Supabase Auth, RPCs SECURITY DEFINER, Edge Function `gestion-usuarios` con CORS restringido, compensación y conciliación de fallos parciales).

---

## 📂 4. Arquitectura y Estructura Principal

```text
FundacionCRM/
├── src/
│   ├── app/                  # eventBindings.js, lifecycle.js
│   ├── components/           # toast, modal, dbConfigModal, dbErrorScreen
│   ├── config/               # constants.js
│   ├── controllers/          # dataSync.js (Promise.all), navigation.js, session.js
│   ├── modules/              # donantes/, donaciones/, seguimiento/, dashboard/, retencion/, cumpleanos/, importacion/, destinaciones/, usuarios/, auditoria/, tutorial/
│   ├── services/             # auth.js, supabase.js, donantesService.js, donacionesService.js, recordatoriosService.js, destinacionesService.js, usuariosService.js, mockSupabaseClient.js
│   ├── state/                # store.js
│   ├── styles/               # main.css
│   └── utils/                # vinculaciones.js, filtros.js, paginacion.js, formatters.js, dates.js, validation.js, permissions.js, ui.js, supabaseErrors.js
├── supabase/
│   ├── functions/            # gestion-usuarios/index.ts
│   └── migrations/
│       ├── 20260905_esquema_base_crm.sql
│       ├── 20260906_seguridad_rbac_auditoria_y_usuarios.sql
│       ├── 20260907_funciones_rpc_crm.sql
│       ├── 20260908_endurecimiento_auth_rls_y_constraints.sql
│       ├── 20261201_vinculaciones_personas_y_filtros.sql
│       ├── 20261210_auditoria_integridad_auth_y_hardening.sql
│       ├── 20261211_estabilizacion_rls_paginacion_y_metricas.sql
│       ├── 20261212_sesiones_y_jerarquia.sql
│       └── 20261213_credenciales_administradas.sql
├── tests/
│   ├── integration/          # Pruebas de autorización, integridad y administración con Docker
│   ├── unit/                 # Pruebas node:test (migraciones, servicios, seguimiento, seguridad, rendimiento, tutorial)
│   └── vitest/               # Pruebas Vitest (arquitectura, validaciones, moneda/KPIs, paginación servidor, auth races, regresiones)
├── eslint.config.js
├── index.html
├── package.json
├── vite.config.js
├── vitest.config.js
└── vitest.integration.config.js
```

---

## 🗄️ 5. Migraciones SQL y Modelo de Datos

Las migraciones en `supabase/migrations/` deben ejecutarse en orden cronológico:
1. `20260905_esquema_base_crm.sql`: Tablas base `donantes`, `donaciones` y `recordatorios_donacion`.
2. `20260906_seguridad_rbac_auditoria_y_usuarios.sql`: Tablas `profiles`, `auditoria_operaciones`, `destinaciones`, triggers de auditoría y políticas RLS por rol.
3. `20260907_funciones_rpc_crm.sql`: RPCs `obtener_login_info`, gestión administrativa de usuarios e importación en lote.
4. `20260908_endurecimiento_auth_rls_y_constraints.sql`: Endurecimiento de RLS, revocación de `anon`, `CHECK` constraints de integridad (`monto > 0`, monedas válidas) y `NOT NULL`.
5. `20261201_vinculaciones_personas_y_filtros.sql`: Columna `vinculaciones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]` en `public.donantes`, función/trigger de normalización (`normalizar_vinculaciones_persona`), constraint `CHECK (vinculaciones <@ ARRAY['Padrino', 'Beneficiario']::TEXT[])`, índice GIN e índices de ordenamiento/consulta para Donantes y Donaciones.
6. `20261210_auditoria_integridad_auth_y_hardening.sql`: Eliminación de documentos personales hardcodeados en políticas/RPCs (basando la protección exclusivamente en `rol = 'desarrollador'`), preservación exacta de contraseñas sin `.trim()`, restricción `CHECK` de longitud en `destinaciones`, validación de longitudes en `importar_donaciones_batch`, refuerzo de privilegios en `auditoria_operaciones` e índices de rendimiento para paginación (`idx_donaciones_fecha_desc`, `idx_donantes_nombre_asc`, `idx_recordatorios_fecha_estado`).
7. `20261211_estabilizacion_rls_paginacion_y_metricas.sql`: Función `public.es_usuario_desarrollador(uuid)` (`SECURITY DEFINER`) para corregir la política `auditoria_select_admin_only` (evitando fuga de logs de `desarrollador` hacia `admin`), índices compuestos determinísticos con desempate `id` (`idx_donantes_nombre_id_asc`, `idx_donantes_created_id_desc`, `idx_donantes_updated_id_desc`, `idx_donaciones_fecha_id_desc`, `idx_donaciones_monto_id_desc`, `idx_auditoria_fecha_id_desc`) y RPCs paginadas/analíticas (`buscar_donantes_paginados`, `buscar_donaciones_paginadas`, `obtener_resumen_dashboard_crm`).
8. `20261212_sesiones_y_jerarquia.sql` exige un perfil autorizado y una sesión válida, registra los cambios de rol y estado y coordina solicitudes administrativas. Aplicarla antes de actualizar Edge. Revisar [aislamiento y sesiones](docs/fase-03.md) y [seguridad y privacidad](docs/bloque-b.md).
9. `20261213_credenciales_administradas.sql` actualiza las RPC de alta y restablecimiento. Se conservan las cuentas existentes. Las nuevas contraseñas requieren 8 caracteres como mínimo y hasta 72 bytes UTF-8 por bcrypt. Usar frases únicas de 15 caracteres o más cuando sea posible. Alinear la configuración de Auth antes de entregar.

---

## ⚙️ 6. Comandos de Desarrollo, Pruebas y Calidad

Usa **Node.js 22 (22.13 o posterior dentro de la rama 22)** y **npm 10 u 11**. El mínimo de Node corresponde a ESLint 10. Con nvm, ejecuta `nvm install` y `nvm use` desde la raíz. En Codex o en un entorno sin nvm, selecciona un binario compatible y confirma con `node --version` y `npm --version`. Para una instalación limpia como la de CI, usa `npm ci --ignore-scripts` con el `package-lock.json` versionado.

```bash
node scripts/check-repository.js  # Orígenes, integridad y firmas de secretos
npm ci --ignore-scripts           # Instalación usada en CI
python3 scripts/test_validate_managed_staging.py  # Solo simulaciones HTTP y orden SQL
npm run dev               # Servidor de desarrollo (puerto 3000)
npm run lint              # ESLint Flat Config + validación de sintaxis y ciclos ESM
npm test                  # Suites unitarias y Vitest (excluye tests/integration)
npm run test:vitest       # Ejecutar únicamente suites unitarias Vitest
node tests/integration/local/run.js  # Inicia el entorno efímero y ejecuta npm run test:integration
npm run build             # Compilación de producción (dist/)
npm audit --json          # Avisos conocidos del registro npm
```


GitHub Actions lee la versión de Node desde `.nvmrc`. Para un futuro despliegue autorizado en Vercel, verifica que el proyecto use Node.js 22.x. La instalación del repositorio se define en `vercel.json` mediante `npm ci`.

La Edge Function se comprueba por separado con Deno 2.5.6. Los comandos, la línea base, la preparación de Supabase de pruebas y el plan de recuperación están en la [guía técnica de Fase 2](docs/fase-02.md).

---

## 🌐 7. Variables de Entorno e Integración RLS

Para el frontend, configurar `.env` a partir de `.env.example`. Para integración usar [la guía de Fase 3](docs/fase-03.md) y el orquestador local desde la raíz. El orquestador genera las variables de prueba por ejecución y omite los archivos de entorno.

| Variable | Descripción |
| :--- | :--- |
| `VITE_SUPABASE_URL` | URL base del proyecto en Supabase (obligatoria en producción). |
| `VITE_SUPABASE_ANON_KEY` | Clave pública (`anon`) para el cliente Supabase (jamás usar `service_role` ni `sb_secret_`). |
| `VITE_ENABLE_MOCK` | Habilita el cliente local demostrativo (`true`/`false`); en producción permanece deshabilitado por defecto salvo opt-in explícito. |
| `TEST_SUPABASE_URL` / `TEST_SUPABASE_ANON_KEY` | Origen de loopback y clave pública temporal. |
| `TEST_ADMIN_*`, `TEST_OPERADOR_*`, `TEST_LECTOR_*`, `TEST_INACTIVO_*`, `TEST_DESARROLLADOR_*` | Cuentas sintéticas temporales. El proceso de pruebas recibe los pares `_EMAIL` y `_PASSWORD` en memoria. |

---

## 8. Cambios y entrega

El repositorio es público. No incluir credenciales, expedientes, capturas reales ni volcados. Consultar [cómo contribuir](CONTRIBUTING.md) y [cómo informar una incidencia de seguridad](SECURITY.md). La visibilidad del código no otorga permiso para redistribuirlo.

La [matriz](docs/calidad.md) reúne los hallazgos, sus pruebas y los pendientes. El [modelo de amenazas](docs/bloque-b.md), la [guía de entrega](docs/entrega-v1.md), la [validación administrada](docs/validacion-staging-pr5.md) y los [borradores de privacidad](docs/privacidad-borradores.md) separan los controles locales de las decisiones institucionales.
