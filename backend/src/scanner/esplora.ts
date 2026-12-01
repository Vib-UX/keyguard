import { esploraBase, type Network } from "./address.ts";

export type EsploraTx = {
  txid: string;
  vin: Array<{
    txid: string;
    vout: number;
    prevout?: { scriptpubkey_address?: string; scriptpubkey?: string; value?: number };
    scriptsig?: string;
    witness?: string[];
  }>;
  vout: Array<{ scriptpubkey_address?: string; value?: number }>;
  status?: { confirmed?: boolean; block_height?: number };
};

export type AddressSnapshot = {
  address: string;
  chain_stats: {
    funded_txo_count: number;
    funded_txo_sum: number;
    spent_txo_count: number;
    spent_txo_sum: number;
    tx_count: number;
  };
  mempool_stats: {
    funded_txo_count: number;
    spent_txo_count: number;
    tx_count: number;
  };
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`Esplora ${response.status} for ${url}`);
  return (await response.json()) as T;
}

export async function fetchAddress(network: Network, address: string): Promise<AddressSnapshot> {
  return getJson<AddressSnapshot>(`${esploraBase(network)}/address/${address}`);
}

export async function fetchAddressTxs(network: Network, address: string, pages = 3): Promise<EsploraTx[]> {
  const base = esploraBase(network);
  const out: EsploraTx[] = [];
  let last: string | undefined;
  for (let i = 0; i < pages; i++) {
    const url = last ? `${base}/address/${address}/txs/chain/${last}` : `${base}/address/${address}/txs`;
    const page = await getJson<EsploraTx[]>(url);
    if (!page.length) break;
    out.push(...page);
    last = page[page.length - 1]?.txid;
    if (page.length < 25) break;
  }
  return out;
}

export async function fetchBtcUsd(): Promise<number> {
  try {
    const prices = await getJson<{ USD?: number }>("https://mempool.space/api/v1/prices");
    if (prices.USD && prices.USD > 0) return prices.USD;
  } catch {
    // fallback below
  }
  return Number(process.env.BTC_USD_FALLBACK ?? 100000);
}
