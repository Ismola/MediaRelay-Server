# MediaRelay Server

*Distributed media delivery*

Panel para vincular, supervisar y configurar varios dispositivos [MediaRelay Edge](https://github.com/Ismola/MediaRelay-Edge). Una misma cuenta puede gestionar varias Raspberry Pi. Los cambios se guardan aunque una Pi esté desconectada y se aplican cuando vuelve a comunicarse.

Server guarda configuración, estado, permisos y auditoría en PostgreSQL. Las fotos y los vídeos viajan directamente de Edge a sus destinos. La exploración opcional consulta los destinos de lectura en el momento de la solicitud.

## Despliegue

1. Provisiona una base PostgreSQL y un rol exclusivo para Server.
2. En un archivo de entorno privado configura `MEDIARELAY_DATABASE_URL` con las credenciales de ese rol. Si quieres crear cuentas desde la web, configura `MEDIARELAY_REGISTRATION=invite` y `MEDIARELAY_INVITE` con una invitación privada.
3. Ejecuta `docker compose --env-file /ruta/privada/server.env -f deploy/docker/server.compose.yml up -d`. Compose ejecuta primero la migración.
4. Configura un proxy HTTPS delante del puerto local. Conserva las conexiones WebSocket y envía las peticiones a Server. En Kubernetes utiliza [los manifiestos de referencia](deploy/kubernetes/README.md).
5. Crea tu cuenta en la web. En cada dispositivo busca **Vinculación**, introduce la URL HTTPS de Server y genera un código. Autoriza ese código en **Añadir Raspberry Pi**.

Consulta la [API](API.md), el [modelo de seguridad](SECURITY.md) la [arquitectura](ARCHITECTURE.md) y las [pruebas](TESTING.md).
