import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex } from "../src/scanner/hex.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function msg(i: number): Uint8Array {
  return sha256(new TextEncoder().encode(`keyguard-fixture-${i}`));
}

const priv = sha256(new TextEncoder().encode("keyguard-demo-fixture-not-a-wallet"));
const pub = schnorr.getPublicKey(priv);
const signatures = [];

for (let i = 0; i < 58; i++) {
  const sig = schnorr.sign(msg(i), priv);
  const hex = bytesToHex(sig);
  signatures.push({
    txid: `fixture${i.toString(16).padStart(60, "0")}`,
    vin: 0,
    scheme: "schnorr" as const,
    r: hex.slice(0, 64),
    s: hex.slice(64, 128),
    sighash: "00",
    pubkey: bytesToHex(pub),
    source: "witness" as const,
  });
}

// Force a duplicate-r pair by copying the first nonce challenge into signature 7.
signatures[7] = { ...signatures[0], txid: `fixture${(7).toString(16).padStart(60, "0")}` };

const fixture = {
  address: "tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c",
  note: "Synthetic demo fixture. Not a funded wallet.",
  stats: {
    tx_count: 60,
    funded_txo_count: 12,
    spent_txo_count: 58,
    balance_sats: 125000,
  },
  pubkey: bytesToHex(pub),
  signatures,
};

writeFileSync(join(root, "src/fixtures/demo-address.json"), JSON.stringify(fixture, null, 2));
console.log("wrote fixture", fixture.address, "sigs", signatures.length, "secp", secp256k1.CURVE.n.toString(16).slice(0, 8));
