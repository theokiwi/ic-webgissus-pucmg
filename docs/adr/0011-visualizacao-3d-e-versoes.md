# 0011 · Visualização 3D (CesiumJS), versões gratuita e completa e camadas OSM

**Status:** aceito · 2026-12-14 · alterado em 2026-12-29 (3D leve na versão gratuita; ver "Atualização" no fim)

## Contexto
O autor quer uma visualização 3D no estilo do Google Earth, com Street View navegável, em que as funções da interface também funcionem, e que rode bem no celular. A biblioteca escolhida pelo autor é o **CesiumJS**. A referência visual é o Dengue-MG 3D (crossgeo.com.br/dengue-mg). Ele usa CesiumJS com Cesium World Terrain ou relevo Terrarium, imagens Esri/Bing, OSM Buildings, exagero vertical, máscara fora de MG e sobrevoo. Não tem Street View, e o 3D é uma página separada do mapa.

O autor também entregou um recorte OSM da Geofabrik em GeoJSON (1,7 GB: vias, uso do solo, água, rios e áreas protegidas).

## Decisões do autor
- **3D opcional, ao lado do 2D.** O MapLibre continua sendo o padrão.
- **Duas versões do aplicativo, escolhidas ao abrir o site:**
  - **Gratuita:** o melhor que dá para fazer com o Cesium ion (plano Community) e com Street View **sempre gratuito, sem cartão de crédito**.
  - **Completa:** o melhor possível, com os **prédios fotorrealistas do Google** (via Cesium ion) e o **Street View completo do Google**.
  - O site na Vercel é, por enquanto, de **uso interno**, então custo e cotas não são restrição.
- **Dados OSM (`geo-data`):** usar **rodovias e avenidas principais com nome**, **áreas protegidas** e **classes de uso do solo**, pelo mesmo caminho dos municípios e setores (ETL → PMTiles). O objetivo é visual. No futuro, esses dados também servem para análises de acesso e rotas.
- **Classes de uso do solo:** floresta, parque, residencial, lavoura e industrial (proposta aceita pelo autor).

## Decisões técnicas

### Fontes por versão
| Recurso | Gratuita | Completa | Sem token do ion (desenvolvimento) |
|---|---|---|---|
| Relevo | Cesium World Terrain (ion) | igual | Terrain Tiles da AWS (Terrarium, dados abertos) |
| Imagem | Bing Aerial com rótulos / Bing Road (ion) | igual | Sentinel-2 cloudless (EOX) / CARTO |
| Prédios | Cesium OSM Buildings (ion) | Google Photorealistic 3D Tiles (ion) de perto, OSM Buildings como reserva | nenhum |
| Street View | Mapillary (token gratuito) + link "abrir no Google Street View" (Maps URLs, sem chave) | Google Street View na Maps JavaScript API (chave do Google), navegável | link |

- **Tokens:** os tokens de navegador (`CESIUM_ION_TOKEN`, `MAPILLARY_TOKEN`, `GOOGLE_MAPS_API_KEY`) ficam em variáveis de ambiente da API e vão para o front em `GET /api/meta` (`mapas`). Assim dá para trocar sem novo build. São tokens públicos por natureza: restringir por domínio no painel de cada serviço.
- **Escolha da versão:** aparece na primeira abertura, fica gravada no aparelho (`localStorage`) e pode ser trocada pelo botão com o nome da versão (“Gratuita”/“Completa”), na coluna de botões do mapa. `?versao=gratuita|completa` na URL força a escolha.

### Integração no mapa
- **Mesma interface para 2D e 3D.** O `MapaComponent` fala com um `ControladorMapa`. O MapLibre e o Cesium implementam essa interface, então painéis, busca, pesquisa por tipo, "perto de mim", raio, rota e ficha funcionam nos dois sem mudança. A câmera passa de um modo para o outro.
- **CesiumJS carregado só no 3D:** o `Cesium.js` (build UMD) e seus Workers/Assets são servidos em `/cesium` e injetados por `<script>` quando o usuário liga o 3D. Nada do Cesium entra no bundle inicial nem no SSR. O TypeScript usa só os tipos do pacote `cesium`.
- **Camadas vetoriais no 3D:** o Cesium não lê PMTiles/MVT. Um *imagery provider* próprio (`mapa3d/provedor-imagem.ts`) lê os mesmos `.pmtiles` do 2D, decodifica o MVT e desenha cada tile em canvas. Isso cobre o coroplético de municípios, as regiões/macros, os setores, a máscara fora de MG e as camadas OSM. O clique consulta as feições do tile (ponto em polígono) para abrir os mesmos popups do 2D.
- **Prédios do Google na versão completa:** o tileset cobre o globo, então abaixo de ~6 km de altura o globo (com o coroplético) é escondido e entram os prédios fotorrealistas. Pontos, raio e rota se prendem ao chão e aos tiles 3D (`CLAMP_TO_GROUND` / `classificationType: BOTH`).
- **Celular:** `requestRenderMode` (só redesenha quando algo muda), erro de tela maior em telas pequenas, MSAA desligado, sem sombras por padrão e cache de tiles menor. Prédios e Street View só carregam sob demanda.
- **Desempenho do 3D (medido no perfil de CPU):** a leitura de profundidade (`scene.useDepthPicking`) fica desligada, exceto com os prédios do Google na tela. Ligada, o controle de câmera do Cesium fazia um `readPixels`, que espera a GPU, a cada quadro de zoom ou arrasto (cerca de 5 s de 33 s de interação no teste). O hover só usa `scene.pick` com pontos na tela e com a câmera parada. Os desenhos vetoriais vão em no máximo 4 camadas de imagem (abaixo, máscara, coroplético, acima), não em 8: cada camada é mais uma textura misturada em todo pixel e mais variantes de shader.
- **Modo guardado:** o modo (2D/3D), as camadas OSM e as opções do 3D ficam no aparelho (`localStorage`). `?modo=2d|3d` na URL força o modo.
- **Bundle inicial:** o orçamento de 500 kB já era estourado antes do 3D (504,8 kB). O 3D acrescenta ~20 kB (524,6 kB), porque os controles, o painel do Street View e a escolha de versão ficam em `@defer`.

