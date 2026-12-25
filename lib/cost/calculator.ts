import { getPrice } from './pricing';

export interface CostInput { model: string; provider: string; inputTokens: number; outputTokens: number; }
export function calculateCost({ model, provider, inputTokens, outputTokens }: CostInput): number {
  const p = getPrice(model, provider);
  return inputTokens * p.input + outputTokens * p.output;
}
