import type { LanguageCode } from "@/lib/types";

const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;
const NON_ARABIC_WORD = /[^\p{Script=Arabic}\p{Number}]+/gu;
const NON_ENGLISH_WORD = /[^a-z0-9]+/g;
const ARABIC_CHARACTERS = /\p{Script=Arabic}/gu;
const LATIN_CHARACTERS = /\p{Script=Latin}/gu;
const LETTERS = /\p{Letter}/gu;

export function normalizeEnglish(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[‘’`]/g, "'")
    .toLowerCase()
    .replace(NON_ENGLISH_WORD, "")
    .trim();
}

export function normalizeArabic(value: string): string {
  return value
    .normalize("NFKC")
    .replace(ARABIC_DIACRITICS, "")
    .replace(TATWEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(NON_ARABIC_WORD, "")
    .trim();
}

export function normalizeWord(value: string, language: LanguageCode): string {
  return language === "ar" ? normalizeArabic(value) : normalizeEnglish(value);
}

export function tokenizeTranscript(
  value: string,
  language: LanguageCode,
): string[] {
  return value
    .trim()
    .split(/\s+/)
    .map((word) => normalizeWord(word, language))
    .filter(Boolean);
}

export function alphabetPurity(value: string, language: LanguageCode): number {
  const letters = value.match(LETTERS) ?? [];
  if (letters.length === 0) return 0;

  const matching =
    value.match(language === "ar" ? ARABIC_CHARACTERS : LATIN_CHARACTERS) ?? [];
  return matching.length / letters.length;
}
