# FundaciónCRM

FundaciónCRM es la aplicación web de la Fundación Tiempo de Paz para gestionar personas, donaciones y compromisos de aporte. Centraliza el directorio de padrinos, beneficiarios y otras personas vinculadas, el historial de donaciones y el seguimiento operativo.

- Directorio con vínculos múltiples, búsqueda, filtros, fichas y exportación.
- Registro de aportes en COP, USD y EUR, destinaciones y recibos imprimibles.
- Tablero de indicadores de aportes y nuevos donantes, seguimiento por período, recordatorios, alertas y cumpleaños.
- Asistente Excel o CSV para altas, donaciones y actualizaciones controladas, con plantillas 2.0 y conciliación de reintentos.
- Historial individual por filtros e informes configurables en Excel y CSV.
- Cuentas individuales, control de acceso por rol, vigilancia de sesiones, administración de usuarios y auditoría de operaciones.

El frontend usa JavaScript modular, Vite, Tailwind CSS, Chart.js, SheetJS y Papa Parse. Supabase aporta PostgreSQL, Supabase Auth, políticas de seguridad por fila (RLS), funciones RPC y la Edge Function `gestion-usuarios`. Vercel sirve el frontend estático.

## Instalación local

Requiere Node.js 22 (desde 22.13) y npm 10 u 11. Si usas nvm, ejecuta `nvm install` y `nvm use` desde la raíz. npm usa el lockfile versionado `package-lock.json`.

```sh
git clone https://github.com/KevDa06/FundacionCRM.git
cd FundacionCRM
npm ci --ignore-scripts --no-audit
cp .env.example .env
npm run dev
```

Abre `http://localhost:3000`. Para conectarte a Supabase usa un proyecto de desarrollo autorizado. Para una demostración local con datos ficticios, deja vacías la URL y la clave y establece `VITE_ENABLE_MOCK=true` en `.env`.

| Variable del frontend | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | URL pública del proyecto Supabase. |
| `VITE_SUPABASE_ANON_KEY` | Clave pública `anon` o `publishable`. Mantén las claves administrativas y de servidor fuera de las variables `VITE_*`. |
| `VITE_ENABLE_MOCK` | Usa `true` para la demostración local. Usa `false` o déjala sin definir en el despliegue institucional. |

Usa la plantilla [`.env.example`](.env.example) para consultar los nombres. El orquestador de integración genera las variables `TEST_*` y las cuentas sintéticas en cada ejecución.

## Comandos y pruebas

| Comando | Uso |
| --- | --- |
| `npm run dev` | Inicia Vite en el puerto 3000. |
| `npm run lint` | Ejecuta ESLint y verifica sintaxis, importaciones locales y ciclos. |
| `npm test` | Ejecuta las suites unitarias de Vitest y Node. |
| `npm run test:vitest` / `npm run test:watch` | Ejecuta solo Vitest una vez o en modo interactivo, respectivamente. |
| `npm run build` / `npm run preview` | Genera `dist/` o sirve la compilación para revisión local. |
| `node scripts/check-repository.js` | Verifica orígenes e integridad del lockfile y busca firmas de secretos en archivos versionados. |
| `npm audit --audit-level=high` | Consulta los avisos de seguridad del registro npm. |
| `python3 scripts/test_validate_managed_staging.py` | Prueba el cliente de staging con simulaciones locales. |

**Integración y RLS.** Con Deno 2.5.6, Docker local y Compose v2, ejecuta `node tests/integration/local/run.js`. Levanta PostgreSQL, Auth, PostgREST y Edge en un entorno desechable, aplica las migraciones, ejecuta las suites y retira el entorno. El orquestador invoca `npm run test:integration`. `npm run test:rls` usa la misma configuración y también requiere el entorno preparado. Sigue la [guía de integración](docs/fase-03.md#repetir-el-ensayo).

**Edge Function.** Ejecuta ambos comandos con Deno 2.5.6 desde la raíz.

```sh
deno lint supabase/functions/gestion-usuarios/index.ts
deno check --frozen --lock=supabase/functions/deno.lock supabase/functions/gestion-usuarios/index.ts
```

**Navegador.** Las pruebas requieren Python, Playwright y Chromium. Consulta el [recorrido funcional con datos ficticios](docs/interfaz.md#reproducción-local) y el [ensayo de revocación con el entorno desechable](docs/fase-03.md#revocación-en-el-navegador).

## Estructura

| Ruta | Contenido |
| --- | --- |
| [`src/`](src/) | Aplicación, módulos, servicios, estado y estilos. |
| [`public/`](public/) | Recursos estáticos servidos por Vite y Vercel. |
| [`supabase/`](supabase/) | Migraciones SQL en orden cronológico y Edge Function. |
| [`tests/`](tests/) | Pruebas unitarias, integración local y navegador. |
| [`scripts/`](scripts/) | Validación del repositorio, análisis estático y utilidades de staging. |
| [`.github/`](.github/) | Workflows de GitHub Actions y plantillas. |
| [`docs/`](docs/) | Guías, decisiones y evidencia técnica. |

`index.html` es la entrada de Vite. La raíz contiene también la configuración de npm, Node, Vite, Vitest, ESLint y Vercel.

## Despliegue

Vercel instala con `npm ci` según [`vercel.json`](vercel.json). Usa Node.js 22, configura las variables públicas del frontend en Vercel y compila con `npm run build`. Si una versión requiere cambios de backend, el orden de promoción es migraciones, Edge Function y frontend. Consulta las verificaciones previas y el procedimiento de reversión en la [guía de operación y recuperación](docs/entrega-v1.md#publicación-y-reversión).

GitHub Actions valida los PR contra `main`, los cambios integrados y las ejecuciones manuales. La [validación administrada de staging](docs/validacion-staging-pr5.md) tiene su propio workflow manual y requiere un entorno vacío autorizado.

## Documentación técnica y operativa

| Documento | Alcance |
| --- | --- |
| [Registro, historial, importación y exportación](docs/ampliacion-funcional.md) | Guía funcional, plantillas 2.0, permisos y publicación. |
| [Operación, entrega y recuperación](docs/entrega-v1.md) | Arquitectura, soporte, respaldo, restauración y publicación. |
| [Integración y sesiones](docs/fase-03.md) | Ejecución aislada, RLS, administración de usuarios y revocación en el navegador. |
| [Calidad y riesgos](docs/calidad.md) | Matriz de controles, evidencia y decisiones institucionales pendientes. |
| [Seguridad](SECURITY.md) y [modelo de amenazas](docs/bloque-b.md) | Comunicación privada, respuesta e inventario técnico de datos. |
| [Privacidad](docs/privacidad-borradores.md) | Borradores y decisiones que requieren aprobación institucional. |
| [Interfaz y accesibilidad](docs/interfaz.md) | Decisiones visuales, capturas y reproducción de pruebas. |
| [Evidencia histórica de Fase 2](docs/fase-02.md) y [estabilización](docs/estabilizacion-historica.md) | Líneas base, decisiones y verificaciones de versiones anteriores. |
| [Contribución](CONTRIBUTING.md) | Flujo de cambios y criterios de entrega. |

La aceptación institucional, la aprobación de los procedimientos de privacidad y el ensayo de recuperación operativa siguen sujetos a revisión. La restauración SQL local cubre datos sintéticos. Los controles de acceso del CRM no gestionan las copias ya descargadas. El repositorio es público y los ejemplos y evidencias deben usar datos ficticios.
