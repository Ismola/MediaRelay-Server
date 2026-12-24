# MediaRelay Server en Kubernetes

Los manifiestos sirven como base de una sobrecapa propia. Usa un PostgreSQL existente con una base y rol exclusivos y provisiona en la misma namespace el Secret `mediarelay-db` con `MEDIARELAY_DATABASE_URL`. El Secret opcional `mediarelay-app` puede configurar una invitación privada de registro y un token para métricas.

Fija el mismo digest de imagen en el Job de migración y el Deployment. Con Argo CD, añade un hook de migración `PreSync` en la sobrecapa y asegúrate de aprovisionar los Secrets antes de ejecutar el Job. En un clúster sin Argo CD, aplica primero el Job renderizado por tu sobrecapa, espera a `kubectl wait --for=condition=complete job/mediarelay-migrate` en esa namespace y aplica después el Deployment y el Service. En actualizaciones, crea un Job nuevo para la imagen nueva.

Configura el hostname y TLS en un Gateway o Ingress que permita conexiones WebSocket de larga duración. Usa `/readyz` para comprobar el acceso a PostgreSQL y el estado de las migraciones. Server conserva su estado en PostgreSQL y no requiere un volumen multimedia.
