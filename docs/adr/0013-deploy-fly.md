# 0013 — Deploy na Fly.io: site, API, PostGIS, Valhalla e coleta diária

Status: Aceito · 2026-12-21. Substitui o [0007](0007-deploy-vercel-neon.md) como deploy padrão. A Vercel e o Neon continuam no ar até o autor decidir desligá-los.

## Contexto

O ADR 0007 publicou o projeto de graça (Vercel + Neon), mas sem rota desenhada: nenhum plano gratuito tinha os ~2 GB de RAM permanentes do Valhalla (ADR 0005). A coleta de sentimentos (ADR 0012) roda no GitHub Actions e grava direto no Neon.

**Decisão do autor (2026-12-21):** mover tudo para a Fly.io, inclusive banco e rotas, aceitando o custo mensal (cartão já cadastrado na organização `personal`, "Geografia PUC Minas").

Restrição encontrada: a Fly **não tem região na América do Sul** (só iad, sjc, fra, lhr, sin, nrt). Tudo roda em **iad** (Ashburn, EUA), a ~130 ms de MG. Na Vercel o site e os tiles saíam da CDN em São Paulo. O autor aceitou essa troca.

## Decisão

| Peça | App Fly | Rede | Imagem | Máquina |
|---|---|---|---|---|
| Site (Angular SSR + proxy `/api` e `/tiles`) | `saudemg` (antes `webgissus-mg`, ADR 0016) | pública, `https://saudemg.fly.dev` | `apps/web/Dockerfile` | shared-1x, 512 MB, 1 sempre ligada |
| API NestJS + PMTiles | `webgissus-mg-api` | só Flycast (`webgissus-mg-api.flycast`) | `infra/fly/api.Dockerfile` (tiles dentro) | shared-1x, 512 MB, 1 sempre ligada |
| Valhalla | `webgissus-mg-rotas` | só Flycast | `infra/fly/rotas.Dockerfile` (tiles dentro) | shared-1x, 2 GB, sempre ligada desde 2026-12-29 |
| PostGIS | cluster `webgissus-mg-pg` (Managed Postgres) | rede privada | — | plano Developer, Postgres 18 + PostGIS 3.6 |
| Coleta de sentimentos | `webgissus-mg-coleta` | rede privada | `infra/fly/coleta.Dockerfile` | máquina agendada (`--schedule daily`), 2 GB, só enquanto roda |

- **Mesma origem**, como no ADR 0006: o navegador só fala com o site; o `server.ts` repassa `/api` e `/tiles` para a API. A API e o Valhalla não têm IP público. O proxy da Fly liga as máquinas paradas quando chega requisição pelo `.flycast`.
- **Dados dentro das imagens**, não em volumes: os PMTiles (~90 MB) vão na imagem da API e os tiles do Valhalla (~950 MB) na dele. Máquinas sem estado podem parar, ligar e ser recriadas sem cópia manual de arquivos. Nova carga do ETL = novo deploy da API; novo recorte OSM = novo deploy das rotas. (O ADR 0006 deixava os dados fora da imagem porque o servidor os montava do disco; aqui não há disco compartilhado.)
- **Ignore por Dockerfile:** o BuildKit lê `infra/fly/<nome>.Dockerfile.dockerignore` no lugar do `.dockerignore` da raiz (que exclui `data/`). `--ignorefile` do flyctl não teve efeito no builder remoto.
- **Builds no builder remoto da Fly** (`--remote-only`): a máquina de desenvolvimento não constrói as imagens.
- **Banco:** Postgres 18, a mesma versão do Neon. O usuário do cluster não é superusuário: PostGIS, `pg_trgm` e `unaccent` são ligados com `fly mpg databases extensions enable`, e o dump sai com `--exclude-extension`. Usuários: `api` (papel `writer`) para a API; `fly-user` (`schema_admin`) para a coleta, que aplica `infra/db/003_sentimentos.sql` a cada execução. `DATABASE_URL` entra como segredo via `fly mpg attach` (conexão direta, sem pooler).
- **Publicação do banco:** `infra/fly/publicar-banco.sh` abre um `fly mpg proxy` e faz `pg_dump` local → `pg_restore --clean`, deixando de fora `acesso_diario` e o schema `sentimentos`, como no ADR 0007. A migração inicial (`--do-neon`) copiou o Neon inteiro, inclusive essas tabelas de produção.
- **Coleta:** sai do GitHub Actions porque o cluster só é acessível pela rede privada da Fly. Roda uma vez por dia em horário escolhido pela Fly (o `--schedule daily` não aceita hora fixa; antes era 06:00 de Brasília). O NRC EmoLex continua sendo baixado a cada execução (licença de pesquisa, não vai para a imagem).
- **Imagem da API:** o pacote `@webgissus/domain` exporta TypeScript-fonte e o Node não remove tipos em `node_modules`. `apps/api/scripts/embutir-dominio.mjs` embute só o domínio no `dist/main.js` com esbuild, e as dependências npm continuam em `node_modules`. Isso também corrige a imagem do ADR 0006, que tinha o mesmo defeito.

