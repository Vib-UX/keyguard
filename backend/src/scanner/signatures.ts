import { bytesToHex, hexToBytes, stripHex } from "./hex.ts";

export type ExtractedSignature = {
  txid: string;
  vin: number;
  scheme: "ecdsa" | "schnorr";
  r: string;
  s: string;
  sighash?: string;
  pubkey?: string;
  source: "scriptsig" | "witness";
};

function readDerInt(bytes: Uint8Array, offset: number): { value: Uint8Array; next: number } | null {
  if (bytes[offset] !== 0x02) return null;
  const len = bytes[offset + 1];
  if (len === undefined || offset + 2 + len > bytes.length) return null;
  return { value: bytes.slice(offset + 2, offset + 2 + len), next: offset + 2 + len };
}

function to32(bytes: Uint8Array): string {
  let v = bytes;
  if (v.length > 32 && v[0] === 0x00) v = v.slice(1);
  if (v.length > 32) v = v.slice(v.length - 32);
  const out = new Uint8Array(32);
  out.set(v, 32 - v.length);
  return bytesToHex(out);
}

export function parseDerSignature(sigHex: string): { r: string; s: string; sighash: string } | null {
  try {
    const bytes = hexToBytes(sigHex);
    if (bytes.length < 9 || bytes[0] !== 0x30) return null;
    const r = readDerInt(bytes, 2);
    if (!r) return null;
    const s = readDerInt(bytes, r.next);
    if (!s) return null;
    const sighash = s.next < bytes.length ? bytes[s.next].toString(16).padStart(2, "0") : "01";
    return { r: to32(r.value), s: to32(s.value), sighash };
  } catch {
    return null;
  }
}

function pushdatas(scriptHex: string): string[] {
  const bytes = hexToBytes(scriptHex);
  const out: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const op = bytes[i++];
    if (op >= 1 && op <= 75) {
      out.push(bytesToHex(bytes.slice(i, i + op)));
      i += op;
    } else if (op === 0x4c) {
      const len = bytes[i++];
      out.push(bytesToHex(bytes.slice(i, i + len)));
      i += len;
    } else if (op === 0x4d) {
      const len = bytes[i] | (bytes[i + 1] << 8);
      i += 2;
      out.push(bytesToHex(bytes.slice(i, i + len)));
      i += len;
    } else {
      // opcode, skip
    }
  }
  return out;
}

function looksLikePubkey(hex: string): boolean {
  const h = stripHex(hex);
  return (h.length === 66 && (h.startsWith("02") || h.startsWith("03"))) || (h.length === 130 && h.startsWith("04"));
}

export function extractFromInput(
  txid: string,
  vinIndex: number,
  scriptsig: string | undefined,
  witness: string[] | undefined,
): ExtractedSignature[] {
  const found: ExtractedSignature[] = [];

  if (witness && witness.length > 0) {
    const items = witness.map(stripHex);
    // P2WPKH: [sig, pubkey]
    if (items.length >= 2 && looksLikePubkey(items[1])) {
      const der = parseDerSignature(items[0].slice(0, -2)) ?? parseDerSignature(items[0]);
      if (der) {
        found.push({
          txid,
          vin: vinIndex,
          scheme: "ecdsa",
          r: der.r,
          s: der.s,
          sighash: der.sighash,
          pubkey: items[1],
          source: "witness",
        });
        return found;
      }
    }
    // P2TR key path: [schnorr] or [schnorr, annex]
    const first = items[0];
    if (first && (first.length === 128 || first.length === 130)) {
      const body = first.length === 130 ? first.slice(0, 128) : first;
      found.push({
        txid,
        vin: vinIndex,
        scheme: "schnorr",
        r: body.slice(0, 64),
        s: body.slice(64, 128),
        sighash: first.length === 130 ? first.slice(128) : "00",
        source: "witness",
      });
      return found;
    }
    // Script path: hunt for 64-byte schnorr or DER
    for (const item of items) {
      if (item.length === 128 || item.length === 130) {
        const body = item.length === 130 ? item.slice(0, 128) : item;
        found.push({
          txid,
          vin: vinIndex,
          scheme: "schnorr",
          r: body.slice(0, 64),
          s: body.slice(64, 128),
          source: "witness",
        });
      } else {
        const der = parseDerSignature(item.endsWith("01") ? item.slice(0, -2) : item) ?? parseDerSignature(item);
        if (der) {
          found.push({
            txid,
            vin: vinIndex,
            scheme: "ecdsa",
            r: der.r,
            s: der.s,
            sighash: der.sighash,
            source: "witness",
          });
        }
      }
    }
    if (found.length) return found;
  }

  if (scriptsig) {
    const pushes = pushdatas(scriptsig);
    const sigPush = pushes.find((p) => p.startsWith("30"));
    const pubPush = pushes.find((p) => looksLikePubkey(p));
    if (sigPush) {
      const der = parseDerSignature(sigPush.slice(0, -2)) ?? parseDerSignature(sigPush);
      if (der) {
        found.push({
          txid,
          vin: vinIndex,
          scheme: "ecdsa",
          r: der.r,
          s: der.s,
          sighash: der.sighash,
          pubkey: pubPush,
          source: "scriptsig",
        });
      }
    }
  }

  return found;
}
