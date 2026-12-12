# Seguridad de FundaciónCRM

## Comunicación privada

No publiques vulnerabilidades, datos personales, credenciales ni capturas en issues o PR. Si GitHub muestra **Security → Report a vulnerability**, usa ese canal privado. Si no está disponible, solicita al propietario o a la fundación un canal institucional verificado antes de compartir detalles. El canal alternativo y los tiempos de respuesta quedan por definir.

Incluye versión o SHA, componente, impacto, entorno de prueba y evidencia mínima reproducible con datos sintéticos. Evita adjuntar archivos de usuarios, tokens, cadenas de conexión y respuestas internas. No pruebes contra sistemas administrados sin autorización.

## Respuesta

1. Mantenimiento registra el incidente en privado, clasifica el impacto según la [matriz](docs/calidad.md) y alerta a la fundación si pueden estar afectados titulares.
2. Operación autorizada contiene el acceso, revoca o rota credenciales expuestas y conserva evidencia mínima bajo acceso restringido. Quitar un secreto del árbol actual no lo elimina del historial. Coordinar cualquier saneamiento con los propietarios de copias y ramas.
3. Desarrollo reproduce en aislamiento, corrige, añade una regresión y revisa la entrega y la reversión. Limitar los detalles públicos hasta la contención.
4. La fundación evalúa con asesoría jurídica las comunicaciones a titulares, proveedores y SIC, registra decisiones y verifica la recuperación. Revisar causas y controles después del cierre.

Consultar el [modelo de amenazas](docs/bloque-b.md) y el [procedimiento operativo](docs/entrega-v1.md). No se presume soporte contractual para versiones históricas.
