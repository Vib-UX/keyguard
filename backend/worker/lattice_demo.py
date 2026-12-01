#!/usr/bin/env python3
"""Safe educational LLL nonce-bias recovery on a disposable secp256k1 key.

Never reads, accepts, or attacks a live user private key. The process
generates a fresh random key, signs with synthetically biased nonces,
recovers that disposable key with LLL, then discards it.
"""
from __future__ import annotations

import json
import os
import sys
import time
from typing import List, Optional, Sequence, Tuple

from fpylll import IntegerMatrix, LLL

from secp256k1 import (
    N,
    generate_disposable_key,
    point_mul,
    pubkey_of,
    sha256_int,
    sign_with_nonce,
    verify,
)

# Educational bias: 16 known LSBs so LLL finishes in seconds.
# The Dec 2026 Ledger bug fixed 6 LSBs and needed ~52–60 signatures plus BKZ.
KNOWN_LSB_BITS = 16
SIGNATURE_COUNT = 20
LEDGER_LSB_BITS = 6
LEDGER_SIG_THRESHOLD = 55
KNOWN_LSB_VALUE = 0xA501  # 16-bit pattern whose lowest 6 bits are 000001


def recover_key(
    signatures: Sequence[Tuple[int, int, int]],
    known_lsb_bits: int,
    known_lsb_value: int,
    public_key,
) -> Optional[int]:
    m = len(signatures)
    scale = 1 << known_lsb_bits
    inv_scale = pow(scale, -1, N)
    ts: List[int] = []
    us: List[int] = []
    for r, s, z in signatures:
        s_inv = pow(s, -1, N)
        t = (r * s_inv) % N
        a = (z * s_inv) % N
        ts.append((t * inv_scale) % N)
        us.append(((a - known_lsb_value) * inv_scale) % N)

    dim = m + 2
    factor = 1 << known_lsb_bits
    matrix = IntegerMatrix(dim, dim)
    for i in range(m):
        matrix[i, i] = int(N * factor)
        matrix[m, i] = int(ts[i] * factor)
        matrix[m + 1, i] = int(us[i] * factor)
    matrix[m, m] = 1
    matrix[m + 1, m + 1] = int(N)

    LLL.reduction(matrix)

    candidates = set()
    for i in range(dim):
        row = [int(matrix[i, j]) for j in range(dim)]
        for val in row:
            candidates.add(val % N)
            candidates.add((-val) % N)

    for d in candidates:
        if 1 <= d < N and pubkey_of(d) == public_key:
            return d
        if 1 <= d < N:
            r, s, z = signatures[0]
            k = (pow(s, -1, N) * (z + r * d)) % N
            R = point_mul(k)
            if R is not None and (R[0] % N) == r and pubkey_of(d) == public_key:
                return d
    return None


def biased_nonce(known_bits: int, known_value: int) -> int:
    mask = (1 << known_bits) - 1
    while True:
        raw = int.from_bytes(os.urandom(32), "big") % N
        k = (raw & ~mask) | (known_value & mask)
        if 1 <= k < N:
            return k


def run_demo() -> dict:
    t0 = time.perf_counter()
    d = generate_disposable_key()
    pub = pubkey_of(d)
    signatures: List[Tuple[int, int, int]] = []
    for i in range(SIGNATURE_COUNT):
        msg = f"keyguard-disposable-demo-{i}".encode()
        z = sha256_int(msg)
        k = biased_nonce(KNOWN_LSB_BITS, KNOWN_LSB_VALUE)
        r, s = sign_with_nonce(d, z, k)
        assert verify(pub, z, r, s)
        signatures.append((r, s, z))

    recovered = recover_key(signatures, KNOWN_LSB_BITS, KNOWN_LSB_VALUE, pub)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    match = recovered == d
    return {
        "mode": "lll-educational",
        "target": "disposable-test-keypair",
        "never_uses_live_user_keys": True,
        "curve": "secp256k1",
        "known_lsb_bits": KNOWN_LSB_BITS,
        "known_lsb_hex": hex(KNOWN_LSB_VALUE),
        "signature_count": SIGNATURE_COUNT,
        "ledger_reference": {
            "lsb_bits": LEDGER_LSB_BITS,
            "lsb_pattern": "000001",
            "signature_threshold": LEDGER_SIG_THRESHOLD,
            "note": "Ledger OS cx_bn_rng() fixed the lowest 6 bits. This demo uses 16 known bits so LLL finishes quickly on a consumer CPU.",
        },
        "recovered": match,
        "elapsed_ms": round(elapsed_ms, 2),
        "elapsed_seconds": round(elapsed_ms / 1000, 3),
        "pubkey_x": hex(pub[0]) if pub else None,
        "disclaimer": "Synthetic educational demo on a freshly generated disposable key. Live user keys are never loaded.",
    }


def main() -> int:
    try:
        result = run_demo()
        json.dump(result, sys.stdout)
        sys.stdout.write("\n")
        return 0 if result["recovered"] else 2
    except Exception as exc:  # noqa: BLE001
        json.dump(
            {"error": str(exc), "recovered": False, "never_uses_live_user_keys": True},
            sys.stdout,
        )
        sys.stdout.write("\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
