export type Network = "mainnet" | "testnet" | "signet";
export type AddressType = "p2pkh" | "p2wpkh" | "p2tr" | "p2sh" | "unknown";

export type AddressInfo = {
  address: string;
  network: Network;
  type: AddressType;
};

export function detectAddress(address: string, networkHint?: Network): AddressInfo {
  const a = address.trim();
  if (!a) throw new Error("address is required");

  if (/^bc1p[0-9a-z]{20,}$/i.test(a)) return { address: a, network: "mainnet", type: "p2tr" };
  if (/^bc1q[0-9a-z]{20,}$/i.test(a)) return { address: a, network: "mainnet", type: "p2wpkh" };
  if (/^1[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) return { address: a, network: "mainnet", type: "p2pkh" };
  if (/^3[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) return { address: a, network: "mainnet", type: "p2sh" };

  if (/^tb1p[0-9a-z]{20,}$/i.test(a)) {
    const network = networkHint === "signet" ? "signet" : "testnet";
    return { address: a, network, type: "p2tr" };
  }
  if (/^tb1q[0-9a-z]{20,}$/i.test(a)) {
    const network = networkHint === "signet" ? "signet" : "testnet";
    return { address: a, network, type: "p2wpkh" };
  }
  if (/^[mn][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) {
    const network = networkHint === "signet" ? "signet" : "testnet";
    return { address: a, network, type: "p2pkh" };
  }
  if (/^2[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(a)) {
    const network = networkHint === "signet" ? "signet" : "testnet";
    return { address: a, network, type: "p2sh" };
  }

  throw new Error("unsupported or invalid Bitcoin address");
}

export function esploraBase(network: Network): string {
  if (network === "testnet") return "https://mempool.space/testnet/api";
  if (network === "signet") return "https://mempool.space/signet/api";
  return "https://mempool.space/api";
}
