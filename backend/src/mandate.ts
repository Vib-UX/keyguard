/** In-memory stand-in for AgentMandate.spend so the dashboard can show OverCap without a chain. */
export class MandateBook {
  capSats: number;
  spentSats = 0;
  used = new Set<string>();

  constructor(capSats: number) {
    if (capSats <= 0) throw new Error("ZeroAmount");
    this.capSats = capSats;
  }

  remaining(): number {
    return this.capSats - this.spentSats;
  }

  preview(sats: number): { ok: boolean; left: number } {
    const left = this.remaining();
    return { ok: sats > 0 && sats <= left, left };
  }

  spend(ref: string, sats: number): number {
    if (sats <= 0) throw new Error("ZeroAmount");
    if (this.used.has(ref)) throw new Error("AlreadyUsed");
    const left = this.remaining();
    if (sats > left) {
      const err = new Error("OverCap") as Error & { sats: number; remaining: number };
      err.sats = sats;
      err.remaining = left;
      throw err;
    }
    this.used.add(ref);
    this.spentSats += sats;
    return this.remaining();
  }
}
