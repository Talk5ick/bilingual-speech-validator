import { describe, expect, it } from "vitest";
import { AssessmentSession } from "@/lib/assessment";
import { chooseDecoderCandidate } from "@/lib/matching";
import { generateSpeech } from "@/lib/speech";
import type { StreamCandidate } from "@/lib/types";

const speech = generateSpeech(0);

function candidate(indices: number[], start = 0): StreamCandidate {
  const selected = indices.map((index) => speech.words[index]!);
  return {
    id: indices.join("-"),
    language: "en-US",
    transcript: selected.map((word) => word.text).join(" "),
    transcriptConfidence: 0.8,
    words: selected.map((word, index) => ({
      word: word.text,
      start: start + index * 0.2,
      end: start + index * 0.2 + 0.18,
      confidence: 0.8,
    })),
    start,
    duration: selected.length * 0.2,
    isFinal: true,
    speechFinal: true,
  };
}

describe("assessment session", () => {
  it("commits matches and calculates separate completion, accuracy, and confidence", () => {
    const session = new AssessmentSession(speech);
    const first = candidate([0, 1, 2, 3]);
    const decision = chooseDecoderCandidate([first], speech.words, session.cursor)!;

    expect(session.commit(decision)).toBe(true);
    expect(session.cursor).toBe(4);
    expect(session.wordStates.slice(0, 4)).toEqual([
      "matched",
      "matched",
      "matched",
      "matched",
    ]);
    expect(session.metrics()).toMatchObject({
      attempted: 4,
      matched: 4,
      accuracy: 100,
      completion: 2,
      confidence: 80,
    });
  });

  it("deduplicates overlapping finalized results", () => {
    const session = new AssessmentSession(speech);
    const first = candidate([0, 1, 2], 0);
    const duplicate = candidate([0, 1, 2], 0.05);
    session.commit(chooseDecoderCandidate([first], speech.words, 0)!);

    expect(session.commit(chooseDecoderCandidate([duplicate], speech.words, 3)!)).toBe(
      false,
    );
  });

  it("records skipped reference words as omissions", () => {
    const session = new AssessmentSession(speech);
    const skipped = candidate([2, 3, 4]);
    session.commit(chooseDecoderCandidate([skipped], speech.words, 0)!);

    expect(session.wordStates.slice(0, 5)).toEqual([
      "omitted",
      "omitted",
      "matched",
      "matched",
      "matched",
    ]);
    expect(session.metrics().accuracy).toBe(60);
  });
});
