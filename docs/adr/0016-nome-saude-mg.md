# 0016 · Nome público "Saúde MG"

**Status:** aceito · 2026-12-29

## Contexto
O site se chamava "WebGIS SUS-MG". O autor decidiu trocar o nome: por questões legais e políticas, o aplicativo não pode ser associado diretamente ao SUS. Ele também pediu um ícone próprio; o da aba do navegador ainda era o padrão do Angular.

## Decisões
- **Nome:** Saúde MG, em toda a interface, no app instalado, nos títulos, nos textos de compartilhamento, na imagem de prévia, na documentação da API e no PDF dos cálculos.
- **Identidade sem o SUS:** slogan, título, descrição do app, abertura da página "Sobre" e hashtag deixaram de citá-lo.
- **Fatos continuam:** o critério dos dados é "atende pelo SUS" (ADR 0003). As frases que explicam isso e a fonte (CNES/DATASUS) ficaram, porque sem elas não se sabe o que o mapa mostra.
- **Ícone:** coração em forma de alfinete de mapa, com uma cruz. Desenho próprio, gerado por `apps/web/scripts/gerar-imagens.mjs`, inclusive o `favicon.ico`.

## O que não mudou
- **Endereço:** `webgissus-mg.fly.dev` ainda contém "sus". Trocar exige outro app na Fly ou um domínio próprio, um token do Cesium ion para o endereço novo e QR codes novos.
- **Nomes internos:** banco `webgissus`, pacote `@webgissus/domain`, imagens Docker, chaves do `localStorage` e apps da Fly. Não aparecem na interface.
- **ADRs antigos** mantêm o nome da época.
