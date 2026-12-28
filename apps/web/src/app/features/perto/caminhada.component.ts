import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  CLASSES_DECLIVIDADE,
  ITENS_ENTORNO,
  LISTA_RITMOS,
  RITMOS,
  ROTULOS_CALCADA,
  ROTULOS_ILUMINACAO,
  ROTULOS_LISURA,
  ROTULOS_SUPERFICIE,
  TETO_CAMINHADA_MIN,
  VELOCIDADE_REFERENCIA_KMH,
  tempoMaximoCaminhadaMin,
  type ClasseLisura,
  type ExtensaoPorClasse,
} from '@webgissus/domain';
import {
  CORES_CALCADA,
  CORES_DECLIVIDADE,
  CORES_ILUMINACAO,
  CORES_RUAS,
  CORES_SUPERFICIE,
  GRADIENTE_TEMPO,
  legendaRuas,
  SEM_DADO,
} from '../../core/caminhada';
import { EstadoService } from '../../core/estado.service';
import { decimal, distancia, numero } from '../../shared/formatadores';
import { LegendaComponent } from '../../shared/legenda.component';

const CORES_LISURA: Readonly<Record<ClasseLisura, string>> = { boa: '#2e7d32', regular: '#f9a825', ruim: '#c62828', sem_info: SEM_DADO };

const CORES_ARBORIZACAO = { nenhuma: '#d7ccc8', de1a2: '#aed581', de3a4: '#66bb6a', cincoOuMais: '#2e7d32' } as const;
const CORES_CIRCULACAO = { pesada: '#6d4c41', leve: '#90a4ae', pedestre: '#26a69a', aquavia: '#29b6f6' } as const;

interface Fatia {
  rotulo: string;
  cor: string;
  /** Fração do total (0–1). */
  f: number;
  /** Texto do valor absoluto (extensão ou contagem). */
  valor: string;
}

/** Fatias de uma extensão por classe (m), na ordem dada, com a fração do total. */
function fatiasExtensao<K extends string>(
  ext: ExtensaoPorClasse<K>,
  rotulos: Readonly<Record<K, string>>,
  cores: Readonly<Record<K, string>>,
): Fatia[] {
  const chaves = Object.keys(rotulos) as K[];
  const total = chaves.reduce((a, k) => a + ext[k], 0);
  return chaves.map((k) => ({ rotulo: rotulos[k], cor: cores[k], f: total > 0 ? ext[k] / total : 0, valor: distancia(ext[k]) }));
}

/** Fatias de uma distribuição já em frações (null = sem dado). */
function fatiasFracao<K extends string>(
  dist: Readonly<Record<NoInfer<K>, number | null>>,
  rotulos: Readonly<Record<K, string>>,
  cores: Readonly<Record<K, string>>,
): Fatia[] {
  return (Object.keys(rotulos) as K[]).map((k) => ({ rotulo: rotulos[k], cor: cores[k], f: dist[k] ?? 0, valor: '' }));
}

const pct = (f: number | null | undefined, casas = 0): string =>
  f === null || f === undefined ? '—' : `${decimal(f * 100, casas)}%`;

