import cors from "cors";
import express from "express";
import { randomBytes } from "node:crypto";
import { config, loadEnv } from "./config.ts";
import { runAudit } from "./audit.ts";
import { DemoIssuer, createLndInvoice } from "./l402/issuer.ts";
import { mintMacaroon } from "./l402/macaroon.ts";
import { redeemL402 } from "./l402/redeem.ts";
import { scanAddress, fixtureAddress, scanFixture } from "./scanner/scan.ts";
import type { Network } from "./scanner/address.ts";
import { probeAll, routeChat } from "./router/stream.ts";
import type { RoutingPolicy } from "./router/subnets.ts";
import { liveMode, SUBNETS } from "./router/subnets.ts";
import { fetchBtcUsd } from "./scanner/esplora.ts";
import { runLatticeDemo, runQuantumSim } from "./quantum/run.ts";
import { MandateBook } from "./mandate.ts";

loadEnv();

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const rootKey = Buffer.from(config.macaroonRoot);
const demoIssuer = new DemoIssuer();
const mandates = new Map<string, MandateBook>();

function challengeBody(opts: {
  paymentHash: string;
  invoice: string;
  macaroon: string;
  amountSats: number;
  caveats: Record<string, unknown>;
}) {
  return {
    error: "payment_required",
    status: 402,
    protocol: "L402",
    pi402: true,
    invoice: opts.invoice,
    macaroon: opts.macaroon,
    payment_hash: opts.paymentHash,
    amount_sats: opts.amountSats,
    caveats: opts.caveats,
    demo: config.demo,
    demo_pay_url: config.demo ? `/v1/l402/demo-pay` : undefined,
    www_authenticate: `L402 macaroon="${opts.macaroon}", invoice="${opts.invoice}"`,
  };
}

async function issueChallenge(routingPolicy: string, allowed: string[]) {
  const amount = config.auditPriceSats;
  const invoice =
    process.env.LND_REST_URL && process.env.LND_MACAROON
      ? await createLndInvoice(process.env.LND_REST_URL, process.env.LND_MACAROON, amount, "keyguard-audit")
      : demoIssuer.create(amount, "keyguard-audit");
  const caveats = {
    paymentHash: invoice.paymentHash,
    satCap: config.defaultSatCap,
    maxTokens: config.defaultMaxTokens,
    allowedSubnets: allowed,
    routingPolicy,
    invoiceSats: amount,
    expires: Math.floor(Date.now() / 1000) + 15 * 60,
  };
  const macaroon = mintMacaroon(rootKey, randomBytes(8).toString("hex"), caveats);
  return { invoice, macaroon, caveats };
}

function requireL402(req: express.Request, res: express.Response): ReturnType<typeof redeemL402> | null {
  try {
    return redeemL402(rootKey, req.header("authorization"));
  } catch (error) {
    res.status(401).json({ error: error instanceof Error ? error.message : "unauthorized" });
    return null;
  }
}

app.get("/v1/health", (_req, res) => {
  res.json({
    name: "KeyGuard",
    demo: config.demo,
    inference: liveMode() ? "live" : "mock",
    subnets: SUBNETS.map((s) => ({ id: s.id, netuid: s.netuid, name: s.name, tee: s.tee })),
    fixture_address: fixtureAddress(),
  });
});

app.get("/v1/fixture", (_req, res) => {
  res.json(scanFixture());
});

app.get("/v1/scan", async (req, res) => {
  try {
    const address = String(req.query.address ?? "");
    const network = req.query.network ? (String(req.query.network) as Network) : undefined;
    const fixture = String(req.query.fixture ?? "") === "1";
    res.json(await scanAddress({ address, network, fixture }));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "scan failed" });
  }
});

