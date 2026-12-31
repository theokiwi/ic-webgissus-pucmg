# 0016 · Nome público "Saúde MG"

**Status:** aceito · 2026-12-29

## Contexto
O site se chamava "WebGIS SUS-MG". O autor decidiu trocar o nome: por questões legais e políticas, o aplicativo não pode ser associado diretamente ao SUS. Ele também pediu um ícone próprio; o da aba do navegador ainda era o padrão do Angular.

## Decisões
- **Nome:** Saúde MG, em toda a interface, no app instalado, nos títulos, nos textos de compartilhamento, na imagem de prévia, na documentação da API e no PDF dos cálculos.
- **Identidade sem o SUS:** slogan, título, descrição do app, abertura da página "Sobre" e hashtag deixaram de citá-lo.
- **Fatos continuam:** o critério dos dados é "atende pelo SUS" (ADR 0003). As frases que explicam isso e a fonte (CNES/DATASUS) ficaram, porque sem elas não se sabe o que o mapa mostra.
- **Aviso de independência:** o rodapé do mapa, o das páginas de texto e a página "Sobre" dizem que o projeto é uma pesquisa independente, sem vínculo com o SUS nem com o Ministério da Saúde.
- **Ícone:** coração em forma de alfinete de mapa, com uma cruz. Desenho próprio, gerado por `apps/web/scripts/gerar-imagens.mjs`, inclusive o `favicon.ico`.

## O que não mudou
- **Nomes internos da Fly:** só o app do site mudou de nome (ver "Atualização" abaixo). API, rotas, coleta e banco continuam `webgissus-mg-*`, porque não aparecem para o público.
- **Nomes internos:** banco `webgissus`, pacote `@webgissus/domain`, imagens Docker, chaves do `localStorage` e os apps privados da Fly. Não aparecem na interface.
- **ADRs antigos** mantêm o nome da época.

## Atualização (2026-12-31): endereço `saudemg.fly.dev`
- **Decisão do autor:** o endereço público passa de `webgissus-mg.fly.dev` para **`https://saudemg.fly.dev`**.
- **Como:** a Fly não renomeia apps. O site vai para um app novo, `saudemg`, que o `infra/fly/deploy.sh site` cria no primeiro deploy. Mudaram `infra/fly/site.toml` (app, `PUBLIC_URL`, `NG_ALLOWED_HOSTS`) e o `CORS_ORIGIN` de `infra/fly/api.toml`, por isso a API também precisa de um novo deploy.
- **Feito em 2026-12-31:** app `saudemg` criado e publicado; API republicada com a mesma imagem e o `CORS_ORIGIN` novo; segredo `CESIUM_ION_TOKEN` da API trocado pelo token `saudemgfly` do ion, que só aceita `https://saudemg.fly.dev` (o site antigo passa a cair no 3D leve); QR codes novos em `data/divulgacao`.
- **App antigo:** o autor decidiu desligar. `webgissus-mg` ficou sem máquinas (`fly scale count 0`), mas o app não foi apagado. Para religar, basta um deploy com o `site.toml` antigo. Os QR codes impressos com o endereço antigo deixam de funcionar.
