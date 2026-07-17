import { describe, expect, it } from "vitest";
import {
  alignCandidate,
  chooseDecoderCandidate,
  intervalOverlapRatio,
} from "@/lib/matching";
import { generateSpeech } from "@/lib/speech";
import type { LanguageCode, StreamCandidate } from "@/lib/types";

const speech = generateSpeech(0);

function makeCandidate(
  indices: number[],
  language: LanguageCode,
  options: Partial<StreamCandidate> = {},
): StreamCandidate {
  const selected = indices.map((index) => speech.words[index]!);
  return {
    id: `${language}-${indices.join("-")}`,
    language,
    transcript: selected.map((word) => word.text).join(" "),
    transcriptConfidence: 0.9,
    words: selected.map((word, index) => ({
      word: word.text,
      start: index * 0.2,
      end: index * 0.2 + 0.18,
      confidence: 0.9,
    })),
    start: 0,
    duration: Math.max(0.2, selected.length * 0.2),
    isFinal: true,
    speechFinal: true,
    ...options,
  };
}

describe("candidate alignment", () => {
  it("aligns a perfect phrase and advances the cursor", () => {
    const result = alignCandidate(
      makeCandidate([0, 1, 2, 3], "en-US"),
      speech.words,
      0,
    );

    expect(result.matchedIndices).toEqual([0, 1, 2, 3]);
    expect(result.nextCursor).toBe(4);
    expect(result.matchQuality).toBe(1);
  });

  it("marks a short forward skip as omissions", () => {
    const result = alignCandidate(
      makeCandidate([2, 3, 4], "en-US"),
      speech.words,
      0,
    );

    expect(result.omittedIndices).toEqual(expect.arrayContaining([0, 1]));
    expect(result.nextCursor).toBe(5);
    expect(result.isValidJump).toBe(true);
  });

  it("requires three consecutive matches for a large jump", () => {
    const invalid = alignCandidate(
      makeCandidate([12], "en-US"),
      speech.words,
      0,
    );
    const valid = alignCandidate(
      makeCandidate([12, 13, 14], "en-US"),
      speech.words,
      0,
    );

    expect(invalid.isValidJump).toBe(false);
    expect(invalid.nextCursor).toBe(0);
    expect(valid.isValidJump).toBe(true);
    expect(valid.nextCursor).toBe(15);
  });

  it("does not advance for a repeated phrase behind the cursor", () => {
    const result = alignCandidate(
      makeCandidate([7, 8], "en-US"),
      speech.words,
      10,
    );
    expect(result.nextCursor).toBe(10);
  });
});

describe("decoder arbitration", () => {
  it("selects the Arabic decoder when it matches the Arabic reference", () => {
    const englishNoise: StreamCandidate = {
      ...makeCandidate([], "en-US"),
      id: "english-noise",
      transcript: "unclear distant sound",
      words: [
        { word: "unclear", start: 0, end: 0.2, confidence: 0.2 },
        { word: "distant", start: 0.2, end: 0.4, confidence: 0.2 },
      ],
      duration: 0.4,
      transcriptConfidence: 0.2,
    };
    const arabic = makeCandidate([20, 21, 22, 23], "ar");
    const decision = chooseDecoderCandidate(
      [englishNoise, arabic],
      speech.words,
      20,
    );

    expect(decision?.winner.candidate.language).toBe("ar");
    expect(decision?.winner.alignment.exactMatches).toBe(4);
  });

  it("rejects candidates with no exact reference words", () => {
    const noise: StreamCandidate = {
      ...makeCandidate([], "en-US"),
      transcript: "banana telescope zebra",
      words: [
        { word: "banana", start: 0, end: 0.2, confidence: 0.99 },
        { word: "telescope", start: 0.2, end: 0.4, confidence: 0.99 },
      ],
      duration: 0.4,
    };
    expect(chooseDecoderCandidate([noise], speech.words, 0)).toBeNull();
  });

  it("measures overlap relative to the shorter result", () => {
    expect(
      intervalOverlapRatio(
        makeCandidate([0, 1], "en-US", { start: 0, duration: 1 }),
        makeCandidate([0, 1], "en-US", { start: 0.5, duration: 1 }),
      ),
    ).toBe(0.5);
  });
});
