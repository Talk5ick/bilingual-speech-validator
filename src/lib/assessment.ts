import { intervalOverlapRatio } from "@/lib/matching";
import type {
  DecoderDecision,
  GeneratedSpeech,
  LanguageCode,
  LanguageMetrics,
  ReferenceWordState,
  SessionMetrics,
  StreamCandidate,
} from "@/lib/types";

function percentageAccuracy(errors: number, attempted: number): number {
  if (attempted === 0) return 0;
  return Math.max(0, 1 - errors / attempted) * 100;
}

export class AssessmentSession {
  private readonly speech: GeneratedSpeech;
  private states: ReferenceWordState[];
  private cursorValue = 0;
  private insertionCounts: Record<LanguageCode, number> = { "en-US": 0, ar: 0 };
  private confidenceTotals: Record<LanguageCode, { total: number; count: number }> = {
    "en-US": { total: 0, count: 0 },
    ar: { total: 0, count: 0 },
  };
  private consumedIntervals: StreamCandidate[] = [];

  constructor(speech: GeneratedSpeech) {
    this.speech = speech;
    this.states = speech.words.map(() => "pending");
  }

  get cursor(): number {
    return this.cursorValue;
  }

  get wordStates(): readonly ReferenceWordState[] {
    return this.states;
  }

  hasConsumed(candidate: StreamCandidate): boolean {
    return this.consumedIntervals.some(
      (interval) => intervalOverlapRatio(interval, candidate) >= 0.5,
    );
  }

  commit(decision: DecoderDecision): boolean {
    const { candidate } = decision.winner;
    const { alignment } = decision.winner;
    if (this.hasConsumed(candidate) || alignment.exactMatches === 0) return false;

    for (const index of alignment.omittedIndices) {
      if (index < this.states.length && this.states[index] === "pending") {
        this.states[index] = "omitted";
      }
    }
    for (const index of alignment.substitutedIndices) {
      if (index < this.states.length && this.states[index] !== "matched") {
        this.states[index] = "substitution";
      }
    }
    for (const index of alignment.matchedIndices) {
      if (index < this.states.length) this.states[index] = "matched";
    }

    this.cursorValue = Math.max(this.cursorValue, alignment.nextCursor);
    this.insertionCounts[candidate.language] += alignment.insertionCount;
    const confidence = this.confidenceTotals[candidate.language];
    for (const word of candidate.words) {
      confidence.total += word.confidence;
      confidence.count += 1;
    }
    if (candidate.words.length === 0 && candidate.transcript) {
      confidence.total += candidate.transcriptConfidence;
      confidence.count += 1;
    }
    this.consumedIntervals.push(candidate);
    return true;
  }

  metrics(): SessionMetrics {
    const attempted = this.cursorValue;
    const attemptedStates = this.states.slice(0, attempted);
    const matched = attemptedStates.filter((state) => state === "matched").length;
    const substitutions = attemptedStates.filter(
      (state) => state === "substitution",
    ).length;
    const omissions = attemptedStates.filter(
      (state) => state === "omitted" || state === "pending",
    ).length;
    const insertions = this.insertionCounts["en-US"] + this.insertionCounts.ar;
    const confidenceTotal =
      this.confidenceTotals["en-US"].total + this.confidenceTotals.ar.total;
    const confidenceCount =
      this.confidenceTotals["en-US"].count + this.confidenceTotals.ar.count;

    return {
      attempted,
      matched,
      substitutions,
      omissions,
      insertions,
      accuracy: percentageAccuracy(substitutions + omissions + insertions, attempted),
      completion: (attempted / this.speech.words.length) * 100,
      confidence: confidenceCount === 0 ? 0 : (confidenceTotal / confidenceCount) * 100,
      byLanguage: {
        "en-US": this.languageMetrics("en-US"),
        ar: this.languageMetrics("ar"),
      },
    };
  }

  private languageMetrics(language: LanguageCode): LanguageMetrics {
    const attemptedIndices = this.speech.words
      .slice(0, this.cursorValue)
      .filter((word) => word.language === language)
      .map((word) => word.index);
    const matched = attemptedIndices.filter(
      (index) => this.states[index] === "matched",
    ).length;
    const substitutions = attemptedIndices.filter(
      (index) => this.states[index] === "substitution",
    ).length;
    const omissions = attemptedIndices.filter(
      (index) =>
        this.states[index] === "omitted" || this.states[index] === "pending",
    ).length;
    const attempted = attemptedIndices.length;
    const insertions = this.insertionCounts[language];
    const confidence = this.confidenceTotals[language];

    return {
      language,
      attempted,
      matched,
      substitutions,
      omissions,
      insertions,
      accuracy: percentageAccuracy(substitutions + omissions + insertions, attempted),
      confidence: confidence.count === 0 ? 0 : (confidence.total / confidence.count) * 100,
    };
  }
}