app.post("/v1/audit", async (req, res) => {
  const address = String(req.body?.address ?? "");
  const network = req.body?.network as Network | undefined;
  const fixture = Boolean(req.body?.fixture);
  const policy = (req.body?.routing_policy as RoutingPolicy) || "lowest-ttft";
  const allowed = (req.body?.allowed_subnets as string[]) || ["sn64", "sn53", "sn4"];

  if (!req.header("authorization")) {
    const issued = await issueChallenge(policy, allowed);
    const body = challengeBody({
      paymentHash: issued.invoice.paymentHash,
      invoice: issued.invoice.invoice,
      macaroon: issued.macaroon,
      amountSats: issued.invoice.amountSats,
      caveats: issued.caveats,
    });
    res.setHeader("WWW-Authenticate", body.www_authenticate);
    res.status(402).json(body);
    return;
  }

  const redeemed = requireL402(req, res);
  if (!redeemed) return;
  try {
    const report = await runAudit({
      address,
      network,
      fixture,
      policy: redeemed.caveats.routingPolicy as RoutingPolicy,
      caveats: redeemed.caveats,
    });
    const book = mandates.get(redeemed.caveats.paymentHash) ?? new MandateBook(redeemed.caveats.satCap);
    mandates.set(redeemed.caveats.paymentHash, book);
    let mandate: Record<string, unknown>;
    try {
      const left = book.spend(redeemed.caveats.paymentHash, config.auditPriceSats);
      mandate = { spent: book.spentSats, remaining: left, cap: book.capSats, reverted: false };
    } catch (error) {
      mandate = {
        spent: book.spentSats,
        remaining: book.remaining(),
        cap: book.capSats,
        reverted: true,
        error: error instanceof Error ? error.message : "OverCap",
      };
    }
    res.json({ ...report, mandate, caveats: redeemed.caveats });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "audit failed" });
  }
});

app.post("/v1/chat/completions", async (req, res) => {
  if (!req.header("authorization")) {
    const issued = await issueChallenge(String(req.body?.routing_policy ?? "lowest-ttft"), ["sn64", "sn53", "sn4"]);
    const body = challengeBody({
      paymentHash: issued.invoice.paymentHash,
      invoice: issued.invoice.invoice,
      macaroon: issued.macaroon,
      amountSats: issued.invoice.amountSats,
      caveats: issued.caveats,
    });
    res.setHeader("WWW-Authenticate", body.www_authenticate);
    res.status(402).json(body);
    return;
  }
  const redeemed = requireL402(req, res);
  if (!redeemed) return;
  try {
    const btcUsd = await fetchBtcUsd();
    const result = await routeChat({
      messages: req.body?.messages ?? [{ role: "user", content: "Hello" }],
      policy: (redeemed.caveats.routingPolicy as RoutingPolicy) || "lowest-ttft",
      allowedSubnets: redeemed.caveats.allowedSubnets,
      maxTokens: redeemed.caveats.maxTokens,
      btcUsd,
      failoverTtftMs: config.failoverTtftMs,
    });
    if (req.body?.stream) {
      res.setHeader("content-type", "text/event-stream");
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: result.text } }], telemetry: result.telemetry })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    res.json({
      id: "keyguard-chat",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: result.text } }],
      telemetry: result.telemetry,
      attempts: result.attempts,
    });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "router failed" });
  }
});

app.post("/v1/l402/demo-pay", (req, res) => {
  if (!config.demo) {
    res.status(404).json({ error: "demo payer is off" });
    return;
  }
  const paymentHash = String(req.body?.payment_hash ?? "");
  const preimage = demoIssuer.preimageFor(paymentHash);
  if (!preimage) {
    res.status(404).json({ error: "unknown payment hash" });
    return;
  }
  res.json({ preimage, payment_hash: paymentHash, settled: "demo", note: "Testnet/demo preimage. No mainnet Lightning node required." });
});

app.post("/v1/telemetry/probe", async (_req, res) => {
  const btcUsd = await fetchBtcUsd();
  res.json({ mode: liveMode() ? "live" : "mock", btc_usd: btcUsd, probes: await probeAll(btcUsd) });
});

app.post("/v1/quantum", async (_req, res) => {
  res.json(await runQuantumSim());
});

app.post("/v1/lattice-demo", async (_req, res) => {
  res.json(await runLatticeDemo());
});

app.post("/v1/mandate/preview", (req, res) => {
  const cap = Number(req.body?.cap_sats ?? config.defaultSatCap);
  const sats = Number(req.body?.sats ?? 0);
  const book = new MandateBook(cap);
  if (req.body?.already_spent) book.spend("seed", Number(req.body.already_spent));
  const preview = book.preview(sats);
  if (!preview.ok && sats > preview.left) {
    res.status(400).json({ error: "OverCap", sats, remaining: preview.left, cap });
    return;
  }
  res.json({ ok: preview.ok, remaining: preview.left, cap });
});

app.listen(config.port, () => {
  console.log(`KeyGuard backend listening on http://127.0.0.1:${config.port}`);
});