### Camadas OSM (ETL)
`pipelines/etl/camadas_osm.py` lê os GeoJSONs da Geofabrik **linha a linha** (sem carregar 1,7 GB na memória), filtra, recorta pelo limite de MG (malha IBGE 2024) e gera três PMTiles em `data/processed/tiles/`:

| Arquivo | Conteúdo | Regra |
|---|---|---|
| `osm-rodovias.pmtiles` | camada `rodovias` | `fclass` motorway, trunk, primary, secondary e seus `_link`, **com nome ou número** (`ref`). Classes: rodovia (motorway/trunk), principal (primary), secundária (secondary) |
| `osm-protegidas.pmtiles` | camada `areas_protegidas` | todas (parques nacionais/estaduais, reservas, IUCN 1–7) |
| `osm-uso-solo.pmtiles` | camada `uso_solo` | forest→floresta, park→parque, residential→residencial, farmland→lavoura, industrial→industrial |

As regras de filtro e classe ficam em `pipelines/etl/osm.py`, com testes. Água e rios ficam de fora: a imagem de satélite e o mapa-base já os mostram. Os arquivos brutos ficam em `data/raw/osm/geofabrik/`.

## Pendências
- **Termos do Google (versão completa) antes de abrir ao público:**
  - logo e atribuição: o Cesium já exibe;
  - proibição de cache: os tiles do Google não entram no service worker;
  - geocodificador: o Google pede o geocodificador dele junto com os prédios fotorrealistas, e a busca do site usa Photon/OSM (ADR 0008).
- **Cota:** 1.000 sessões/mês dos prédios do Google no plano Community do ion.
- **Análises de acesso e rotas com as camadas OSM:** o roteamento continua no Valhalla (ADR 0005), que lê o mesmo OSM. As análises ainda precisam ser definidas pelo autor.

## Situação em 2026-12-14
- **Cesium ion:** token `webgissus-mg` (escopos `assets:read` e `assets:limited-list`), aceito só em `https://webgissus-mg.vercel.app`, `http://localhost:4200` e `http://localhost:4000`. Os prédios do Google já vêm liberados na conta.
- **Mapillary:** app `webgissus-mg`, só leitura.
- **Google Maps (Street View dentro do site): adiado por decisão do autor.** A conta de faturamento do Google Cloud pediu um pré-pagamento único de R$ 170 (vira crédito e é devolvido ao fechar a conta). Custo estimado depois disso: o Street View dinâmico tem 5.000 aberturas grátis por mês e custa US$ 14 por mil acima disso, então o uso interno tende a R$ 0/mês. Enquanto isso, a versão completa usa o Mapillary no painel e o link para o Street View do Google Maps. Para ligar, basta pôr `GOOGLE_MAPS_API_KEY` no `.env.vercel` e republicar.

## Consequências
- O deploy ganha `/cesium` (~14 MB de estáticos em 343 arquivos, só baixados no 3D) e três PMTiles OSM.
- Sem os tokens, o 3D funciona com relevo e imagens abertas, mas sem prédios. O Street View fica só no link externo.

## Atualização (2026-12-29): 3D leve na versão gratuita

**Pedido do autor:** descobrir por que o 3D é tão pesado e deixá-lo leve como a referência 3d.geoi.de.

### Por que era pesado
- **Muito trabalho por pixel:** MSAA 4× somado a FXAA, mais 4 camadas de imagem próprias misturadas em todo pixel do globo.
- **Muito dado por tile:** normais e máscara d'água do relevo pedidas sempre, mesmo com a luz do sol desligada (o padrão).
- **Desenho na CPU:** municípios, setores e vias eram decodificados e desenhados em canvas na thread principal, a mesma que move a câmera.
- **Abertura a 22.000 km de altura:** o voo até Minas baixava relevo e imagem do planeta pelo caminho.
- **Prédios do Google:** até 768 MB de cache.

