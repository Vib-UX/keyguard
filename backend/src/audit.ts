import { config } from "./config.ts";
import { fetchBtcUsd } from "./scanner/esplora.ts";
import { scanAddress, type ScanResult } from "./scanner/scan.ts";
import type { Network } from "./scanner/address.ts";
import { runLatticeDemo, runQuantumSim } from "./quantum/run.ts";
import { probeAll, routeChat, type RouteResult } from "./router/stream.ts";
import type { RoutingPolicy } from "./router/subnets.ts";
import type { Caveats } from "./l402/macaroon.ts";

export type AuditReport = {
  scan: ScanResult;
  quantum: unknown;
  lattice: unknown;
  inference: RouteResult;
  probes: unknown;
  checklist: string[];
  receipt: {
    sats_spent: number;
    payment_hash?: string;
    subnet: string;
    ttft_ms: number;
    tokens: number;
  };
};

function localChecklist(scan: ScanResult): string[] {
  return [
    "Update hardware wallet firmware and confirm the device is not on the Dec 2026 vulnerable Ledger OS build.",
    "Sweep funds to a fresh non-reused Taproot address that has never signed.",
    `Monitor PQ migration readiness. Current overall risk: ${scan.risk.overall_label} (${scan.risk.overall_score}/100).`,
    ...scan.risk.recommended_actions,
  ];
}

export async function runAudit(opts: {
  address: string;
  network?: Network;
  fixture?: boolean;
  policy?: RoutingPolicy;
  caveats?: Caveats;
}): Promise<AuditReport> {
  const scan = await scanAddress({ address: opts.address, network: opts.network, fixture: opts.fixture });
  const [quantum, lattice, btcUsd] = await Promise.all([runQuantumSim(), runLatticeDemo(), fetchBtcUsd()]);
  const policy = (opts.caveats?.routingPolicy as RoutingPolicy) || opts.policy || "lowest-ttft";
  const prompt = [
    "Write a concise Bitcoin address security audit.",
    `Address ${scan.address} (${scan.address_type}, ${scan.network}).`,
    `Risk ${scan.risk.overall_label} score ${scan.risk.overall_score}.`,
    `Exposed pubkey: ${scan.risk.exposed_pubkey}. Signatures: ${scan.nonce.sig_count}.`,
    `Duplicate r: ${scan.nonce.duplicate_r.length}. LSB skew: ${scan.nonce.lsb_skew.flagged}.`,
    "Return a 3-step migration checklist.",
  ].join(" ");

  const inference = await routeChat({
    messages: [
      { role: "system", content: "You are KeyGuard, a Bitcoin security auditor. Be precise and conservative." },
      { role: "user", content: prompt },
    ],
    policy,
    allowedSubnets: opts.caveats?.allowedSubnets,
    maxTokens: opts.caveats?.maxTokens ?? config.defaultMaxTokens,
    btcUsd,
    failoverTtftMs: config.failoverTtftMs,
  });
  const probes = await probeAll(btcUsd);
  return {
    scan,
    quantum,
    lattice,
    inference,
    probes,
    checklist: localChecklist(scan),
    receipt: {
      sats_spent: config.auditPriceSats,
      payment_hash: opts.caveats?.paymentHash,
      subnet: `SN${inference.telemetry.netuid} ${inference.telemetry.subnet}`,
      ttft_ms: inference.telemetry.ttft_ms,
      tokens: inference.telemetry.output_tokens,
    },
  };
}
