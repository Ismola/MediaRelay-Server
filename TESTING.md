# Pruebas de Server

Instala `.[dev]` en un entorno Python. Configura `MEDIARELAY_TEST_DB` con la URL de una base PostgreSQL dedicada a pruebas y ejecuta `python -m pytest`. La suite aplica las migraciones a esa base y crea cuentas y dispositivos de prueba. GitHub Actions provisiona PostgreSQL 17 como servicio desechable.

Ejecuta `ruff check .`, `ruff format --check .` y `node --check mediarelay/static/app.js` para comprobar los cambios antes de publicarlos.

## Validación de 0.2.0

La suite verifica la vinculación de varios dispositivos a una cuenta, la persistencia tras cerrar sesión, el aislamiento de cuentas, la revocación, las revisiones de configuración, la telemetría y la compatibilidad con dispositivos anteriores. El despliegue de referencia se comprobó en K3s con Argo CD, PostgreSQL compartido y acceso HTTPS.

En la prueba de aceptación por HTTPS, una cuenta conservó dos dispositivos tras cerrar sesión y volver a entrar. En la vista móvil se observaron una Pi desconectada y un segundo dispositivo con transferencias simuladas. El panel guardó una cuota nueva para la Pi desconectada. Al reanudar su contenedor, Edge aplicó el cambio y Server dejó de mostrarlo como pendiente tras recibir la revisión efectiva.

## Validación de Server 0.3.1

- Probé el acceso, la creación de cuenta y las pestañas de dispositivos en navegador móvil y escritorio. Verifiqué el acceso de la cuenta existente al panel en producción.
- Una instancia de Edge de prueba, ejecutándose en la Raspberry Pi, recuperó el destino, su regla de envío y la cuota que se guardaron mientras estaba desconectada. Comprobé que se envió un archivo de prueba y que la vista de Server ocultó la clave del destino.
- La prueba de integración verifica el aislamiento entre cuentas, el cifrado del cambio pendiente y la retirada del contenido cifrado al recibir la confirmación de Edge.
