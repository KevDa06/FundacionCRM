# Cambios en FundaciónCRM

Usa una rama desde `main` actualizado. Trabaja con datos sintéticos. Para vulnerabilidades sigue [SECURITY.md](SECURITY.md). La publicación del repositorio no modifica los derechos sobre código, marca o recursos gráficos.

- Describe el problema y el riesgo. Sigue [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/) para nombrar commits, por ejemplo `fix(auth): bloquear la interfaz al cerrar sesión`.
- Sigue los [comandos del README](README.md). Usa npm y Node 22. Para dependencias comprueba necesidad, registro, licencias, SHA-512 y diferencias de lockfiles. No edites migraciones aplicadas. Añade una versión SQL y actualiza el inventario, el catálogo y el SHA revisado de staging.
- Añade una prueba que reproduzca el defecto. Para interfaz ejecuta la [prueba de navegador](docs/interfaz.md). Para permisos, SQL o Edge ejecuta la [integración aislada](docs/fase-03.md). Informa cualquier verificación pendiente.
- Para una publicación autorizada, usa [SemVer 2.0.0](https://semver.org/) sobre los contratos de la entrega, incluidas RPC, configuración y formatos de intercambio. Incrementa mayor por incompatibilidad, menor por ampliación compatible y parche por corrección compatible. Documenta requisitos de actualización y restricciones nuevas en las notas de versión, agrupadas según [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/). Vincula SHA, PR y [recuperación](docs/entrega-v1.md). No etiquetes hasta la aceptación.
