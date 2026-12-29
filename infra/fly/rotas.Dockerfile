# Valhalla para a Fly (ADR 0013): imagem oficial com os tiles de MG dentro.
# Contexto: data/processed/valhalla (gerado por pnpm rotas:preparar).
FROM ghcr.io/valhalla/valhalla-scripted:3.9.1
COPY valhalla_tiles.tar admins.sqlite default_speeds.json /custom_files/
# Elevação SRTM em .hgt.gz (~1 GB): /height e a declividade da caminhabilidade (ADR 0014).
COPY elevation_data /custom_files/elevation_data
# A configuração fica pronta na imagem e o serviço sobe direto, sem o docker-entrypoint.sh oficial: ele roda
# chmod em todo /custom_files a cada boot e, no disco efêmero da Fly, isso copia os ~2 GB de tiles antes de abrir
# a porta (2 min 11 s medidos). O proxy da Fly desiste em ~8 s e a API em 10–15 s: toda rota dava 503.
RUN valhalla_build_config \
      --mjolnir-tile-extract /custom_files/valhalla_tiles.tar \
      --mjolnir-tile-dir /custom_files/valhalla_tiles \
      --mjolnir-admin /custom_files/admins.sqlite \
      --mjolnir-default-speeds-config /custom_files/default_speeds.json \
      --additional-data-elevation /custom_files/elevation_data \
      > /custom_files/valhalla.json
EXPOSE 8002
ENTRYPOINT ["valhalla_service", "/custom_files/valhalla.json"]
# Threads do servidor (a máquina da Fly tem 1 vCPU compartilhada).
CMD ["2"]
