"""Minimal secp256k1 helpers for the disposable-key lattice demo.

This module never accepts or loads a live user private key. Callers must
generate a fresh random key inside the demo process.
"""
from __future__ import annotations

import hashlib
import os
from typing import Tuple

P = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F
N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
A = 0
GX = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798
GY = 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8
G = (GX, GY)

Point = Tuple[int, int] | None


def _inv(x: int, m: int) -> int:
    return pow(x, -1, m)


def point_add(p1: Point, p2: Point) -> Point:
    if p1 is None:
        return p2
    if p2 is None:
        return p1
    x1, y1 = p1
    x2, y2 = p2
    if x1 == x2 and (y1 + y2) % P == 0:
        return None
    if p1 == p2:
        lam = (3 * x1 * x1 + A) * _inv(2 * y1, P) % P
    else:
        lam = (y2 - y1) * _inv((x2 - x1) % P, P) % P
    x3 = (lam * lam - x1 - x2) % P
    y3 = (lam * (x1 - x3) - y1) % P
    return (x3, y3)


def point_mul(k: int, point: Point = G) -> Point:
    k %= N
    result: Point = None
    addend = point
    while k:
        if k & 1:
            result = point_add(result, addend)
        addend = point_add(addend, addend)
        k >>= 1
    return result


def generate_disposable_key() -> int:
    while True:
        d = int.from_bytes(os.urandom(32), "big")
        if 1 <= d < N:
            return d


def sha256_int(message: bytes) -> int:
    return int.from_bytes(hashlib.sha256(message).digest(), "big") % N


def sign_with_nonce(d: int, z: int, k: int) -> Tuple[int, int]:
    if not (1 <= k < N):
        raise ValueError("nonce out of range")
    R = point_mul(k)
    if R is None:
        raise ValueError("invalid nonce produced point at infinity")
    r = R[0] % N
    if r == 0:
        raise ValueError("r is zero")
    s = (_inv(k, N) * (z + r * d)) % N
    if s == 0:
        raise ValueError("s is zero")
    # Keep the raw s so reconstructed nonces match the biased k LSBs.
    return r, s


def verify(d_pub: Point, z: int, r: int, s: int) -> bool:
    if not (1 <= r < N and 1 <= s < N):
        return False
    w = _inv(s, N)
    u1 = (z * w) % N
    u2 = (r * w) % N
    pt = point_add(point_mul(u1), point_mul(u2, d_pub))
    if pt is None:
        return False
    return pt[0] % N == r


def pubkey_of(d: int) -> Point:
    return point_mul(d)
