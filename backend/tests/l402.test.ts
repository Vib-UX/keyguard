import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mintMacaroon, verifyMacaroon } from "../src/l402/macaroon.ts";
import { DemoIssuer } from "../src/l402/issuer.ts";
import { paymentHashOf, redeemL402 } from "../src/l402/redeem.ts";
import { MandateBook } from "../src/mandate.ts";

const root = Buffer.from("keyguard-demo-macaroon-root-key-32b");

describe("L402 macaroon and preimage", () => {
  it("mints, verifies, and redeems a demo payment", () => {
    const issuer = new DemoIssuer();
    const invoice = issuer.create(42, "audit");
    const token = mintMacaroon(root, "id1", {
      paymentHash: invoice.paymentHash,
      satCap: 500,
      maxTokens: 800,
      allowedSubnets: ["sn64", "sn53", "sn4"],
      routingPolicy: "lowest-ttft",
      invoiceSats: 42,
      expires: Math.floor(Date.now() / 1000) + 60,
    });
    const caveats = verifyMacaroon(root, token);
    assert.equal(caveats.satCap, 500);
    assert.equal(caveats.routingPolicy, "lowest-ttft");
    const preimage = issuer.preimageFor(invoice.paymentHash);
    assert.ok(preimage);
    assert.equal(paymentHashOf(preimage!), invoice.paymentHash);
    const redeemed = redeemL402(root, `L402 ${token}:${preimage}`);
    assert.equal(redeemed.caveats.paymentHash, invoice.paymentHash);
  });

  it("rejects a wrong preimage", () => {
    const issuer = new DemoIssuer();
    const invoice = issuer.create(42, "audit");
    const token = mintMacaroon(root, "id2", {
      paymentHash: invoice.paymentHash,
      satCap: 500,
      maxTokens: 800,
      allowedSubnets: ["sn64"],
      routingPolicy: "tee-only",
      invoiceSats: 42,
      expires: Math.floor(Date.now() / 1000) + 60,
    });
    assert.throws(() => redeemL402(root, `L402 ${token}:${"11".repeat(32)}`));
  });
});

describe("AgentMandate spend cap", () => {
  it("records spends under the cap and reverts OverCap", () => {
    const book = new MandateBook(500);
    assert.equal(book.spend("a", 50), 450);
    assert.throws(() => book.spend("b", 451), /OverCap/);
    assert.equal(book.spentSats, 50);
  });
});
