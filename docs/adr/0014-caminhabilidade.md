# 0014 · Caminhabilidade no "Perto de mim": ruas alcançáveis a pé e métricas do entorno

**Status:** aceito · 2026-12-21

## Contexto
Referência: o "WebGIS of Walkability – Healthcare Accessibility" do Prof. Sandro Laudares (PUC Minas). Ele parte de um ponto escolhido pelo usuário e mostra:
- as ruas e os estabelecimentos de saúde a 5 e a 15 minutos a pé;
- três controles (qualidade da calçada, declividade, segurança).

As limitações dele, apontadas no documento de arquitetura que o acompanha:
- distâncias **em linha reta**, não pela rede de ruas;
- cada rua recebe **uma cor só**, pela distância do trecho mais próximo;
- os controles **não usam dados reais**, só aumentam ou diminuem o raio;
- os estabelecimentos vêm de tags `amenity` do OSM, não do CNES.

Pedido do autor: implementar a função no projeto, com **o caminho aparecendo junto com o raio de distância** e com **todas as métricas de caminhabilidade possíveis**. Uma mensagem de orientação sugeriu as fontes:
- **Características Urbanísticas do Entorno dos Domicílios** do Censo 2022 (por setor);
- **declividade** por modelo de elevação;
- **tags do OSM** como complemento;
- o **iCam 2.0** (ITDP Brasil) como base teórica para os pesos de um índice.

## Decisões do autor
- **Onde:** na visão "Perto de mim". O círculo do raio (linha reta) continua e ganha por cima as **ruas alcançáveis a pé pela rede**. A camada liga e desliga no painel.
- **Tempo máximo:** acompanha o raio escolhido. É o tempo para andar o raio a 5,1 km/h (velocidade padrão do Valhalla a pé), arredondado para cima em minutos, com **teto de 20 min**. Exemplos: 500 m → 6 min, 1 km → 12 min, 2 km ou mais → 20 min.
- **Cor das ruas:** **degradê contínuo** do tempo, de 0 até o tempo máximo. Um seletor troca a cor das ruas para:
  - declividade;
  - um atributo do OSM (calçada, iluminação, superfície).

  As métricas do Censo ficam no painel.
- **Critérios da caminhada**, todos ligados a parâmetros reais do perfil a pé do Valhalla:
  - **ritmo:** lento 3 km/h, normal 5,1 km/h, rápido 6 km/h (desde 2026-12-29 são as marcas de um controle deslizante contínuo de 3 a 6 km/h, de 0,1 em 0,1; ver "Atualização");
  - **preferir calçadas**;
  - **preferir ruas iluminadas**;
  - **cadeira de rodas**: perfil `wheelchair` do Valhalla, que evita escadas, com declividade máxima de 8,33% (NBR 9050).
- **Tempo a pé na lista:** calculado pela rede só para as unidades dentro do tempo máximo. As outras aparecem como "mais de X min a pé". A ordem da lista continua pela linha reta.
- **Métricas do Censo:**
  - agregadas **pelas ruas alcançáveis**: soma as faces dos setores que essas ruas atravessam, e cada setor pesa pelo comprimento de rua alcançável dentro dele;
  - percentual sobre as faces **com resposta declarada**: sim ÷ (sim + não). As não declaradas aparecem à parte, como "sem informação".
- **Índice único:** por ora, **não**. Cada métrica aparece separada. O índice composto (iCam 2.0) fica para quando o autor definir indicadores e pesos.
- **Classes de declividade** (pelo módulo da inclinação do trecho):
  - até 5%: plana;
  - de 5% a 8,33%: limite de rampa da NBR 9050;
  - de 8,33% a 15%: íngreme;
  - acima de 15%: muito íngreme.