/** Ruas alcançáveis a pé e métricas de caminhabilidade no painel "Perto de mim" (ADR 0014). */
@Component({
  selector: 'app-caminhada',
  imports: [LegendaComponent, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (estado.rotasDisponiveis()) {
      <section class="ape" aria-labelledby="titulo-ape">
        <label class="interruptor">
          <input type="checkbox" role="switch" [checked]="r().ape" (change)="estado.definirCaminhada($any($event.target).checked)" />
          <span>
            <b id="titulo-ape">Ruas a pé</b>
            <span class="muted"> · até {{ tempoMax() }} min caminhando</span>
          </span>
        </label>
        <p class="muted nota">
          Ruas e caminhos que dá para alcançar andando pela rede a partir do ponto, no tempo de percorrer o raio a
          {{ velocidadeRef }} km/h (no máximo {{ teto }} min).
        </p>

        @if (r().ape) {
          <h3 class="sub" id="titulo-ritmo">Ritmo</h3>
          <ul class="chips" aria-labelledby="titulo-ritmo">
            @for (id of ritmos; track id) {
              <li>
                <button
                  type="button"
                  class="chip"
                  [class.ativo]="r().ritmo === id"
                  [attr.aria-pressed]="r().ritmo === id"
                  (click)="estado.definirRitmo(id)"
                >
                  {{ rotuloRitmo(id) }}
                </button>
              </li>
            }
          </ul>

          <fieldset class="criterios">
            <legend class="sub">Preferências do caminho</legend>
            <label><input type="checkbox" [checked]="r().calcada" (change)="estado.alternarCriterio('calcada')" /> Preferir calçadas e vias de pedestre</label>
            <label><input type="checkbox" [checked]="r().luz" (change)="estado.alternarCriterio('luz')" /> Preferir ruas iluminadas</label>
            <label>
              <input type="checkbox" [checked]="r().cadeira" (change)="estado.alternarCriterio('cadeira')" /> Cadeira de rodas
              <span class="muted">(evita escadas e rampas acima de 8,33%)</span>
            </label>
          </fieldset>

          <h3 class="sub" id="titulo-cor-ruas">Cor das ruas</h3>
          <ul class="chips" aria-labelledby="titulo-cor-ruas">
            @for (c of coresRuas; track c.id) {
              <li>
                <button
                  type="button"
                  class="chip"
                  [class.ativo]="r().corRuas === c.id"
                  [attr.aria-pressed]="r().corRuas === c.id"
                  (click)="estado.definirCorRuas(c.id)"
                >
                  {{ c.rotulo }}
                </button>
              </li>
            }
          </ul>
          @if (legenda(); as itens) {
            <app-legenda [titulo]="rotuloCor()" [itens]="itens" />
          } @else {
            <div class="legenda-tempo" role="group" aria-label="Legenda: tempo a pé">
              <strong>Tempo a pé</strong>
              <span class="rampa" [style.background]="gradiente" aria-hidden="true"></span>
              <span class="extremos muted"><span>0 min</span><span>{{ tempoMax() }} min</span></span>
            </div>
          }

          <div aria-live="polite" class="status">
            @if (estado.caminhada.carregando()) {
              <p class="muted"><span class="giro" aria-hidden="true"></span> Calculando as ruas a pé…</p>
            }
          </div>
          @if (estado.caminhada.erro(); as e) {
            <p class="erro" role="alert">{{ e }}</p>
            <button type="button" class="btn sec" (click)="estado.tentarNovamente()">Tentar novamente</button>
          }

          @if (m(); as m) {
            <h3 class="titulo-metricas">Métricas de caminhabilidade</h3>
            <p class="muted nota">Medidas sobre as ruas alcançáveis acima, com os critérios escolhidos.</p>

            <details open>
              <summary>Rede a pé</summary>
              <dl class="numeros">
                <div><dt>Extensão alcançável</dt><dd>{{ distancia(m.rede.extensaoM) }}</dd></div>
                <div><dt>Área alcançável</dt><dd>{{ m.rede.areaKm2 === null ? '—' : decimal(m.rede.areaKm2, 2) + ' km²' }}</dd></div>
                <div>
                  <dt>Pedshed</dt>
                  <dd>{{ pct(m.rede.pedshed) }}</dd>
                </div>
                <div><dt>Cruzamentos</dt><dd>{{ m.rede.cruzamentosPorKm2 === null ? '—' : numero(m.rede.cruzamentosPorKm2) + ' por km²' }}</dd></div>
              </dl>
              <p class="muted nota">
                Pedshed: área alcançada andando pelas ruas ÷ área do círculo que se andaria em linha reta no mesmo tempo. Quanto
                mais perto de 100%, mais direta e conectada é a rede. Cruzamentos: encontros de 3 ou mais ruas.
              </p>
            </details>

            <details>
              <summary>Declividade</summary>
              @if (estado.caminhada.dado()?.elevacao) {
                <dl class="numeros">
                  <div><dt>Média</dt><dd>{{ m.declividade.mediaPct === null ? '—' : decimal(m.declividade.mediaPct, 1) + '%' }}</dd></div>
                  <div><dt>Máxima</dt><dd>{{ m.declividade.maximaPct === null ? '—' : decimal(m.declividade.maximaPct, 1) + '%' }}</dd></div>
                </dl>
                <ng-container *ngTemplateOutlet="barras; context: { $implicit: declividade() }" />
                <p class="muted nota">
                  Desnível entre as pontas de cada trecho ÷ comprimento, com a elevação do SRTM (30 m). Trechos com menos de
                  20 m ficam sem dado. A NBR 9050 limita rampas acessíveis a 8,33%.
                </p>
              } @else {
                <p class="muted">Sem dados de elevação no servidor de rotas.</p>
              }
            </details>

            <details>
              <summary>Ruas no OpenStreetMap</summary>
              <h4>Calçada</h4>
              <ng-container *ngTemplateOutlet="barras; context: { $implicit: osm().calcada }" />
              <h4>Superfície</h4>
              <ng-container *ngTemplateOutlet="barras; context: { $implicit: osm().superficie }" />
              <h4>Iluminação</h4>
              <ng-container *ngTemplateOutlet="barras; context: { $implicit: osm().iluminacao }" />
              <h4>Lisura do piso</h4>
              <ng-container *ngTemplateOutlet="barras; context: { $implicit: osm().lisura }" />
              <dl class="numeros">
                <div><dt>Escadas</dt><dd>{{ distancia(m.osm.escadasM) }}</dd></div>
                <div>
                  <dt>Travessias</dt>
                  <dd>
                    {{ numero(m.osm.travessias.comFaixa) }} com faixa · {{ numero(m.osm.travessias.semaforo) }} com semáforo ·
                    {{ numero(m.osm.travessias.semMarcacao) }} sem marcação · {{ numero(m.osm.travessias.semInfo) }} sem informação
                  </dd>
                </div>
                <div><dt>Guias</dt><dd>{{ numero(m.osm.guias.rebaixada) }} rebaixadas · {{ numero(m.osm.guias.alta) }} altas</dd></div>
                <div><dt>Piso tátil</dt><dd>{{ numero(m.osm.pisoTatil.com) }} com · {{ numero(m.osm.pisoTatil.sem) }} sem</dd></div>
              </dl>
              <p class="muted nota">
                Extensão das ruas alcançáveis por classe, segundo as etiquetas do OpenStreetMap. Elas só existem onde alguém
                mapeou: "sem informação" não quer dizer que falte calçada ou luz.
              </p>
            </details>

            <details>
              <summary>Entorno dos domicílios (Censo 2022)</summary>
              @if (m.censo.cobertura === 0) {
                <p class="muted">
                  O IBGE não levantou o entorno dos setores destas ruas (o levantamento cobre as áreas urbanas).
                </p>
              } @else {
                <table class="censo">
                  <thead>
                    <tr><th scope="col">Faces de quadra</th><th scope="col">Sim</th><th scope="col">Sem informação</th></tr>
                  </thead>
                  <tbody>
                    @for (i of censo(); track i.rotulo) {
                      <tr>
                        <th scope="row">{{ i.rotulo }}<span class="muted base"> · {{ i.base }}</span></th>
                        <td>{{ pct(i.pct) }}</td>
                        <td class="muted">{{ i.semInformacao === null ? 'não se aplica' : pct(i.semInformacao) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
                <h4>Arborização · {{ pct(m.censo.arborizacao.comArvore) }} das faces com árvore</h4>
                <ng-container *ngTemplateOutlet="barras; context: { $implicit: arborizacao() }" />
                <h4>Circulação na via</h4>
                <ng-container *ngTemplateOutlet="barras; context: { $implicit: circulacao() }" />
                <p class="muted nota">
                  Faces de quadra dos {{ numero(m.censo.setores) }} setores censitários que as ruas atravessam, cada setor
                  pesando pelo comprimento de rua alcançável dentro dele. "Sim" é sobre as faces com resposta.
                  @if (m.censo.cobertura < 1) {
                    {{ pct(1 - m.censo.cobertura) }} das ruas ficam em setores sem levantamento do entorno.
                  }
                </p>
              }
            </details>
          }
        }
      </section>
    }

    <ng-template #barras let-fatias>
      <div class="barra" role="img" [attr.aria-label]="descrever(fatias)">
        @for (f of fatias; track f.rotulo) {
          @if (f.f > 0) {
            <span [style.width.%]="f.f * 100" [style.background]="f.cor"></span>
          }
        }
      </div>
      <ul class="fatias">
        @for (f of fatias; track f.rotulo) {
          <li>
            <span class="amostra" [style.background]="f.cor" aria-hidden="true"></span>
            <span class="rot">{{ f.rotulo }}</span>
            <b>{{ pct(f.f) }}</b>
            @if (f.valor) {
              <span class="muted">{{ f.valor }}</span>
            }
          </li>
        }
      </ul>
    </ng-template>
  `,
  styles: `
    :host { display: block; }
    .ape { margin: 0.75rem 0 0.25rem; padding: 0.5rem 0.75rem; border: 1px solid var(--borda); border-radius: 8px; }
    .interruptor { display: flex; align-items: center; gap: 0.5rem; min-height: 44px; cursor: pointer; }
    .interruptor input { width: 20px; height: 20px; accent-color: var(--primaria); }
    .nota { font-size: 0.75rem; margin: 0.25rem 0; }
    .sub { font-size: 0.875rem; margin: 0.5rem 0 0.25rem; padding: 0; }
    .chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      display: inline-flex; align-items: center; min-height: 44px; padding: 0 0.75rem;
      border: 1px solid var(--borda-forte); border-radius: 22px; background: var(--superficie);
      color: var(--texto); font: inherit; font-size: 0.8125rem; cursor: pointer;
    }
    .chip.ativo { border-color: var(--primaria); box-shadow: inset 0 0 0 1px var(--primaria); background: var(--destaque); font-weight: 600; }
    .criterios { border: 0; margin: 0.25rem 0; padding: 0; }
    .criterios legend { font-weight: 600; }
    .criterios label { display: flex; align-items: center; flex-wrap: wrap; gap: 0.4rem; min-height: 40px; font-size: 0.875rem; cursor: pointer; }
    .criterios input { width: 18px; height: 18px; accent-color: var(--primaria); }
    app-legenda { display: block; margin: 0.5rem 0; }
    .legenda-tempo { font-size: 0.8125rem; margin: 0.5rem 0; }
    .rampa { display: block; height: 12px; border-radius: 3px; margin: 0.25rem 0 0.1rem; }
    .extremos { display: flex; justify-content: space-between; font-size: 0.75rem; }
    .status p { margin: 0.5rem 0; font-size: 0.8125rem; }
    .titulo-metricas { font-size: 1rem; margin: 0.75rem 0 0; }
    details { border-top: 1px solid var(--borda); padding: 0.25rem 0; }
    summary { display: flex; align-items: center; min-height: 44px; cursor: pointer; font-weight: 600; font-size: 0.9375rem; }
    h4 { font-size: 0.8125rem; margin: 0.5rem 0 0.25rem; }
    .numeros { display: grid; gap: 0.25rem; margin: 0.25rem 0; }
    .numeros div { display: flex; justify-content: space-between; gap: 0.75rem; font-size: 0.8125rem; }
    .numeros dt { flex: none; color: var(--texto-suave, inherit); }
    .numeros dd { margin: 0; font-weight: 600; text-align: right; }
    .barra { display: flex; height: 12px; border-radius: 3px; overflow: hidden; background: var(--borda); }
    .barra span { display: block; height: 100%; }
    .fatias { list-style: none; margin: 0.25rem 0 0; padding: 0; font-size: 0.8125rem; }
    .fatias li { display: flex; align-items: center; gap: 0.4rem; padding: 1px 0; }
    .fatias .rot { flex: 1; }
    .amostra { width: 12px; height: 12px; border-radius: 2px; flex: none; }
    .censo { width: 100%; border-collapse: collapse; font-size: 0.8125rem; margin: 0.25rem 0; }
    .censo th, .censo td { text-align: left; padding: 0.25rem 0.25rem 0.25rem 0; border-bottom: 1px solid var(--borda); vertical-align: top; }
    .censo td { text-align: right; white-space: nowrap; }
    .censo thead th { font-size: 0.75rem; font-weight: 600; }
    .censo thead th + th { text-align: right; }
    .censo tbody th { font-weight: 400; }
    .base { font-size: 0.75rem; }
    .giro { display: inline-block; width: 14px; height: 14px; border: 3px solid var(--borda-forte); border-top-color: var(--primaria); border-radius: 50%; animation: gira 0.8s linear infinite; vertical-align: middle; }
    @keyframes gira { to { transform: rotate(360deg); } }
  `,
})
export class CaminhadaComponent {
  protected readonly estado = inject(EstadoService);
  protected readonly ritmos = LISTA_RITMOS;
  protected readonly coresRuas = CORES_RUAS;
  protected readonly gradiente = GRADIENTE_TEMPO;
  protected readonly velocidadeRef = decimal(VELOCIDADE_REFERENCIA_KMH, 1);
  protected readonly teto = TETO_CAMINHADA_MIN;
  protected readonly distancia = distancia;
  protected readonly decimal = decimal;
  protected readonly numero = numero;
  protected readonly pct = pct;

  protected readonly r = computed(() => this.estado.rota());
  protected readonly tempoMax = computed(() => tempoMaximoCaminhadaMin(this.r().raio));
  protected readonly m = computed(() => this.estado.caminhada.dado()?.metricas ?? null);

  protected readonly rotuloCor = computed(() => CORES_RUAS.find((c) => c.id === this.r().corRuas)?.rotulo ?? '');
  protected readonly legenda = computed(() => {
    const modo = this.r().corRuas;
    return modo === 'tempo' ? null : legendaRuas(modo);
  });

  protected rotuloRitmo(id: (typeof LISTA_RITMOS)[number]): string {
    const r = RITMOS[id];
    return `${r.rotulo} · ${decimal(r.kmh, r.kmh % 1 ? 1 : 0)} km/h`;
  }

  protected readonly declividade = computed<Fatia[]>(() => {
    const d = this.m()?.declividade;
    if (!d) return [];
    const rotulos = Object.fromEntries(CLASSES_DECLIVIDADE.map((c) => [c.classe, c.rotulo]));
    return fatiasExtensao(
      { ...d.porClasse, sem_dado: d.semDadoM },
      { ...rotulos, sem_dado: 'Sem dado' } as Record<keyof typeof d.porClasse | 'sem_dado', string>,
      { ...CORES_DECLIVIDADE, sem_dado: SEM_DADO },
    );
  });

  protected readonly osm = computed(() => {
    const o = this.m()?.osm;
    if (!o) return { calcada: [], superficie: [], iluminacao: [], lisura: [] };
    return {
      calcada: fatiasExtensao(o.calcada, ROTULOS_CALCADA, CORES_CALCADA),
      superficie: fatiasExtensao(o.superficie, ROTULOS_SUPERFICIE, CORES_SUPERFICIE),
      iluminacao: fatiasExtensao(o.iluminacao, ROTULOS_ILUMINACAO, CORES_ILUMINACAO),
      lisura: fatiasExtensao(o.lisura, ROTULOS_LISURA, CORES_LISURA),
    };
  });

  protected readonly censo = computed(() => {
    const c = this.m()?.censo;
    if (!c) return [];
    return ITENS_ENTORNO.map(({ item, rotulo, base }) => ({ rotulo, base, ...c.itens[item] }));
  });

  protected readonly arborizacao = computed<Fatia[]>(() => {
    const a = this.m()?.censo.arborizacao;
    if (!a) return [];
    return fatiasFracao(
      a,
      { nenhuma: 'Nenhuma árvore', de1a2: '1 ou 2 árvores', de3a4: '3 ou 4 árvores', cincoOuMais: '5 ou mais árvores' },
      CORES_ARBORIZACAO,
    );
  });

  protected readonly circulacao = computed<Fatia[]>(() => {
    const c = this.m()?.censo.circulacao;
    if (!c) return [];
    return fatiasFracao(
      c,
      {
        pesada: 'Passam caminhões ou ônibus',
        leve: 'Até carros e vans',
        pedestre: 'Só pedestres, bicicletas ou motos',
        aquavia: 'Via aquática',
      },
      CORES_CIRCULACAO,
    );
  });

  protected descrever(fatias: readonly Fatia[]): string {
    return fatias.map((f) => `${f.rotulo}: ${pct(f.f)}`).join('; ');
  }
}
