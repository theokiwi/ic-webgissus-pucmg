import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeslizanteComponent } from './deslizante.component';

describe('DeslizanteComponent', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function criar() {
    const f = TestBed.createComponent(DeslizanteComponent);
    f.componentRef.setInput('rotulo', 'Velocidade');
    f.componentRef.setInput('valor', 5.1);
    f.componentRef.setInput('min', 3);
    f.componentRef.setInput('max', 6);
    f.componentRef.setInput('passo', 0.1);
    f.componentRef.setInput('marcas', [{ valor: 3, rotulo: 'Lento' }, { valor: 6, rotulo: 'Rápido' }]);
    f.componentRef.setInput('formatar', (v: number) => `${v} km/h`);
    const saidas: number[] = [];
    f.componentInstance.mudar.subscribe((v) => saidas.push(v));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const range = el.querySelector('input')!;
    const mexer = (v: number, evento: 'input' | 'change') => {
      range.value = String(v);
      range.dispatchEvent(new Event(evento));
      f.detectChanges();
    };
    return { el, range, saidas, mexer };
  }

  it('mostra o valor durante o arrasto, mas só avisa ao soltar', () => {
    const { el, saidas, mexer } = criar();
    mexer(4.2, 'input');
    vi.advanceTimersByTime(1000);
    expect(el.querySelector('output')!.textContent).toBe('4.2 km/h');
    expect(saidas).toEqual([]);
    mexer(4.2, 'change');
    vi.advanceTimersByTime(300);
    expect(saidas).toEqual([4.2]);
  });

  it('setas seguidas do teclado viram um aviso só', () => {
    const { saidas, mexer } = criar();
    for (const v of [5, 4.9, 4.8]) mexer(v, 'change');
    vi.advanceTimersByTime(300);
    expect(saidas).toEqual([4.8]);
  });

  it('a marca leva ao valor dela e o leitor de tela ouve o valor formatado', () => {
    const { el, range, saidas } = criar();
    expect(range.getAttribute('aria-valuetext')).toBe('5.1 km/h');
    el.querySelector<HTMLButtonElement>('.marcas button')!.click();
    vi.advanceTimersByTime(300);
    expect(saidas).toEqual([3]);
  });
});
