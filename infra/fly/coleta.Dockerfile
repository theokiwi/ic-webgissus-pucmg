# Coleta diária do mapa de sentimentos na Fly (ADR 0012 e 0013). Contexto: raiz do repositório,
# com infra/fly/coleta.Dockerfile.dockerignore. Roda como máquina agendada (infra/fly/deploy.sh coleta).
FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /repo
COPY pipelines/requirements.txt /tmp/requirements.txt
RUN pip install -r /tmp/requirements.txt \
 && useradd --create-home coleta \
 && mkdir -p data/raw/lexicos && chown -R coleta data
COPY pipelines pipelines
COPY packages/domain packages/domain
COPY infra/db infra/db
COPY infra/fly/coleta-entrada.sh /usr/local/bin/coleta-entrada
USER coleta
CMD ["coleta-entrada"]
