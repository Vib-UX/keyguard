import { detectAddress, type Network } from "./address.ts";
import { fetchAddress, fetchAddressTxs, type EsploraTx } from "./esplora.ts";
import { analyzeNonces } from "./nonce.ts";
import { scoreRisk, type RiskProfile } from "./risk.ts";
import { extractFromInput, type ExtractedSignature } from "./signatures.ts";
import demoFixture from "../fixtures/demo-address.json" with { type: "json" };

export type ScanResult = {
  source: "live" | "fixture";
  address: string;
  network: Network;
  address_type: string;
  stats: {
    tx_count: number;
    funded_txo_count: number;
    spent_txo_count: number;
    balance_sats: number;
  };
  signatures: ExtractedSignature[];
  nonce: ReturnType<typeof analyzeNonces>;
  risk: RiskProfile;
  notes: string[];
};

function signaturesFromTxs(address: string, txs: EsploraTx[]): { signatures: ExtractedSignature[]; pubkey?: string } {
  const signatures: ExtractedSignature[] = [];
  let pubkey: string | undefined;
  for (const tx of txs) {
    tx.vin.forEach((vin, index) => {
      if (vin.prevout?.scriptpubkey_address !== address) return;
      const extracted = extractFromInput(tx.txid, index, vin.scriptsig, vin.witness);
      for (const sig of extracted) {
        signatures.push(sig);
        if (sig.pubkey) pubkey = sig.pubkey;
      }
    });
  }
  return { signatures, pubkey };
}

function taprootOutputKey(txs: EsploraTx[], address: string): string | undefined {
  for (const tx of txs) {
    for (const vin of tx.vin) {
      if (vin.prevout?.scriptpubkey_address === address && vin.prevout.scriptpubkey?.startsWith("5120")) {
        return vin.prevout.scriptpubkey.slice(4);
      }
    }
  }
  return undefined;
}

export async function scanAddress(opts: {
  address: string;
  network?: Network;
  fixture?: boolean;
}): Promise<ScanResult> {
  if (opts.fixture || opts.address === demoFixture.address) {
    return scanFixture();
  }

  const info = detectAddress(opts.address, opts.network);
  const snapshot = await fetchAddress(info.network, info.address);
  const txs = await fetchAddressTxs(info.network, info.address);
  const { signatures, pubkey } = signaturesFromTxs(info.address, txs);
  const taprootKey = info.type === "p2tr" ? taprootOutputKey(txs, info.address) : undefined;
  const spent = snapshot.chain_stats.spent_txo_count + snapshot.mempool_stats.spent_txo_count;
  const txCount = snapshot.chain_stats.tx_count + snapshot.mempool_stats.tx_count;
  const exposed = Boolean(pubkey || taprootKey || (info.type === "p2tr" && txCount > 0) || (info.type !== "p2tr" && spent > 0));
  const nonce = analyzeNonces(signatures);
  const risk = scoreRisk({
    type: info.type,
    spentCount: spent,
    txCount,
    exposedPubkey: exposed,
    nonce,
  });
  const notes = [
    "Live scan uses public Mempool.space / Esplora data. KeyGuard never requests a private key.",
    info.type === "p2tr"
      ? "Taproot outputs publish the x-only key on-chain, so quantum exposure begins when the output is created."
      : "P2PKH and P2WPKH hashes hide the public key until the first spend.",
  ];
  if (signatures.length === 0 && spent > 0) {
    notes.push("Spends were found but signatures could not be parsed from the fetched pages.");
  }

  return {
    source: "live",
    address: info.address,
    network: info.network,
    address_type: info.type,
    stats: {
      tx_count: txCount,
      funded_txo_count: snapshot.chain_stats.funded_txo_count,
      spent_txo_count: spent,
      balance_sats: snapshot.chain_stats.funded_txo_sum - snapshot.chain_stats.spent_txo_sum,
    },
    signatures,
    nonce,
    risk,
    notes,
  };
}

export function scanFixture(): ScanResult {
  const signatures = demoFixture.signatures as ExtractedSignature[];
  const nonce = analyzeNonces(signatures);
  const risk = scoreRisk({
    type: "p2tr",
    spentCount: demoFixture.stats.spent_txo_count,
    txCount: demoFixture.stats.tx_count,
    exposedPubkey: true,
    nonce,
  });
  return {
    source: "fixture",
    address: demoFixture.address,
    network: "testnet",
    address_type: "p2tr",
    stats: demoFixture.stats,
    signatures,
    nonce,
    risk,
    notes: [
      "Offline demo fixture for judge testing. Signatures are synthetic and do not belong to a live wallet.",
      "The fixture models an exposed Taproot key, address reuse, one duplicate-r pair, and 58 signatures.",
    ],
  };
}

export function fixtureAddress(): string {
  return demoFixture.address;
}
