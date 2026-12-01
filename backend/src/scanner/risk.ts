import type { AddressType } from "./address.ts";
import type { NonceAnalysis } from "./nonce.ts";

export type RiskProfile = {
  quantum_risk: "low" | "medium" | "high";
  nonce_bias_risk: NonceAnalysis["nonce_bias_risk"];
  exposed_pubkey: boolean;
  address_reuse: boolean;
  sig_count: number;
  overall_score: number;
  overall_label: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  recommended_actions: string[];
};

export function scoreRisk(input: {
  type: AddressType;
  spentCount: number;
  txCount: number;
  exposedPubkey: boolean;
  nonce: NonceAnalysis;
}): RiskProfile {
  const address_reuse = input.txCount > 1 && input.spentCount > 0;
  let quantum_risk: RiskProfile["quantum_risk"] = "low";
  if (input.type === "p2tr" || input.exposedPubkey) quantum_risk = address_reuse ? "high" : "medium";
  if (input.exposedPubkey && input.nonce.sig_count >= 1) quantum_risk = "high";

  let overall_score = 12;
  if (quantum_risk === "medium") overall_score += 22;
  if (quantum_risk === "high") overall_score += 38;
  if (input.nonce.nonce_bias_risk === "medium") overall_score += 18;
  if (input.nonce.nonce_bias_risk === "high") overall_score += 28;
  if (input.nonce.nonce_bias_risk === "critical") overall_score += 40;
  if (input.nonce.lattice_feasible) overall_score += 10;
  if (address_reuse) overall_score += 8;
  overall_score = Math.min(100, overall_score);

  let overall_label: RiskProfile["overall_label"] = "LOW";
  if (overall_score >= 80) overall_label = "CRITICAL";
  else if (overall_score >= 60) overall_label = "HIGH";
  else if (overall_score >= 35) overall_label = "MEDIUM";

  const recommended_actions: string[] = [];
  if (input.nonce.duplicate_r.length) {
    recommended_actions.push("Stop using this key immediately: duplicate r values indicate nonce reuse and can leak the private key.");
  }
  if (input.nonce.lattice_feasible || input.nonce.lsb_skew.flagged) {
    recommended_actions.push("Verify hardware-wallet firmware and sweep funds if this address signed during the Dec 2026 Ledger RNG window.");
  }
  if (input.exposedPubkey || address_reuse) {
    recommended_actions.push("Sweep remaining funds to a fresh unused address so the public key is not left exposed.");
  }
  recommended_actions.push("Prefer a new Taproot receive address for every payment and keep firmware on a patched release.");
  recommended_actions.push("Track post-quantum migration: Bittensor validators already use ML-DSA-44; Bitcoin PQ spend paths are still emerging.");

  return {
    quantum_risk,
    nonce_bias_risk: input.nonce.nonce_bias_risk,
    exposed_pubkey: input.exposedPubkey,
    address_reuse,
    sig_count: input.nonce.sig_count,
    overall_score,
    overall_label,
    recommended_actions,
  };
}
