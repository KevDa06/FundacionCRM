# FundaciónCRM — Sistema Integral de Gestión de Donantes, Personas y Donaciones

> **Plataforma web (SPA) para la administración centralizada de donantes y beneficiarios, trazabilidad de aportes financieros multimoneda, seguimiento periódico, prevención de deserción y control de acceso basado en roles (RBAC/RLS).**

---

## 📌 1. Descripción del Proyecto

**FundaciónCRM** es una aplicación modular construida con JavaScript ES6+, Vite 7, Tailwind CSS v4 y PostgreSQL/Supabase. Permite administrar en una única base de datos relacional el directorio de personas vinculadas (Padrinos, Beneficiarios, ambos roles simultáneamente o registros sin clasificación), registrar aportes en COP/USD/EUR, auditar operaciones, controlar el cumplimiento periódico y ejecutar importaciones/exportaciones masivas seguras.

---

## 🚀 2. Características Principales

### 🔐 Autenticación Individual y RBAC + RLS
- **Cuenta individual por usuario:** Cada integrante inicia sesión con su documento y contraseña individual contra **Supabase Auth**, recibiendo su propio `auth.uid()` y JWT.
- **Control de acceso por roles:** Roles `admin`, `operador` y `lector` (más soporte interno de administración técnica), validados tanto en la UI como en políticas **Row-Level Security (RLS)** de PostgreSQL y con revocación completa del rol `anon`.
- **Auditoría detallada:** Registro automático en `auditoria_operaciones` con comparativa de cambios antes/después (incluyendo `vinculaciones`).

### 👥 Directorio de Personas, Vinculación Multi-Rol y Búsqueda Avanzada
- **Clasificación flexible sin duplicar personas:** Una persona en `public.donantes` puede clasificarse como **Padrino**, **Beneficiario**, **ambos simultáneamente (`['Padrino', 'Beneficiario']`)** o mantenerse como **Sin clasificación (`[]`)** para compatibilidad total con registros heredados e importaciones previas.
- **Búsqueda y filtros combinables:** Búsqueda insensible a tildes/mayúsculas por nombre, documento/NIT, teléfono, correo, notas y vinculación, combinable con filtros de **Vinculación**, **Tipo**, **Periodicidad** (incluyendo próximas ≤ 3 días) y **Estado** (incluyendo registros con campos faltantes).
- **Ordenamiento independiente y chips activos:** Ordenamiento dedicado (`Nombre A → Z`, `Nombre Z → A`, `Creación: más recientes`, `Creación: más antiguos`, `Actualización reciente`), contador de resultados, chips removibles (`×`) y botón **Restablecer**.
- **Ficha 360°:** Visualización completa del perfil, badges de vinculación, recordatorios, métricas por mes/año e historial detallado de aportes.

### 💳 Registro de Donaciones y Filtros Combinados
- **Historial multimoneda:** Aportes en `COP`, `USD` y `EUR` con normalización contable dinámica y emisión de recibos imprimibles (`window.print()`).
- **Motor de búsqueda, filtrado y ordenamiento:** Búsqueda por donante, documento, comprobante, monto, destinación o notas; filtros combinables por **Destinación** (incluyendo incompletas), **Vinculación de la persona**, **Medio de pago**, **Moneda**, **Mes** y **Rango de fechas (Desde / Hasta)**; ordenamiento por fecha, mayor/menor monto normalizado o nombre del donante, con chips activos removibles y contador de resultados.

### 📋 Seguimiento Periódico y Donantes Ocasionales
- **Control por período (Mensual, Semanal, Trimestral y Anual):** Identificación de donadores que cumplieron vs. pendientes, KPIs visuales y mensajes personalizados por WhatsApp.
- **Vinculación y Destinación(es) por período:** Tanto la tabla de periódicos (*Donaron* y *No donaron*) como la de *Donantes Ocasionales* muestran la **Vinculación** de cada persona y las **Destinación(es)** correspondientes exclusivamente al período consultado (agrupando múltiples aportes por persona sin duplicar filas).
- **Exportación analítica a Excel:** Generación bajo demanda (lazy loading de SheetJS) de libro de 4 hojas (`Resumen`, `Donaron`, `Pendientes`, `Ocasionales`) incluyendo `Vinculacion` y `Destinaciones_Periodo`.

