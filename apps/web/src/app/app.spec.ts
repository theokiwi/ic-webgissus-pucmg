import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('cria o componente raiz', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('abre na busca e separa visão geral, mapa e análise', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const clicar = (seletor: string, texto: string) => {
      const botao = Array.from(el.querySelectorAll<HTMLElement>(seletor))
        .find(b => b.textContent.trim() === texto);
      expect(botao).toBeDefined();
      botao!.click();
      fixture.detectChanges();
    };
    expect(el.querySelector('#busca-lugar')).toBeTruthy();
    expect(el.querySelector('.resumo')).toBeNull();
    clicar('nav a', 'Dados de MGDados');
    expect(el.querySelector('h1')?.textContent).toContain('Dados de Minas Gerais');
    expect(el.querySelector('.resumo')).toBeTruthy();
    clicar('.modos button', 'Mapa');
    expect(el.querySelectorAll('.abas button')).toHaveLength(4);
    expect(el.querySelector('.chave summary')?.textContent).toContain('Legenda');
    clicar('.modos button', 'Análise');
    expect(el.querySelector('#titulo-lista')?.textContent).toContain('Ranking');
    // as chamadas iniciais à API existem, mas não precisam ser respondidas aqui
    TestBed.inject(HttpTestingController).match(() => true);
  });
});