A referência é leve porque mostra **uma cidade só**, com a malha pronta de antemão (~28 MB). Isso não escala para os 586 mil km² de Minas. O que se aproveita dela são as técnicas: poucos objetos na tela, detalhe só de perto e resolução que cai quando o aparelho não acompanha.

### O que mudou
- **Versão gratuita: 3D no próprio MapLibre do mapa 2D** (`features/mapa/relevo3d.ts`). Ligar o 3D só acrescenta relevo (Terrain Tiles da AWS), satélite (Sentinel-2 da EOX, que some de perto e dá lugar às ruas) e prédios (OpenStreetMap, via OpenFreeMap). As camadas vetoriais são desenhadas pela placa de vídeo. Não usa token.
- **Resolução adaptativa:** no fim de cada movimento, se a média passou de 30 ms por quadro, a resolução baixa; se sobrou folga, sobe (entre 0,75 e 1,5 pixel por pixel de CSS).
- **Versão completa: continua em CesiumJS**, com os prédios do Google. Perdeu o MSAA, as normais (só com a luz do sol), a máscara d'água e o voo de abertura; o relevo ficou um pouco menos detalhado e o cache do Google caiu para 256 MB. Ainda é pesada: a tela de escolha avisa.
- **Token recusado:** antes de baixar o Cesium, o site pergunta ao ion se o token vale naquele endereço. Se não valer, mostra o 3D leve com um aviso. Antes, em `webgissus-mg.fly.dev`, a tela ficava preta.
- O relevo Terrarium do Cesium (`mapa3d/terreno.ts`) saiu: sem token, quem atende é o 3D leve.

### Medição
Mesmo computador (Intel Iris Xe, 1366×800), BH com raio de 2 km, 12 s do mesmo roteiro de arrasto e zoom:

| | Quadros acima de 33 ms | 95% dos quadros em até | Memória JavaScript |
|---|---|---|---|
| Cesium, versão gratuita anterior | 7,7% | 50 ms | 140 MB |
| 3D leve | 0,5% | 16,8 ms | 75 MB |

É uma rodada de cada, em um só computador: serve para comparar, não como garantia para outros aparelhos.

### Versão completa: menos leitura da placa de vídeo
O perfil mostrou que as travadas restantes do Cesium não vinham do desenho. Com os prédios do Google na tela, cada pergunta "qual a altura do chão aqui?" lia a malha de volta da placa de vídeo, o que para o quadro. Isso acontecia a cada quadro (colisão da câmera), a cada bloco do Google carregado (um por pino) e a cada movimento (centro da tela).

- **Alturas do relevo na memória** (`mapa3d/alturas.ts`): a câmera, os pinos e o centro da tela consultam os tiles de nível 12 do Cesium World Terrain (~5 km). Em 6 pontos de BH a diferença para o chão do Google foi de até 29 m, em geral menos de 10 m. Pontos espalhados pelo estado usam um nível mais grosso, com no máximo 30 tiles por pedido.
- **Pinos no nível do terreno**, não mais no telhado. A câmera mantém 30 m de folga, porque essa altura não conta os prédios.
- **Correção:** o exagero do relevo era aplicado duas vezes ao enquadrar um lugar.

Mesmo computador e roteiro (10 s, uma rodada de cada, em seguida):

| | Travadas longas no arrasto | Maior travada | 95% dos quadros em até |
|---|---|---|---|
| Antes | 16 (2,4 s somados) | 546 ms | 33 ms |
| Depois | 1 (0,24 s) | 241 ms | 17 ms |

### O que se perde na gratuita
A imagem de satélite tem 10 m por pixel (a do Bing era mais nítida de perto) e não há globo nem sombras projetadas. Para voltar atrás, basta o `MapaComponent` pedir o motor `cesium` também na versão gratuita.

## Atualização (2026-12-31): só a versão completa

**Decisão do autor:** todos usam a versão completa (CesiumJS, imagem Bing e prédios fotorrealistas do Google, via Cesium ion). A tela de escolha, o botão "Versão" e o parâmetro `?versao=` saíram; a escolha antiga guardada no aparelho é ignorada.

- **3D leve continua só como reserva:** quando o ion recusa o token no endereço ou o Cesium não abre no aparelho, o site avisa e mostra o 3D leve (MapLibre), como antes.
- **Custos:** o ion segue no plano Community, sem cartão. A cota de 1.000 sessões por mês dos prédios do Google vale para todos os visitantes; quando acaba, entram os prédios do OpenStreetMap.
- **Celular:** o autor relatou que a completa "não abre direito" no celular. Ainda sem diagnóstico (no Chromium emulado ela abre).