### 📊 Dashboard, Alertas, Cumpleaños, Tutoriales e Importación Segura
- **Dashboard con Chart.js 4:** KPIs dinámicos, gráficos de tendencia temporal y distribución por medios de pago con gestión de ciclo de vida (`.destroy()`).
- **Retención y Cumpleaños:** Umbrales configurables (30/60/90 días), agenda de recordatorios de donación y felicitaciones por WhatsApp.
- **Importación Excel/CSV endurecida:** Carga diferida de `xlsx` y `papaparse`, límite de filas por lote, validación de montos positivos, monedas permitidas (`COP`, `USD`, `EUR`), fechas, longitudes máximas, neutralización anti-fórmulas y soporte opcional de columna `Vinculacion`.
- **Tutoriales Interactivos RBAC:** Guía interactiva por módulo adaptada a los permisos reales del rol autenticado.

---

## 🛠️ 3. Stack Tecnológico

- **Frontend:** Vanilla JavaScript (ES6+ modular), HTML5 semántico, Tailwind CSS v4, Chart.js 4, Font Awesome.
- **Build y Calidad:** Vite 7, ESLint (Flat Config), Vitest + `node:test`, analizador estático de dependencias (`scripts/lint.js`).
- **Procesamiento de Archivos:** SheetJS (`xlsx`) y `papaparse` con carga dinámica (`import(...)`).
- **Backend / Persistencia:** Supabase (PostgreSQL, Supabase Auth, RPCs SECURITY DEFINER, Edge Function `gestion-usuarios` con CORS restringido).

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
│   ├── services/             # auth.js, donantesService.js, donacionesService.js, recordatoriosService.js, destinacionesService.js, usuariosService.js, mockSupabaseClient.js
│   ├── state/                # store.js
│   ├── styles/               # main.css
│   └── utils/                # vinculaciones.js, filtros.js, formatters.js, dates.js, validation.js, permissions.js, ui.js, supabaseErrors.js
├── supabase/
│   ├── functions/            # gestion-usuarios/index.ts
│   └── migrations/
│       ├── 20260905_esquema_base_crm.sql
│       ├── 20260906_seguridad_rbac_auditoria_y_usuarios.sql
│       ├── 20260907_funciones_rpc_crm.sql
│       ├── 20260908_endurecimiento_auth_rls_y_constraints.sql
│       └── 20261201_vinculaciones_personas_y_filtros.sql
├── tests/
│   ├── unit/                 # Pruebas node:test (migraciones, servicios, seguimiento, seguridad, rendimiento, tutorial)
│   └── vitest/               # Pruebas Vitest (arquitectura, validaciones, moneda/KPIs, importaciones, filtros/vinculaciones)
├── eslint.config.js
├── index.html
├── package.json
└── vite.config.js
```

---

## 🗄️ 5. Migraciones SQL y Modelo de Datos

Las migraciones en `supabase/migrations/` deben ejecutarse en orden cronológico:
1. `20260905_esquema_base_crm.sql`: Tablas base `donantes`, `donaciones` y `recordatorios_donacion`.
2. `20260906_seguridad_rbac_auditoria_y_usuarios.sql`: Tablas `profiles`, `auditoria_operaciones`, `destinaciones`, triggers de auditoría y políticas RLS por rol.
3. `20260907_funciones_rpc_crm.sql`: RPCs `obtener_login_info`, gestión administrativa de usuarios e importación en lote.
4. `20260908_endurecimiento_auth_rls_y_constraints.sql`: Endurecimiento de RLS, revocación de `anon`, `CHECK` constraints de integridad (`monto > 0`, monedas válidas) y `NOT NULL`.
5. `20261201_vinculaciones_personas_y_filtros.sql`: Columna `vinculaciones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]` en `public.donantes`, función/trigger de normalización (`normalizar_vinculaciones_persona`), constraint `CHECK (vinculaciones <@ ARRAY['Padrino', 'Beneficiario']::TEXT[])`, índice GIN e índices de ordenamiento/consulta para Donantes y Donaciones.

---

## ⚙️ 6. Comandos de Desarrollo, Pruebas y Calidad

```bash
npm install         # Instalar dependencias
npm run dev         # Servidor de desarrollo (puerto 3000)
npm run lint        # ESLint Flat Config + validación de sintaxis y ciclos ESM
npm test            # Suite completa (Vitest + node:test)
npm run build       # Compilación de producción (dist/)
```

---

## 🌐 7. Variables de Entorno

Configurar `.env` a partir de `.env.example`:

| Variable | Descripción |
| :--- | :--- |
| `VITE_SUPABASE_URL` | URL base del proyecto en Supabase. |
| `VITE_SUPABASE_ANON_KEY` | Clave pública (`anon`) para el cliente Supabase. |
| `VITE_ENABLE_MOCK` | Habilita el cliente local demostrativo en desarrollo (`true`/`false`). |
