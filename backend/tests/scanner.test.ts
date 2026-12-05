import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { detectAddress } from "../src/scanner/address.ts";
import { analyzeNonces } from "../src/scanner/nonce.ts";
import { parseDerSignature, extractFromInput } from "../src/scanner/signatures.ts";
import { scanFixture } from "../src/scanner/scan.ts";
import { scoreRisk } from "../src/scanner/risk.ts";

describe("address detection", () => {
  it("detects mainnet taproot, segwit, and legacy", () => {
    assert.equal(detectAddress("bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297").type, "p2tr");
    assert.equal(detectAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq").type, "p2wpkh");
    assert.equal(detectAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa").type, "p2pkh");
  });

  it("detects testnet and signet prefixes", () => {
    assert.equal(detectAddress("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx").network, "testnet");
    assert.equal(detectAddress("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", "signet").network, "signet");
  });
});

describe("signature extraction", () => {
  it("parses a DER ECDSA signature", () => {
    const der =
      "3045022100aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0220bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb01";
    const parsed = parseDerSignature(der);
    assert.ok(parsed);
    assert.equal(parsed?.r, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    assert.equal(parsed?.s, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
  });

  it("extracts a schnorr witness signature", () => {
    const r = "11".repeat(32);
    const s = "22".repeat(32);
    const found = extractFromInput("abc", 0, undefined, [r + s]);
    assert.equal(found.length, 1);
    assert.equal(found[0].scheme, "schnorr");
    assert.equal(found[0].r, r);
  });
});

describe("nonce analysis and fixture scan", () => {
  it("flags duplicate r as critical", () => {
    const sigs = [
      { txid: "a", vin: 0, scheme: "schnorr" as const, r: "aa".repeat(32), s: "11".repeat(32), source: "witness" as const },
      { txid: "b", vin: 0, scheme: "schnorr" as const, r: "aa".repeat(32), s: "22".repeat(32), source: "witness" as const },
    ];
    const nonce = analyzeNonces(sigs);
    assert.equal(nonce.duplicate_r.length, 1);
    assert.equal(nonce.nonce_bias_risk, "critical");
  });

  it("loads the offline demo fixture with 58 signatures", () => {
    const scan = scanFixture();
    assert.equal(scan.source, "fixture");
    assert.equal(scan.signatures.length, 58);
    assert.equal(scan.risk.exposed_pubkey, true);
    assert.ok(scan.nonce.duplicate_r.length >= 1);
    const risk = scoreRisk({
      type: "p2tr",
      spentCount: 58,
      txCount: 60,
      exposedPubkey: true,
      nonce: scan.nonce,
    });
    assert.ok(risk.overall_score >= 60);
  });
});
