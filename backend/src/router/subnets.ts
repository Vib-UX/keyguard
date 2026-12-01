export type SubnetId = "sn64" | "sn53" | "sn4";
export type RoutingPolicy = "lowest-ttft" | "lowest-cost" | "tee-only";

export type SubnetSpec = {
  id: SubnetId;
  netuid: number;
  name: string;
  baseUrl: string;
  tee: boolean;
  envKey: "CHUTES_API_KEY" | "ENGY_API_KEY" | "TARGON_API_KEY";
  defaultModel: string;
  usdPerMillionIn: number;
  usdPerMillionOut: number;
};

export const SUBNETS: SubnetSpec[] = [
  {
    id: "sn64",
    netuid: 64,
    name: "Chutes",
    baseUrl: "https://llm.chutes.ai/v1",
    tee: true,
    envKey: "CHUTES_API_KEY",
    defaultModel: process.env.CHUTES_MODEL ?? "google/gemma-4-26B-A4B-it-TEE",
    usdPerMillionIn: 0.04,
    usdPerMillionOut: 0.146,
  },
  {
    id: "sn53",
    netuid: 53,
    name: "engy",
    baseUrl: "https://api.engy.ai/v1",
    tee: false,
    envKey: "ENGY_API_KEY",
    defaultModel: process.env.ENGY_MODEL ?? "qwen4-35b-a3b",
    usdPerMillionIn: 0.042,
    usdPerMillionOut: 0.252,
  },
  {
    id: "sn4",
    netuid: 4,
    name: "Targon",
    baseUrl: "https://api.targon.com/v1",
    tee: true,
    envKey: "TARGON_API_KEY",
    defaultModel: process.env.TARGON_MODEL ?? "deepseek-ai/DeepSeek-R1",
    usdPerMillionIn: 0.3,
    usdPerMillionOut: 0.9,
  },
];

export function apiKeyFor(spec: SubnetSpec): string {
  return process.env[spec.envKey] ?? "";
}

export function liveMode(): boolean {
  return SUBNETS.some((s) => apiKeyFor(s));
}
