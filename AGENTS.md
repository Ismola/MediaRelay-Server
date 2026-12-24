# MediaRelay Server

Keep Server as the control plane and media transfers on Edge. Do not store media, persist readback payloads, or commit credentials. Keep the versioned device contract compatible with deployed Edge versions. Test owner boundaries, migrations, revocation, queued configuration and reconnect behavior. Run `ruff check .`, `ruff format --check .`, `node --check mediarelay/static/app.js` and `python -m pytest` with `MEDIARELAY_TEST_DB` pointing to an isolated PostgreSQL database.
