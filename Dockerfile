FROM python:3.13-slim-trixie AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MEDIARELAY_HOST=0.0.0.0
RUN groupadd --gid 10001 mediarelay && useradd --uid 10001 --gid 10001 --no-create-home mediarelay
WORKDIR /app
COPY pyproject.toml ./
COPY mediarelay ./mediarelay
LABEL org.opencontainers.image.title="MediaRelay Server" \
      org.opencontainers.image.description="Distributed media delivery"

FROM base AS server
RUN pip install --no-cache-dir .
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["mediarelay"]
CMD ["server"]

FROM base AS test
COPY tests ./tests
RUN pip install --no-cache-dir '.[dev]'
CMD ["pytest", "-q"]

FROM server AS runtime
