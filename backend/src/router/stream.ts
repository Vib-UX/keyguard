import { apiKeyFor, liveMode, SUBNETS, type RoutingPolicy, type SubnetSpec } from "./subnets.ts";
import { estimateCost, mockTelemetry, usdToSats, type Telemetry } from "./telemetry.ts";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type RouteResult = {
  text: string;
  telemetry: Telemetry;
  attempts: Telemetry[];
  policy: RoutingPolicy;
  failover: boolean;
};

function pickOrder(policy: RoutingPolicy, allowed?: string[]): SubnetSpec[] {
  let list = SUBNETS.filter((s) => !allowed || allowed.length === 0 || allowed.includes(s.id) || allowed.includes(String(s.netuid)));
  if (policy === "tee-only") list = list.filter((s) => s.tee);
  if (policy === "lowest-cost") {
    list = [...list].sort((a, b) => a.usdPerMillionOut - b.usdPerMillionOut);
  }
  return list;
}

async function mockStream(spec: SubnetSpec, prompt: string, btcUsd: number, fail = false): Promise<{ text: string; telemetry: Telemetry }> {
  if (fail) throw new Error(`${spec.name} mock failover`);
  const ttft = spec.id === "sn64" ? 180 : spec.id === "sn53" ? 240 : 310;
  const tpot = spec.id === "sn64" ? 18 : spec.id === "sn53" ? 22 : 27;
  await new Promise((r) => setTimeout(r, 20));
  const text = [
    `KeyGuard audit routed via SN${spec.netuid} ${spec.name} (${spec.tee ? "TEE" : "open"}).`,
    prompt.slice(0, 280),
    "Migration: update firmware, sweep to a fresh unused address, and monitor post-quantum readiness.",
  ].join(" ");
  const tokens = Math.max(24, Math.round(text.length / 4));
  const usd = estimateCost(180, tokens, spec.usdPerMillionIn, spec.usdPerMillionOut);
  return { text, telemetry: mockTelemetry(spec.name, spec.netuid, spec.defaultModel, spec.tee, ttft, tpot, tokens, usd, btcUsd) };
}

async function liveStream(spec: SubnetSpec, messages: ChatMessage[], maxTokens: number, btcUsd: number): Promise<{ text: string; telemetry: Telemetry }> {
  const key = apiKeyFor(spec);
  if (!key) throw new Error(`${spec.name} API key is not configured`);
  const started = performance.now();
  const response = await fetch(`${spec.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: spec.defaultModel,
      messages,
      max_tokens: maxTokens,
      stream: true,
    }),
  });
  if (!response.ok || !response.body) throw new Error(`${spec.name} HTTP ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let firstTokenAt: number | undefined;
  let tokens = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") continue;
      try {
        const json = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
        const delta = json.choices?.[0]?.delta?.content ?? "";
        if (delta) {
          if (firstTokenAt === undefined) firstTokenAt = performance.now();
          text += delta;
          tokens += Math.max(1, Math.round(delta.length / 4));
        }
      } catch {
        // ignore malformed keepalives
      }
    }
  }
  const ended = performance.now();
  const ttft = (firstTokenAt ?? ended) - started;
  const genMs = Math.max(1, ended - (firstTokenAt ?? started));
  const tpot = tokens > 1 ? genMs / (tokens - 1) : genMs;
  const usd = estimateCost(180, tokens, spec.usdPerMillionIn, spec.usdPerMillionOut);
  return {
    text,
    telemetry: {
      subnet: spec.name,
      netuid: spec.netuid,
      model: spec.defaultModel,
      mode: "live",
      ttft_ms: Number(ttft.toFixed(1)),
      tpot_ms: Number(tpot.toFixed(2)),
      tokens_per_sec: Number((tokens / (genMs / 1000)).toFixed(2)),
      output_tokens: tokens,
      input_tokens: 180,
      cost_usd: usd,
      cost_sats: usdToSats(usd, btcUsd),
      tee: spec.tee,
    },
  };
}

export async function routeChat(opts: {
  messages: ChatMessage[];
  policy: RoutingPolicy;
  allowedSubnets?: string[];
  maxTokens: number;
  btcUsd: number;
  failoverTtftMs: number;
  forceMock?: boolean;
}): Promise<RouteResult> {
  const order = pickOrder(opts.policy, opts.allowedSubnets);
  if (order.length === 0) throw new Error("no subnet matches the routing policy");
  const useMock = opts.forceMock || !liveMode();
  const attempts: Telemetry[] = [];
  let failover = false;

  // Probe order: for lowest-ttft, try mock/live in listed order after optional shuffle by known mock TTFT.
  const ranked = [...order];
  if (opts.policy === "lowest-ttft" && useMock) {
    ranked.sort((a, b) => (a.id === "sn64" ? -1 : b.id === "sn64" ? 1 : 0));
  }

  for (let i = 0; i < ranked.length; i++) {
    const spec = ranked[i];
    try {
      const result = useMock
        ? await mockStream(spec, opts.messages.map((m) => m.content).join("\n"), opts.btcUsd, false)
        : await liveStream(spec, opts.messages, opts.maxTokens, opts.btcUsd);
      attempts.push(result.telemetry);
      if (result.telemetry.ttft_ms > opts.failoverTtftMs && i < ranked.length - 1) {
        failover = true;
        continue;
      }
      return { text: result.text, telemetry: result.telemetry, attempts, policy: opts.policy, failover };
    } catch (error) {
      failover = true;
      attempts.push({
        subnet: spec.name,
        netuid: spec.netuid,
        model: spec.defaultModel,
        mode: useMock ? "mock" : "live",
        ttft_ms: 0,
        tpot_ms: 0,
        tokens_per_sec: 0,
        output_tokens: 0,
        input_tokens: 0,
        cost_usd: 0,
        cost_sats: 0,
        tee: spec.tee,
        error: error instanceof Error ? error.message : "subnet error",
      });
    }
  }
  throw new Error("all subnets failed");
}

export async function probeAll(btcUsd: number, forceMock = false): Promise<Telemetry[]> {
  const useMock = forceMock || !liveMode();
  const out: Telemetry[] = [];
  for (const spec of SUBNETS) {
    try {
      const result = useMock
        ? await mockStream(spec, "probe", btcUsd)
        : await liveStream(spec, [{ role: "user", content: "Reply with the word pong." }], 16, btcUsd);
      out.push(result.telemetry);
    } catch (error) {
      const fallback = await mockStream(spec, "probe", btcUsd);
      fallback.telemetry.error = error instanceof Error ? error.message : "probe failed";
      fallback.telemetry.mode = "mock";
      out.push(fallback.telemetry);
    }
  }
  return out;
}
