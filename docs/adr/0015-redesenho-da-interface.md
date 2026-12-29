# 0015 · Redesenho da interface

**Status:** aceito · 2026-12-29

## Contexto
O autor pediu uma interface mais usável e bonita, com 3d.geoi.de como referência, e controles deslizantes no lugar das pílulas da caminhada. Só a organização da tela foi aproveitada da referência: nenhum código ou arte dela foi copiado.

## Decisões
- **Mapa em tela cheia, com peças flutuantes.** A barra branca do topo deu lugar a uma barra escura flutuante (`shared/barra.component.ts`), igual no mapa, em `/sentimentos` e nas páginas de texto. "Sentimentos" virou uma das quatro seções.
- **Ferramentas numa coluna só, à direita.** Os botões do MapLibre, do Cesium e os nossos têm o mesmo visual e pelo menos 44 px. No celular saíram o botão "Opções" e os de zoom (o gesto de pinça faz isso).
- **Painéis claros sobre peças escuras.** O texto longo fica em fundo branco, por leitura e contraste; o escuro fica para navegação e ferramentas.
- **Tipo de controle conforme a escolha:** valor contínuo ou em sequência = controle deslizante (`shared/deslizante.component.ts`); liga/desliga = interruptor; 2 ou 3 opções = segmentado; várias categorias = grade.
- **"Perto de mim" mais curto:** ligar para o 192 e ver urgências numa linha só; mudar o ponto de partida e os filtros ficam recolhidos; "Unidades" e "Andar a pé" são abas.
- **Atalhos na tela inicial:** as seis cidades mais populosas, em grade dentro do painel de busca, no computador e no celular. Soltas sobre o mapa, não se alinhavam a nada em telas largas.
- **Sem desfoque de fundo** (`backdrop-filter`) nas peças flutuantes: ele obrigaria a placa de vídeo a refazer a área a cada quadro do mapa.

As URLs e os links já compartilhados continuam iguais. `/?painel=dados` é novo: abre direto em "Dados de MG".
