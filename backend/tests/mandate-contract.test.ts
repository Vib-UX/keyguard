import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

describe("Solidity spend-cap contracts", () => {
  it("AgentMandate declares OverCap", () => {
    const src = readFileSync(join(process.cwd(), "../contracts/AgentMandate.sol"), "utf8");
    assert.match(src, /error OverCap/);
    assert.match(src, /function spend/);
  });

  it("InferenceGate logs receipts and forwards OverCap", () => {
    const src = readFileSync(join(process.cwd(), "../contracts/InferenceGate.sol"), "utf8");
    assert.match(src, /ReceiptLogged/);
    assert.match(src, /preimageHash/);
    assert.match(src, /subnetId/);
    assert.match(src, /error OverCap/);
  });
});
