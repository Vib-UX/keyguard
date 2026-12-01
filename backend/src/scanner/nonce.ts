import type { ExtractedSignature } from "./signatures.ts";

export type NonceAnalysis = {
  sig_count: number;
  unique_r: number;
  duplicate_r: Array<{ r: string; count: number; txids: string[] }>;
  lsb_skew: {
    bits: number;
    ones_ratio: number[];
    stuck_bits: number[];
    low6_mode: string | null;
    low6_mode_ratio: number;
    flagged: boolean;
  };
  lattice_threshold: number;
  lattice_feasible: boolean;
  nonce_bias_risk: "low" | "medium" | "high" | "critical";
};

const LATTICE_THRESHOLD = 55;

function bitOnes(hex: string, bit: number): boolean {
  const bytes = hex.padStart(64, "0");
  const byteIndex = 31 - Math.floor(bit / 8);
  const mask = 1 << (bit % 8);
  return (Number.parseInt(bytes.slice(byteIndex * 2, byteIndex * 2 + 2), 16) & mask) !== 0;
}

function lowBits(hex: string, bits: number): number {
  const last = Number.parseInt(hex.slice(-2), 16);
  return last & ((1 << bits) - 1);
}

export function analyzeNonces(signatures: ExtractedSignature[]): NonceAnalysis {
  const byR = new Map<string, ExtractedSignature[]>();
  for (const sig of signatures) {
    const list = byR.get(sig.r) ?? [];
    list.push(sig);
    byR.set(sig.r, list);
  }
  const duplicate_r = [...byR.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([r, list]) => ({ r, count: list.length, txids: list.map((s) => s.txid) }));

  const n = signatures.length;
  const ones_ratio: number[] = [];
  const stuck_bits: number[] = [];
  for (let bit = 0; bit < 8; bit++) {
    const ones = signatures.filter((s) => bitOnes(s.r, bit)).length;
    const ratio = n === 0 ? 0.5 : ones / n;
    ones_ratio.push(Number(ratio.toFixed(3)));
    if (n >= 8 && (ratio <= 0.12 || ratio >= 0.88)) stuck_bits.push(bit);
  }

  const low6 = new Map<number, number>();
  for (const sig of signatures) {
    const v = lowBits(sig.r, 6);
    low6.set(v, (low6.get(v) ?? 0) + 1);
  }
  let mode: number | null = null;
  let modeCount = 0;
  for (const [value, count] of low6) {
    if (count > modeCount) {
      mode = value;
      modeCount = count;
    }
  }
  const low6_mode_ratio = n === 0 ? 0 : modeCount / n;
  const flagged = stuck_bits.length > 0 || (n >= 12 && low6_mode_ratio >= 0.45);

  const lattice_feasible = n >= LATTICE_THRESHOLD && (flagged || duplicate_r.length > 0 || n >= 52);
  let nonce_bias_risk: NonceAnalysis["nonce_bias_risk"] = "low";
  if (duplicate_r.length > 0) nonce_bias_risk = "critical";
  else if (lattice_feasible && flagged) nonce_bias_risk = "high";
  else if (n >= LATTICE_THRESHOLD) nonce_bias_risk = "medium";
  else if (flagged) nonce_bias_risk = "medium";

  return {
    sig_count: n,
    unique_r: byR.size,
    duplicate_r,
    lsb_skew: {
      bits: 6,
      ones_ratio,
      stuck_bits,
      low6_mode: mode === null ? null : mode.toString(2).padStart(6, "0"),
      low6_mode_ratio: Number(low6_mode_ratio.toFixed(3)),
      flagged,
    },
    lattice_threshold: LATTICE_THRESHOLD,
    lattice_feasible,
    nonce_bias_risk,
  };
}