## Decisões técnicas
- **Alcance pela rede:** endpoint `/expansion` do Valhalla (`action: isochrone`, perfil `pedestrian`), não `/isochrone`. Ele devolve cada aresta alcançada com:
  - a geometria real do OSM;
  - tempo e distância acumulados desde a origem;
  - a aresta anterior (`pred_edge_id`).

  O tempo de início de cada trecho é o da aresta anterior. O comprimento é a diferença de distância acumulada. O trecho que cruza o tempo máximo é cortado no ponto proporcional ao tempo. Assim cada trecho tem a sua cor, e não a rua inteira. Medido no Valhalla local, na Praça Sete (BH), 15 min: 2.346 arestas em 46 ms.

  Ajustes conferidos contra o Valhalla:
  - a aresta onde a origem cai não tem anterior na resposta e vem com a geometria inteira (numa estrada rural, quilômetros). Dela só entra o fim, do ponto preso até o nó final, com o comprimento andado;
  - a origem só se prende a uma via dentro do próprio raio (`search_cutoff`). Mais longe, a caminhada começaria num lugar que a pessoa não alcança. Nesse caso o `/expansion` volta vazio (sem o erro 171), e a API responde 422.
- **Declividade:** elevação SRTM (Tilezen, ~30 m) ligada no build do Valhalla (`build_elevation`). Os `.hgt` são recompactados em gzip, porque o servidor lê `.hgt.gz` direto: ~1 GB a mais na imagem da Fly, em vez de ~3,5 GB. A declividade de um trecho é |Δh| ÷ comprimento, com as alturas das pontas consultadas em `/height`. A resolução de 30 m deixa trechos curtos ruidosos, por isso a declividade só é calculada em trechos de 20 m ou mais. O mesmo build dá ao perfil `wheelchair` a restrição `max_grade`.
- **Atributos OSM por trecho:**
  - as vias e os pontos de pedestre do OSM vão para o PostGIS (`via_pedestre`, `ponto_pedestre`). Só entram as vias com alguma informação de pedestre (calçada, superfície, iluminação, lisura ou escada): 1,09 de 2,26 milhões. Para a API, via sem atributo e ausência de via dão o mesmo "sem informação", e o corte reduz o banco de 1,3 GB para 840 MB. Efeito colateral medido (1 km no centro de BH): ~50 m de 38,8 km (0,1%) passam a casar com uma via vizinha a menos de 2 m;
  - cada trecho do Valhalla recebe as tags da via mais próxima do seu ponto médio, a até 2 m. Como o Valhalla devolve a geometria do próprio OSM com 6 casas decimais, o ponto médio cai sobre a via.
  - travessias, rebaixamentos de guia e piso tátil são os pontos a até 5 m dos trechos alcançados.
- **Mapeamento das tags OSM:** decisão técnica, interpretando o wiki do OSM; o autor pode revisar.

  | Atributo | Classe | Tags |
  |---|---|---|
  | Calçada | via só de pedestre | `highway` = footway, pedestrian, path, steps, living_street, corridor |
  | Calçada | com calçada | `sidewalk` = both, left, right, separate, yes (ou `sidewalk:both/left/right` = yes, separate) |
  | Calçada | sem calçada | `sidewalk` = no, none |
  | Superfície | pavimentada | asphalt, concrete…, paving_stones, sett, cobblestone, paved, metal, wood |
  | Superfície | não pavimentada | unpaved, gravel, fine_gravel, compacted, dirt, earth, ground, grass, sand, mud, rock, pebblestone |
  | Iluminação | com / sem | `lit` = yes (ou automatic, 24/7, sunset-sunrise) / `lit` = no |
  | Lisura | boa / regular / ruim | `smoothness` = excellent, good / intermediate / bad e piores |
  | Travessia | com faixa / com semáforo / sem marcação | `crossing` = marked, zebra, uncontrolled / traffic_signals / unmarked |
  | Guia | rebaixada / alta | `kerb` = lowered, flush / raised |
  | Piso tátil | com / sem | `tactile_paving` = yes / no |

  Sem a tag, a classe é "sem informação".
- **Pesos das preferências no Valhalla:** decisão técnica.
  - "preferir calçadas" usa `sidewalk_factor = walkway_factor = 0,5`;
  - "preferir ruas iluminadas" usa `use_lit = 1`.

  As duas mudam o caminho escolhido. O alcance em tempo muda pouco, porque ele depende da velocidade.
- **Setores:** a malha de setores 2022 e as contagens de faces do Entorno (`Agregados_por_setores_entorno_faces_BR`) vão para o PostGIS (`setor`, `setor_entorno`). Isso também atende ao que o ADR 0010 deixou em aberto: os setores no banco.
  - Cobertura em MG: 39.110 dos 51.387 setores (76%), com 1,35 milhão de faces.
  - Os setores sem Entorno, em geral rurais, aparecem como "sem dado do Censo", e o OSM é o complemento.
  - "Obstáculo na calçada" e "rampa para cadeirante" só são levantados nas faces com calçada. O denominador declarado (sim + não) já dá isso.