## Operação

```
fly auth login                        # uma vez (flyctl em ~/.fly/bin)
pnpm banco:publicar:fly               # após cada carga do ETL: banco local → Fly
pnpm deploy:fly                       # tudo; ou: pnpm deploy:fly api site
fly logs -a webgissus-mg-api          # logs; idem para -rotas, -coleta e saudemg (site)
```

`.env.fly` (não versionado) guarda `FLY_MPG_CLUSTER` e `FLY_MPG_PROXY_URL`. Segredos ficam na Fly (`fly secrets list -a <app>`): `DATABASE_URL` e os tokens do 3D na API; `DATABASE_URL` e as credenciais das redes na coleta.

Para deploy automático (CI), usar um token de deploy por app e com validade (`fly tokens create deploy -a <app> -x 720h`), guardado como segredo `FLY_API_TOKEN` no GitHub, e não um token da organização inteira.

## Atualização (2026-12-29)

- **Valhalla liga em segundos.** O entrypoint da imagem oficial copiava ~2 GB a cada partida (2 min 11 s), e as rotas davam 503 depois de um tempo sem uso. A imagem passou a chamar o `valhalla_service` direto. Medido em produção: primeira rota com a máquina parada em 3,9 s; as seguintes em ~0,3 a 1,3 s.
- **Sempre ligado (decisão do autor):** o Valhalla deixa de parar sem tráfego (`min_machines_running = 1`), como o site e a API, por ~US$ 11/mês a mais.
- **Sentimentos:** os posts que o GitHub Actions gravou só no Neon foram unidos ao banco da Fly com `infra/fly/sentimentos-do-neon.sh` (simula por padrão; `--gravar` grava). O agendamento do workflow foi desligado e a coleta roda só na Fly. As credenciais do YouTube, do Bluesky e do Mastodon estão nos segredos da máquina; falta só o Reddit, que exige aprovação (ADR 0012). Segredo novo só chega à máquina depois de `pnpm deploy:fly coleta`.
- **Cesium ion:** a Fly usa um token próprio (`webgissus-mg-fly`), restrito ao endereço dela. Editar as URLs de um token existente gera outro e desativa o antigo, o que derrubaria a Vercel e o ambiente local.
- **Queda curta do banco:** em 29/12 o Postgres gerenciado recusou conexões por 1 a 2 minutos, sem causa informada. A coleta agora insiste por ~2 min e a API limita a espera por conexão a 10 s.

## Consequências

- **Custo mensal** estimado em US$ 12–22: Postgres US$ 4, site e API sempre ligados (~US$ 3,30 cada), Valhalla só enquanto atende (até ~US$ 11 se ficar ligado direto), coleta e tráfego de centavos a poucos dólares. Antes: zero.
- **Latência maior** para quem está em MG (iad) e tiles sem CDN no Brasil. Se pesar, a saída mais barata é servir os PMTiles de um storage com cache global (Tigris) e manter o resto na Fly.
- **Rotas desenhadas voltam** em produção (`/api/meta` → `rotas: true`). A primeira rota depois de um tempo parado espera o Valhalla ligar; a API dá 10 s.
- Deploy continua dependendo desta máquina (tiles e banco locais).
- A Vercel e o Neon ficam ativos até o autor mandar desligar; enquanto isso, a coleta no GitHub Actions continua gravando no Neon (as duas bases divergem nos sentimentos a partir de 2026-12-21).
