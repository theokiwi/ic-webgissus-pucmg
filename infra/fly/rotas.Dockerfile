# Valhalla para a Fly (ADR 0013): imagem oficial com os tiles de MG dentro.
# Contexto: data/processed/valhalla (gerado por pnpm rotas:preparar). O entrypoint da imagem
# encontra valhalla_tiles.tar em /custom_files e, com use_tiles_ignore_pbf, só serve os tiles.
FROM ghcr.io/valhalla/valhalla-scripted:3.9.1
COPY valhalla_tiles.tar admins.sqlite default_speeds.json /custom_files/
EXPOSE 8002
