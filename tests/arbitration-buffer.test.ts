import { describe, expect, it } from "vitest";
import {
  FinalCandidateBuffer,
  FINAL_PAIR_SETTLE_MS,
  FINAL_PAIR_TIMEOUT_MS,
} from "@/lib/arbitration-buffer";
import type { LanguageCode, StreamCandidate } from "@/lib/types";

function candidate(language: LanguageCode, start: number): StreamCandidate {
  return {
    id: `${language}-${start}`,
    language,
    transcript: "test",
    transcriptConfidence: 0.9,
    words: [],
    start,
    duration: 1,
    isFinal: true,
    speechFinal: true,
  };
}

describe("final candidate buffering", () => {
  it("holds a single decoder until the bounded pairing timeout", () => {
    let now = 100;
    const buffer = new FinalCandidateBuffer(() => now);
    expect(buffer.push(candidate("en-US", 4))).toBe(FINAL_PAIR_TIMEOUT_MS);
    now += FINAL_PAIR_TIMEOUT_MS - 1;
    expect(buffer.drainReady()).toEqual([]);
    now += 1;
    expect(buffer.drainReady()).toHaveLength(1);
  });

  it("settles quickly after the other decoder reports overlapping audio", () => {
    let now = 100;
    const buffer = new FinalCandidateBuffer(() => now);
    buffer.push(candidate("en-US", 4));
    now += 100;
    expect(buffer.push(candidate("ar", 4.1))).toBe(FINAL_PAIR_SETTLE_MS);
    now += FINAL_PAIR_SETTLE_MS;
    expect(buffer.drainReady().map((item) => item.language)).toEqual(["en-US", "ar"]);
  });

  it("does not flush a newer unpaired interval with a completed pair", () => {
    let now = 100;
    const buffer = new FinalCandidateBuffer(() => now);
    buffer.push(candidate("en-US", 4));
    now += 50;
    buffer.push(candidate("en-US", 6));
    now += 50;
    buffer.push(candidate("ar", 4.1));
    now += FINAL_PAIR_SETTLE_MS;

    expect(buffer.drainReady().map((item) => item.id)).toEqual([
      "en-US-4",
      "ar-4.1",
    ]);
    expect(buffer.delayUntilReady()).toBeGreaterThan(0);
  });
});
