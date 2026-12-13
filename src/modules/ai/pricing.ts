/** USD per juta token (input, output). */
const PRICES: Record<string, readonly [number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-sonnet-5-5': [2, 10],
  'claude-opus-5-5': [4, 20],
};
/** Model yang tidak dikenal dihitung mahal agar pagar anggaran tetap aman. */
const FALLBACK = [5, 25] as const;

export interface TokenUsage {
  input: number;
  output: number;
}

/** Batas atas biaya dalam mikro-USD: cache dihitung harga input penuh. USD/juta token = mikro-USD/token. */
export function costMicroUsd(model: string, { input, output }: TokenUsage): number {
  const [inPrice, outPrice] = PRICES[model] ?? FALLBACK;
  return Math.ceil(input * inPrice + output * outPrice);
}
