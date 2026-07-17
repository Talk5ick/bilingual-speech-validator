import { describe, expect, it } from "vitest";
import {
  alphabetPurity,
  normalizeArabic,
  normalizeEnglish,
} from "@/lib/text";

describe("text normalization", () => {
  it("normalizes English case, punctuation, and apostrophes", () => {
    expect(normalizeEnglish("  Reader’s,  ")).toBe("readers");
  });

  it("normalizes Arabic diacritics, tatweel, alef variants, and final alef maqsura", () => {
    expect(normalizeArabic("إِلَـى،")).toBe("الي");
  });

  it("retains meaningful Arabic letter distinctions", () => {
    expect(normalizeArabic("مدرسة")).toBe("مدرسة");
    expect(normalizeArabic("مدرسه")).toBe("مدرسه");
  });

  it("measures alphabet purity independently from punctuation", () => {
    expect(alphabetPurity("Hello, world!", "en-US")).toBe(1);
    expect(alphabetPurity("مرحبا بالعالم", "ar")).toBe(1);
    expect(alphabetPurity("مرحبا hello", "ar")).toBeCloseTo(5 / 10);
  });
});
