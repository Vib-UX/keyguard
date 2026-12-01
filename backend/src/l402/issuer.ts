import { createHash, randomBytes } from "node:crypto";

export type Invoice = {
  paymentHash: string;
  invoice: string;
  kind: "demo-bolt11" | "bolt11";
  amountSats: number;
};

export class DemoIssuer {
  readonly #preimages = new Map<string, string>();

  create(amountSats: number, memo: string): Invoice {
    const preimage = randomBytes(32);
    const paymentHash = createHash("sha256").update(preimage).digest("hex");
    this.#preimages.set(paymentHash, preimage.toString("hex"));
    const invoice = `lnbcrt${amountSats}n1keyguard${paymentHash.slice(0, 24)}demo${encodeURIComponent(memo).slice(0, 12)}`;
    return { paymentHash, invoice, kind: "demo-bolt11", amountSats };
  }

  preimageFor(paymentHash: string): string | undefined {
    return this.#preimages.get(paymentHash);
  }
}

export async function createLndInvoice(
  url: string,
  macaroon: string,
  amountSats: number,
  memo: string,
): Promise<Invoice> {
  const response = await fetch(`${url.replace(/\/$/, "")}/v1/invoices`, {
    method: "POST",
    headers: {
      "Grpc-Metadata-macaroon": macaroon,
      "content-type": "application/json",
    },
    body: JSON.stringify({ value: String(amountSats), memo }),
  });
  if (!response.ok) throw new Error(`LND invoice failed: ${response.status}`);
  const body = (await response.json()) as { r_hash?: string; payment_request?: string };
  if (!body.r_hash || !body.payment_request) throw new Error("LND invoice response is missing the hash");
  return {
    paymentHash: Buffer.from(body.r_hash, "base64").toString("hex"),
    invoice: body.payment_request,
    kind: "bolt11",
    amountSats,
  };
}
