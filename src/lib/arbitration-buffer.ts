import { intervalOverlapRatio } from "@/lib/matching";
import type { StreamCandidate } from "@/lib/types";

export const FINAL_PAIR_TIMEOUT_MS = 900;
export const FINAL_PAIR_SETTLE_MS = 90;

interface BufferedCandidate {
  candidate: StreamCandidate;
  readyAt: number;
}

/**
 * Holds final hypotheses briefly so the English and Arabic decoders are
 * normally compared over the same audio interval. A bounded timeout keeps a
 * silent/empty decoder from stalling the teleprompter indefinitely.
 */
export class FinalCandidateBuffer {
  private candidates: BufferedCandidate[] = [];
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  push(candidate: StreamCandidate): number {
    const receivedAt = this.now();
    const buffered: BufferedCandidate = {
      candidate,
      readyAt: receivedAt + FINAL_PAIR_TIMEOUT_MS,
    };
    const peers = this.candidates.filter(
      (item) =>
        item.candidate.language !== candidate.language &&
        intervalOverlapRatio(item.candidate, candidate) >= 0.25,
    );
    if (peers.length > 0) {
      const pairedReadyAt = receivedAt + FINAL_PAIR_SETTLE_MS;
      buffered.readyAt = pairedReadyAt;
      peers.forEach((item) => {
        item.readyAt = Math.min(item.readyAt, pairedReadyAt);
      });
    }
    this.candidates.push(buffered);
    return this.delayUntilReady() ?? FINAL_PAIR_TIMEOUT_MS;
  }

  drainReady(): StreamCandidate[] {
    const now = this.now();
    const ready = this.candidates.filter((item) => item.readyAt <= now);
    this.candidates = this.candidates.filter((item) => item.readyAt > now);
    return ready
      .map((item) => item.candidate)
      .sort((left, right) => left.start - right.start);
  }

  drainAll(): StreamCandidate[] {
    return this.candidates
      .splice(0)
      .map((item) => item.candidate)
      .sort((left, right) => left.start - right.start);
  }

  delayUntilReady(): number | null {
    if (this.candidates.length === 0) return null;
    const nextReadyAt = Math.min(...this.candidates.map((item) => item.readyAt));
    return Math.max(0, nextReadyAt - this.now());
  }

  clear(): void {
    this.candidates = [];
  }
}
