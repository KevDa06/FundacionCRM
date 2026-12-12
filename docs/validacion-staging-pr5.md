# Validación de Supabase administrado para el PR #5

Este workflow manual corre desde `main` después de integrar el PR de infraestructura. Lee únicamente las ocho migraciones del SHA `a59308288cd3e3d0ae78ffa8addb595b689b5bc8` del PR #5. La suite local conserva su protección de loopback. La ejecución administrada repite sus comprobaciones relevantes de RLS y sesiones con una cuenta sintética y un donante de prueba.

## Configuración y ejecución

1. En GitHub, limita el entorno `staging` a la rama seleccionada **main** y configura un revisor requerido si el plan lo permite. Protege `main` y revisa el workflow y el script antes de integrarlos. El filtro de rama en YAML complementa la protección del entorno. La protección de GitHub es la que impide que un workflow modificado en otra rama reciba los secretos. Este job recibe los secretos solo durante el último paso. No usa dependencias npm ni instala código de terceros en ese paso.
2. Configura las variables `CRM_STAGING_PROJECT_REF` y `CRM_STAGING_PUBLISHABLE_KEY`. Configura los secretos `CRM_STAGING_DB_URL` y `CRM_STAGING_AUTH_ADMIN_KEY`. Usa la URI del **Session pooler** de staging en el puerto 5432, con el usuario de migración terminado en `.melrahhahsyvbgsxdgog`. El cliente fuerza `verify-full` con los certificados del runner. Si falla la cadena de confianza, verifica el certificado oficial del proveedor antes de cambiar la configuración.
3. Controla la promoción de Vercel antes de integrar incluso este PR de infraestructura si Vercel sigue a `main`. En GitHub Actions, abre **Validate managed staging**, selecciona **Run workflow** sobre `main` y confirma la referencia `melrahhahsyvbgsxdgog`. Mantén el proyecto dedicado a esta prueba y evita cambios concurrentes desde el panel. El job rechaza tablas de la aplicación, usuarios, objetos de almacenamiento o un historial de migraciones preexistente.

## Recuperación

Si el job falla antes de escribir, corrige el acceso y vuelve a ejecutarlo. Si alguna migración o preparación llegó a escribir, conserva el log sanitizado y revisa el estado desde el panel de staging. La reejecución aborta ante cualquier estado parcial. Para repetir la prueba de sesión anterior a la octava migración es necesario dejar vacío **ese mismo** proyecto de staging mediante un procedimiento de limpieza autorizado, o revisar el workflow para autorizar explícitamente otra referencia de pruebas. El workflow no limpia datos, no ejecuta un reset remoto y no reintenta migraciones parcialmente aplicadas.

## Edge Function y publicación

Este workflow comprueba Auth, PostgREST, RLS y los permisos PostgreSQL administrados. La Edge Runtime y el gateway requieren una comprobación separada en staging con `gestion-usuarios` del mismo SHA. Para esa comprobación, una persona con permisos sobre el proyecto puede instalar la función en staging desde Supabase. El workflow no necesita un token de la API de gestión. Automatizar ese paso requeriría una identidad autorizada para desplegar funciones y restringida a staging. Los clientes de prueba usarían la clave pública y JWT de usuarios sintéticos. Revisar los orígenes permitidos por `ALLOWED_ORIGINS` y las claves que proporciona el runtime.

El orden de entrega del producto es migración, Edge Function y frontend. Mantén la promoción del frontend en manual hasta comprobar el backend y verificar login y autorización desde el origen previsto.
