# WebGIS SUS em Minas Gerais

A primeira tarefa é localizar uma unidade para si ou para alguém da família. Use português simples e permita buscar em outra cidade sem GPS. A referência visual é o mapa contínuo do [Felt](https://felt.com/) com painéis flutuantes, navegação por tarefa inspirada nas abas descritas do CrossGeo e azul de ação do [Padrão Digital de Governo](https://www.gov.br/ds/home). Identifique o projeto acadêmico sem sugerir vínculo oficial.

## Roteiro para Claude Code

Preserve as URLs compartilháveis e os serviços Angular. Mantenha o mapa montado ao trocar painéis em MapaComponent. A abertura gratuita substitui a escolha inicial da ADR 0011. Respeite versões já salvas. A troca continua disponível no controle de versão.

- **Buscar unidade** começa com cidade, bairro ou endereço. Ofereça localização por ação explícita e busca pelo nome. Ao selecionar uma unidade, mantenha endereço, contato e como chegar na ficha. Cadastro no CNES não garante vaga ou atendimento imediato.
- **Perto de mim** abre as opções de origem. Teste recusa de GPS, ponto no mapa, raio, categoria, rede e retorno. Preserve o aviso de emergência.
- **Dados de MG** reúne indicadores, legenda, regiões, pesquisa por tipo e classificação municipal. Mantenha fontes e competência visíveis. Sentimentos nas redes sociais é uma análise separada.
- Em telas pequenas, mantenha a navegação acima da folha arrastável. Garanta foco visível, alvos de pelo menos 44 px e acesso à lista sem operar o mapa.

## Próxima revisão

A prévia muda a navegação e o painel estadual. Revise separadamente ficha, rotas, filtros municipais, controles 3D e sentimentos. Teste voltar e avançar, links diretos, teclado, zoom de 200% e conexão lenta. Valide com usuárias se conseguem localizar uma unidade para um familiar em outro município e explicar como chegar sem ajuda. Registre erros e termos ambíguos antes de alterar os rótulos.

## Painel Dados de MG

A visão geral exibe três totais e a participação de cada categoria no total de unidades. O seletor de região vale para as três abas. A aba Mapa controla o indicador e a camada de densidade censitária. A legenda flutuante explica as cores dos municípios. A camada de setores tem sua própria escala no painel.

Em Análise, a comparação lista as macrorregiões de todo o estado por número absoluto de unidades. Selecionar uma delas restringe o ranking municipal. O indicador do ranking também altera o mapa. A pesquisa por tipo usa os intervalos do indicador. Links com pesquisa ativa abrem Análise.
