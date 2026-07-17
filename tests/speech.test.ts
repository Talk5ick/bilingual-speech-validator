import { describe, expect, it } from "vitest";
import { generateSpeech } from "@/lib/speech";

describe("speech generation", () => {
  it.each([0, 1, 42, 999])(
    "creates an exact alternating 200-word speech for seed %s",
    (seed) => {
      const speech = generateSpeech(seed);

      expect(speech.blocks).toHaveLength(10);
      expect(speech.words).toHaveLength(200);
      speech.blocks.forEach((block, index) => {
        expect(block.words).toHaveLength(20);
        expect(block.language).toBe(index % 2 === 0 ? "en-US" : "ar");
        expect(block.direction).toBe(index % 2 === 0 ? "ltr" : "rtl");
      });
    },
  );

  it("is deterministic for a supplied seed", () => {
    expect(generateSpeech(12)).toEqual(generateSpeech(12));
  });
});