- **Métricas da rede**, de literatura de caminhabilidade e sem regra nova:
  - extensão alcançável (km);
  - área alcançável (km², polígono do `/isochrone`);
  - *pedshed ratio*: área alcançável ÷ área do círculo andado em linha reta no mesmo tempo e na velocidade escolhida;
  - densidade de cruzamentos: pontas compartilhadas por 3 ou mais trechos, por km².
- **API:** `GET /api/caminhabilidade?lat=&lon=&raio=&vel=&calcada=&luz=&cadeira=` devolve:
  - os trechos (GeoJSON);
  - as métricas;
  - o tempo a pé das unidades no alcance (matriz `sources_to_targets` do Valhalla).

  Sem Valhalla, responde 503, como `/api/rota`; sem via a pé dentro do raio, 422.

  A resposta passa de 1 MB nos raios grandes (2 km em ritmo rápido: 1,2 MB). Por isso a API inteira passou a responder com gzip (`compression`, fora de `/tiles`, que usa HTTP Range): 1 km cai de 275 KB para 22 KB e 2 km rápido para 90 KB. As coordenadas saem com 5 casas (~1 m); a declividade é calculada antes, com 6.
- **Carga:** `pipelines/run.sh etl/caminhabilidade.py`, separado da carga do CNES, porque não depende da competência. Lê o recorte `data/interim/osm/mg.osm.pbf` (o mesmo do Valhalla) com pyosmium e o Entorno do FTP do IBGE.

## Consequências
- O banco passa de ~120 MB para 840 MB: 1,09 milhão de vias com atributo (523 MB), 60 mil pontos de pedestre e os 51 mil setores (175 MB). `pnpm banco:publicar:fly` já copia as tabelas novas.
- A publicação no Postgres da Fly passou a ser segura: a restauração é uma transação só (falhou, nada muda) e o script estima o pico de disco antes de começar (ocupado + banco novo + WAL da restauração, medido em 0,87 × o banco) e recusa sem folga de 10%, dizendo o tamanho a pedir. Em 21/12/2026: 750 MB em uso de 2 GB e pico estimado de 2,35 GB, então o disco do cluster precisa ir para 5 GB antes da primeira publicação com a caminhabilidade. Simplificar as geometrias a ~1 m economizaria só ~130 MB e não resolve.
- A API passa a usar funções do domínio em runtime (`agregarEntorno`, classes de declividade). As imagens de produção já embutem o domínio. Para `pnpm start`/`start:dev` local, `apps/api/scripts/dominio-ts.mjs` ensina o Node a achar o `.ts` dos imports `./x.js` do pacote.
- A imagem do Valhalla na Fly cresce ~1 GB (elevação). `pnpm rotas:preparar` agora também baixa os SRTM.
- A declividade herda a resolução do SRTM: bom para ladeiras de quarteirão, ruim para degraus e rampas curtas.
- As tags do OSM em MG são esparsas fora das capitais. As métricas OSM mostram sempre a parcela "sem informação", para a falta de dado não parecer ausência do item.
- Índice composto (iCam 2.0) e métricas de setor no mapa de MG (coroplético) ficam para outra etapa.

## Atualização (2026-12-29): controles deslizantes

A pedido do autor, a velocidade deixou de ser uma escolha entre três botões e virou um controle deslizante.

- A faixa vai do ritmo lento ao rápido já decididos (3 a 6 km/h); o padrão continua 5,1 km/h. O tempo máximo **não** muda com a velocidade: segue o raio a 5,1 km/h, com teto de 20 min.
- A API recebe `vel` (km/h). `ritmo=lento|normal|rapido` continua aceito, na API e nos links do site já compartilhados.
- O raio usa o mesmo controle, mas anda pelas seis distâncias existentes (0,5 a 100 km), não por valores intermediários.
- O recálculo só acontece ao soltar o controle, para não disparar uma consulta ao Valhalla por passo.
- No painel, "Unidades" e "Andar a pé" são abas; abrir a segunda liga a camada.
