export type LanguageCode = "en-US" | "ar";
export type Direction = "ltr" | "rtl";

export interface ReferenceWord {
  id: string;
  index: number;
  blockIndex: number;
  text: string;
  normalized: string;
  language: LanguageCode;
}

export interface SpeechBlock {
  id: string;
  index: number;
  language: LanguageCode;
  direction: Direction;
  words: ReferenceWord[];
}

export interface GeneratedSpeech {
  id: string;
  title: string;
  seed: number;
  blocks: SpeechBlock[];
  words: ReferenceWord[];
}

export interface TranscriptWord {
  word: string;
  start: number;
  end: number;
  confidence: number;
}

export interface StreamCandidate {
  id: string;
  language: LanguageCode;
  transcript: string;
  transcriptConfidence: number;
  words: TranscriptWord[];
  start: number;
  duration: number;
  isFinal: boolean;
  speechFinal: boolean;
}

export type AlignmentOperationKind =
  | "match"
  | "substitution"
  | "insertion"
  | "deletion";

export interface AlignmentOperation {
  kind: AlignmentOperationKind;
  candidateIndex?: number;
  referenceIndex?: number;
}

export interface AlignmentResult {
  operations: AlignmentOperation[];
  matchedIndices: number[];
  omittedIndices: number[];
  substitutedIndices: number[];
  insertionCount: number;
  exactMatches: number;
  maxConsecutiveMatches: number;
  startReferenceIndex: number | null;
  endReferenceIndex: number | null;
  nextCursor: number;
  matchQuality: number;
  isValidJump: boolean;
}

export interface ScoredCandidate {
  candidate: StreamCandidate;
  alignment: AlignmentResult;
  modelConfidence: number;
  scriptPurity: number;
  score: number;
}

export interface DecoderDecision {
  winner: ScoredCandidate;
  alternatives: ScoredCandidate[];
  reason: "score" | "expected-language" | "matches" | "confidence";
}

export type ReferenceWordState =
  | "pending"
  | "matched"
  | "omitted"
  | "substitution";

export interface LanguageMetrics {
  language: LanguageCode;
  attempted: number;
  matched: number;
  omissions: number;
  substitutions: number;
  insertions: number;
  accuracy: number;
  confidence: number;
}

export interface SessionMetrics {
  attempted: number;
  matched: number;
  omissions: number;
  substitutions: number;
  insertions: number;
  accuracy: number;
  completion: number;
  confidence: number;
  byLanguage: Record<LanguageCode, LanguageMetrics>;
}
