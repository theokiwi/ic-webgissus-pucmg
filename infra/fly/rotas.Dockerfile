# Valhalla para a Fly (ADR 0013): imagem oficial com os tiles de MG dentro.
# Contexto: data/processed/valhalla (gerado por pnpm rotas:preparar). O entrypoint da imagem
# encontra valhalla_tiles.tar em /custom_files e, com use_tiles_ignore_pbf, só serve os tiles.
FROM ghcr.io/valhalla/valhalla-scripted:3.9.1
COPY valhalla_tiles.tar admins.sqlite default_speeds.json /custom_files/
# Elevação SRTM em .hgt.gz (~1 GB): /height e a declividade da caminhabilidade (ADR 0014). O script da imagem
# sempre aponta additional_data.elevation para /custom_files/elevation_data.
COPY elevation_data /custom_files/elevation_data
EXPOSE 8002
