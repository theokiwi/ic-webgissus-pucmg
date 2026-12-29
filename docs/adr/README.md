# Architecture Decision Records

Uma decisão por arquivo: contexto, decisão, consequências. Decisão nova que contradiz uma antiga → novo ADR que marca o antigo como "Substituído por NNNN".

| # | Decisão | Status |
|---|---|---|
| [0001](0001-stack-e-monorepo.md) | Stack, monorepo e distribuição como PWA | Aceito |
| [0002](0002-pipelines-python-docker.md) | ETL em Python, em lote mensal, dentro de Docker | Aceito |
| [0003](0003-universo-de-estabelecimentos.md) | Universo: ativos + SUS + visitáveis; agrupamento por categoria | Aceito (lista de tipos parcial) |
| [0004](0004-recorte-regional.md) | Recorte regional pelas regiões de saúde (DATASUS/SES-MG) | Navegação substituída por 0008 (fonte continua) |
| [0005](0005-roteamento-valhalla.md) | Roteamento com Valhalla auto-hospedado e recorte OSM de MG | Aceito |
| [0006](0006-deploy.md) | Deploy com Docker Compose + Caddy; front e API na mesma origem | Substituído por 0007 (válido para VPS) |
| [0007](0007-deploy-vercel-neon.md) | Deploy gratuito: Vercel (site + API) e Neon (PostGIS), sem rotas desenhadas | Substituído por 0013 |
| [0008](0008-busca-por-lugar.md) | Busca por município, bairro ou endereço (Photon/OSM); regiões de saúde em filtro avançado | Aceito |
| [0009](0009-divulgacao-acessos-e-selo.md) | Links de divulgação por canal, contagem anônima de acessos e selo de transparência | Aceito |
| [0010](0010-pesquisa-por-tipo-e-criterio.md) | Pesquisa de unidades por tipo do CNES e indicador do município | Aceito |
| [0011](0011-visualizacao-3d-e-versoes.md) | Visualização 3D com CesiumJS, versões gratuita e completa, camadas OSM | Aceito |
| [0012](0012-mapa-de-sentimentos.md) | Mapa de sentimentos das redes sobre unidades e serviços do SUS (coleta diária, VADER+LeIA) | Aceito |
| [0013](0013-deploy-fly.md) | Deploy na Fly.io (iad): site, API, PostGIS, Valhalla e coleta diária | Aceito |
| [0014](0014-caminhabilidade.md) | Caminhabilidade no "Perto de mim": ruas a pé pela rede (Valhalla), declividade SRTM, Entorno do Censo 2022 e tags OSM | Aceito |
| [0015](0015-redesenho-da-interface.md) | Redesenho da interface: mapa em tela cheia, barra e ferramentas flutuantes, controles deslizantes | Aceito |
| [0016](0016-nome-saude-mg.md) | Nome público "Saúde MG", sem associação da marca ao SUS, e ícone próprio | Aceito |
