/** Posição e cor aproximadas do sol pela hora local, para o 3D leve (só visual: não usa a data nem a latitude exata). */
export interface LuzDoDia {
  /** Rumo do sol em graus (0 = norte). */
  azimute: number;
  /** Ângulo a partir do zênite (0 = a pino, 90 = no horizonte). */
  zenite: number;
  cor: string;
  intensidade: number;
  ceu: string;
  horizonte: string;
  /** Brilho máximo da imagem de satélite (0–1). */
  brilho: number;
}

const misturar = (a: readonly number[], b: readonly number[], t: number): string =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(', ')})`;

/** Em Minas o sol nasce a leste, passa pelo norte ao meio-dia e se põe a oeste. */
export function luzDoDia(hora: number): LuzDoDia {
  const altura = Math.max(0, Math.sin((Math.PI * (hora - 5.5)) / 13));
  const dia = Math.min(1, altura / 0.6);
  return {
    azimute: (90 - (hora - 6) * 15 + 360) % 360,
    zenite: 85 - 65 * altura,
    cor: misturar([255, 170, 110], [255, 255, 255], dia),
    intensidade: 0.18 + 0.12 * dia,
    ceu: misturar([38, 52, 92], [120, 176, 226], dia),
    horizonte: misturar([244, 168, 120], [226, 237, 245], dia),
    brilho: 0.45 + 0.55 * dia,
  };
}
