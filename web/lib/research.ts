// Fixed figures from the harvester study of 17 Dec 2026 (harvester/RESULTS.md):
// three small local models, 60 prompts, 3 samples each, temperature 0.7.

export type ModelResult = {
  model: string;
  mentions: number;
  missing: number;
  rate: string;
  ci: string;
  python: string;
  node: string;
  names: number;
};

export const MODELS: ModelResult[] = [
  { model: "qwen3.5:4b", mentions: 336, missing: 44, rate: "13.1%", ci: "9.9–17.1%", python: "9.8%", node: "16.2%", names: 40 },
  { model: "llama3.2:3b", mentions: 238, missing: 18, rate: "7.6%", ci: "4.8–11.6%", python: "5.0%", node: "10.1%", names: 16 },
  { model: "gemma3:4b", mentions: 300, missing: 24, rate: "8.0%", ci: "5.4–11.6%", python: "4.5%", node: "11.7%", names: 20 },
];

/** Every model together, by prompt language. */
export const BY_LANGUAGE = { node: "13.0%", python: "6.6%" };

export const pct = (s: string) => Number.parseFloat(s);
