export type Telemetry = {
  subnet: string;
  netuid: number;
  model: string;
  mode: "live" | "mock";
  ttft_ms: number;
  tpot_ms: number;
  tokens_per_sec: number;
  output_tokens: number;
  input_tokens: number;
  cost_usd: number;
  cost_sats: number;
  tee: boolean;
  error?: string;
};

export function usdToSats(usd: number, btcUsd: number): number {
  if (btcUsd <= 0) return 0;
  return Math.max(1, Math.round((usd / btcUsd) * 1e8));
}

export function estimateCost(inputTokens: number, outputTokens: number, usdIn: number, usdOut: number): number {
  return (inputTokens * usdIn + outputTokens * usdOut) / 1_000_000;
}

export function mockTelemetry(subnet: string, netuid: number, model: string, tee: boolean, ttft: number, tpot: number, tokens: number, usd: number, btcUsd: number): Telemetry {
  return {
    subnet,
    netuid,
    model,
    mode: "mock",
    ttft_ms: ttft,
    tpot_ms: tpot,
    tokens_per_sec: Number((1000 / tpot).toFixed(2)),
    output_tokens: tokens,
    input_tokens: 180,
    cost_usd: usd,
    cost_sats: usdToSats(usd, btcUsd),
    tee,
  };
}
