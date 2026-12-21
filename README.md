# KeyGuard

Bitcoin address security auditor for the **2026 Bittensor Global Hackathon, Track 3: Build with Bittensor Subnets**.

KeyGuard scans a Bitcoin address for public-key exposure and nonce bias, runs a Bittensor SN48 quantum circuit (or an honest local simulation), routes the audit write-up across inference subnets with live TTFT/cost telemetry, and settles the request in satoshis over L402 / `pi402`.

The 120-second explainer:

<video src="keyguard_120s.mp4" controls></video>

[keyguard_120s.mp4](keyguard_120s.mp4)

## Architecture

```
  Bitcoin address                 L402 / pi402 sats
  (P2PKH / P2WPKH / P2TR)         HTTP 402 + BOLT11 + macaroon
           |                                  |
           v                                  v
   +------------------+     +----------------------------------+
   | Layer 1 Scanner  |     | Layer 4 Payment middleware       |
   | Mempool/Esplora  |     | sat_cap, max_tokens, subnets     |
   | pubkey + (r,s)   |     | AgentMandate OverCap + receipts  |
   +--------+---------+     +----------------+-----------------+
            |                                |
            v                                v
   +------------------+     +----------------------------------+
   | Layer 2 Quantum  |     | Layer 3 Inference router         |
   | SN48 OpenQuantum |     | SN64 Chutes · SN53 engy · SN4    |
   | + safe LLL demo  |     | TTFT / TPOT / tok/s / USD+sats   |
   +------------------+     +----------------------------------+
```

## Track 3 multi-subnet breakdown

| Subnet | Role in KeyGuard | Endpoint / SDK |
| --- | --- | --- |
| **SN48 Quantum Compute** | QFT / period-finding style circuit attached to the audit | `openquantum-sdk` |
| **SN64 Chutes** | TEE LLM inference, default `lowest-ttft` / `tee-only` route | `https://llm.chutes.ai/v1` |
| **SN53 engy** | Open-model inference lane and cost comparison | `https://api.engy.ai/v1` |
| **SN4 Targon** | Confidential VM inference lane | `https://api.targon.com/v1` |

Four distinct subnets target the Track 3 multi-subnet bonus. SN63 Enigma and SN60 Bitsec appear in the explainer as research context.

When API keys are absent, Layer 2 and Layer 3 stay in clearly labeled mock/simulation mode so judges can still run the full flow.

## Setup

```bash
cp .env.example .env
npm run install:all

# terminal 1
npm run dev:backend

# terminal 2
npm run dev:frontend
```

Open http://127.0.0.1:5173. Leave **Offline fixture mode** on, click **Pay 42 sats & audit**, then **Demo-pay & redeem**. No mainnet Lightning node is required.

Python worker deps: `pip install -r backend/requirements.txt`.

## Demo / judge path

1. Fixture address `tb1pqqqqp399et2xygdj5xreqhjjvcmzhxw4aywxecjdzew6hylgvsesf3hn0c` loads 58 synthetic Taproot signatures, an exposed pubkey, and a duplicate-`r` pair.
2. `POST /v1/audit` returns **HTTP 402** with a demo BOLT11 invoice and macaroon caveats (`sat_cap`, `max_tokens`, `allowed_subnets`, `routing_policy`).
3. `POST /v1/l402/demo-pay` returns the preimage.
4. Retry with `Authorization: L402 <macaroon>:<preimage>` to receive the scan, SN48 result, lattice demo, subnet telemetry, and migration checklist.

Live scans accept mainnet, testnet, and signet addresses and query public Mempool.space / Esplora APIs. KeyGuard never asks for a private key. The lattice demo generates a disposable key inside the worker and discards it.

## Tests and builds

```bash
npm test
npm run build
```

## Explainer studio

```bash
cd explainer-studio
npm install
node render.js check
```

`scene.js` implements the 10-scene, 120-second storyboard at 1920×1080 in the Rough.js + GSAP whiteboard style.

## Safety

- Scanner reads public chain data only.
- Lattice recovery runs only on a freshly generated disposable key.
- SN48 and inference calls fall back to labeled simulations when credentials are missing.
- Demo L402 settlement is for local/judge testing, not a funded mainnet Lightning node.
