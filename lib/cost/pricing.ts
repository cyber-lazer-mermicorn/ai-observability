export const PRICING: Record<string, { input: number; output: number }> = {
  'openai:gpt-4o': { input: 0.0000025, output: 0.00001 },
  'openai:gpt-4o-mini': { input: 0.00000015, output: 0.0000006 },
};

export function getPrice(model: string, provider: string) {
  return PRICING[`${provider}:${model}`] ?? { input: 0, output: 0 };
}
