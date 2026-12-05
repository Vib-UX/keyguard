import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { probeAll, routeChat } from "../src/router/stream.ts";
import { estimateCost, usdToSats } from "../src/router/telemetry.ts";

describe("multi-subnet router mock mode", () => {
  it("routes with lowest-ttft and reports telemetry", async () => {
    const result = await routeChat({
      messages: [{ role: "user", content: "audit this address" }],
      policy: "lowest-ttft",
      maxTokens: 64,
      btcUsd: 100000,
      failoverTtftMs: 2500,
      forceMock: true,
    });
    assert.equal(result.telemetry.mode, "mock");
    assert.ok(result.telemetry.ttft_ms > 0);
    assert.ok(result.text.includes("KeyGuard"));
  });

  it("honors tee-only by skipping non-TEE engy", async () => {
    const result = await routeChat({
      messages: [{ role: "user", content: "tee please" }],
      policy: "tee-only",
      maxTokens: 32,
      btcUsd: 100000,
      failoverTtftMs: 2500,
      forceMock: true,
    });
    assert.equal(result.telemetry.tee, true);
    assert.notEqual(result.telemetry.netuid, 53);
  });

  it("probes all three inference subnets", async () => {
    const probes = await probeAll(100000, true);
    assert.equal(probes.length, 3);
    assert.deepEqual(
      probes.map((p) => p.netuid).sort((a, b) => a - b),
      [4, 53, 64],
    );
  });

  it("converts USD cost into sats", () => {
    const usd = estimateCost(1000, 1000, 0.04, 0.146);
    assert.ok(usd > 0);
    assert.ok(usdToSats(usd, 100000) >= 1);
  });
});
