import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const backendRoot = join(here, "..");
export const repoRoot = join(backendRoot, "..");

export function loadEnv(): void {
  for (const file of [join(repoRoot, ".env"), join(backendRoot, ".env")]) {
    try {
      const text = readFileSync(file, "utf8");
      for (const line of text.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq < 0) continue;
        const key = trimmed.slice(0, eq).trim();
        const value = trimmed.slice(eq + 1).trim();
        if (process.env[key] === undefined) process.env[key] = value;
      }
    } catch {
      // optional
    }
  }
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  demo: process.env.KEYGUARD_DEMO !== "0",
  macaroonRoot: process.env.L402_ROOT_KEY ?? "keyguard-demo-macaroon-root-key-32b",
  auditPriceSats: Number(process.env.AUDIT_PRICE_SATS ?? 42),
  defaultSatCap: Number(process.env.DEFAULT_SAT_CAP ?? 500),
  defaultMaxTokens: Number(process.env.DEFAULT_MAX_TOKENS ?? 800),
  btcUsdFallback: Number(process.env.BTC_USD_FALLBACK ?? 100000),
  failoverTtftMs: Number(process.env.FAILOVER_TTFT_MS ?? 2500),
  chutesKey: process.env.CHUTES_API_KEY ?? "",
  engyKey: process.env.ENGY_API_KEY ?? "",
  targonKey: process.env.TARGON_API_KEY ?? "",
  chutesModel: process.env.CHUTES_MODEL ?? "google/gemma-4-26B-A4B-it-TEE",
  engyModel: process.env.ENGY_MODEL ?? "qwen4-35b-a3b",
  targonModel: process.env.TARGON_MODEL ?? "deepseek-ai/DeepSeek-R1",
};
