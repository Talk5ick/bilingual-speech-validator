import { alphabetPurity, normalizeWord, tokenizeTranscript } from "@/lib/text";
import type {
  AlignmentOperation,
  AlignmentOperationKind,
  AlignmentResult,
  DecoderDecision,
  ReferenceWord,
  ScoredCandidate,
  StreamCandidate,
} from "@/lib/types";

interface Cell {
  score: number;
  matches: number;
  previous: [number, number] | null;
  operation: AlignmentOperationKind | "free";
}

function isBetter(candidate: Cell, current: Cell | undefined): boolean {
  if (!current) return true;
  if (candidate.score !== current.score) return candidate.score > current.score;
  if (candidate.matches !== current.matches) {
    return candidate.matches > current.matches;
  }

  const operationPriority: Record<Cell["operation"], number> = {
    match: 4,
    substitution: 3,
    insertion: 2,
    deletion: 1,
    free: 0,
  };
  return operationPriority[candidate.operation] > operationPriority[current.operation];
}

function candidateTokens(candidate: StreamCandidate): string[] {
  const fromWords = candidate.words
    .map((word) => normalizeWord(word.word, candidate.language))
    .filter(Boolean);
  return fromWords.length > 0
    ? fromWords
    : tokenizeTranscript(candidate.transcript, candidate.language);
}

export function alignCandidate(
  candidate: StreamCandidate,
  reference: ReferenceWord[],
  cursor: number,
): AlignmentResult {
  const tokens = candidateTokens(candidate);
  const windowStart = Math.max(0, cursor - 3);
  const windowEnd = Math.min(reference.length, cursor + 40);
  const window = reference.slice(windowStart, windowEnd);
  const rowCount = tokens.length + 1;
  const columnCount = window.length + 1;
  const matrix: Cell[][] = Array.from({ length: rowCount }, () =>
    Array<Cell>(columnCount),
  );

  for (let column = 0; column < columnCount; column += 1) {
    matrix[0]![column] = {
      score: 0,
      matches: 0,
      previous: null,
      operation: "free",
    };
  }

  for (let row = 1; row < rowCount; row += 1) {
    matrix[row]![0] = {
      score: -row,
      matches: 0,
      previous: [row - 1, 0],
      operation: "insertion",
    };
  }

  for (let row = 1; row < rowCount; row += 1) {
    for (let column = 1; column < columnCount; column += 1) {
      const exact = tokens[row - 1] === window[column - 1]?.normalized;
      const diagonalSource = matrix[row - 1]![column - 1]!;
      const insertionSource = matrix[row - 1]![column]!;
      const deletionSource = matrix[row]![column - 1]!;
      const options: Cell[] = [
        {
          score: diagonalSource.score + (exact ? 3 : -1),
          matches: diagonalSource.matches + (exact ? 1 : 0),
          previous: [row - 1, column - 1],
          operation: exact ? "match" : "substitution",
        },
        {
          score: insertionSource.score - 1,
          matches: insertionSource.matches,
          previous: [row - 1, column],
          operation: "insertion",
        },
        {
          score: deletionSource.score - 1,
          matches: deletionSource.matches,
          previous: [row, column - 1],
          operation: "deletion",
        },
      ];

      matrix[row]![column] = options.reduce((best, option) =>
        isBetter(option, best) ? option : best,
      );
    }
  }

  let endColumn = 0;
  let endCell = matrix[tokens.length]![0]!;
  for (let column = 1; column < columnCount; column += 1) {
    const cell = matrix[tokens.length]![column]!;
    if (isBetter(cell, endCell)) {
      endCell = cell;
      endColumn = column;
    }
  }

  const operations: AlignmentOperation[] = [];
  let row = tokens.length;
  let column = endColumn;
  while (row > 0) {
    const cell = matrix[row]![column]!;
    if (!cell.previous) break;
    const [previousRow, previousColumn] = cell.previous;
    const operation: AlignmentOperation = { kind: cell.operation as AlignmentOperationKind };
    if (cell.operation !== "deletion") operation.candidateIndex = row - 1;
    if (cell.operation !== "insertion") {
      operation.referenceIndex = windowStart + column - 1;
    }
    operations.push(operation);
    row = previousRow;
    column = previousColumn;
  }
  operations.reverse();

  const matchedIndices = operations
    .filter((operation) => operation.kind === "match")
    .map((operation) => operation.referenceIndex!)
    .filter((index) => index !== undefined);
  const substitutedIndices = operations
    .filter((operation) => operation.kind === "substitution")
    .map((operation) => operation.referenceIndex!)
    .filter((index) => index !== undefined);
  const omitted = new Set(
    operations
      .filter((operation) => operation.kind === "deletion")
      .map((operation) => operation.referenceIndex!)
      .filter((index) => index !== undefined),
  );
  const referenceIndices = operations
    .map((operation) => operation.referenceIndex)
    .filter((index): index is number => index !== undefined);
  const startReferenceIndex =
    referenceIndices.length > 0 ? Math.min(...referenceIndices) : null;
  const endReferenceIndex =
    referenceIndices.length > 0 ? Math.max(...referenceIndices) : null;

  if (startReferenceIndex !== null && startReferenceIndex > cursor) {
    for (let index = cursor; index < startReferenceIndex; index += 1) {
      omitted.add(index);
    }
  }

  let consecutive = 0;
  let maxConsecutiveMatches = 0;
  for (const operation of operations) {
    if (operation.kind === "match") {
      consecutive += 1;
      maxConsecutiveMatches = Math.max(maxConsecutiveMatches, consecutive);
    } else {
      consecutive = 0;
    }
  }

  const forwardJump =
    startReferenceIndex === null ? 0 : Math.max(0, startReferenceIndex - cursor);
  const isValidJump = forwardJump <= 8 || maxConsecutiveMatches >= 3;
  const nextCursor =
    isValidJump && endReferenceIndex !== null
      ? Math.max(cursor, endReferenceIndex + 1)
      : cursor;
  const spanLength =
    startReferenceIndex !== null && endReferenceIndex !== null
      ? endReferenceIndex - startReferenceIndex + 1
      : 0;
  const matchQuality = isValidJump
    ? matchedIndices.length / Math.max(tokens.length, spanLength, 1)
    : 0;

  return {
    operations,
    matchedIndices,
    omittedIndices: [...omitted].sort((a, b) => a - b),
    substitutedIndices,
    insertionCount: operations.filter((operation) => operation.kind === "insertion")
      .length,
    exactMatches: matchedIndices.length,
    maxConsecutiveMatches,
    startReferenceIndex,
    endReferenceIndex,
    nextCursor,
    matchQuality,
    isValidJump,
  };
}

export function meanCandidateConfidence(candidate: StreamCandidate): number {
  if (candidate.words.length === 0) return candidate.transcriptConfidence;
  const sum = candidate.words.reduce((total, word) => total + word.confidence, 0);
  return sum / candidate.words.length;
}

export function scoreCandidate(
  candidate: StreamCandidate,
  reference: ReferenceWord[],
  cursor: number,
): ScoredCandidate {
  const alignment = alignCandidate(candidate, reference, cursor);
  const modelConfidence = meanCandidateConfidence(candidate);
  const scriptPurity = alphabetPurity(candidate.transcript, candidate.language);
  const score =
    alignment.exactMatches === 0 || !alignment.isValidJump
      ? 0
      : alignment.matchQuality * 0.6 +
        modelConfidence * 0.25 +
        scriptPurity * 0.15;

  return { candidate, alignment, modelConfidence, scriptPurity, score };
}

export function chooseDecoderCandidate(
  candidates: StreamCandidate[],
  reference: ReferenceWord[],
  cursor: number,
): DecoderDecision | null {
  const scored = candidates
    .map((candidate) => scoreCandidate(candidate, reference, cursor))
    .filter((candidate) => candidate.alignment.exactMatches > 0 && candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  if (scored.length === 0) return null;

  let winner = scored[0]!;
  let reason: DecoderDecision["reason"] = "score";
  const runnerUp = scored[1];
  if (runnerUp && Math.abs(winner.score - runnerUp.score) <= 0.05) {
    const expectedLanguage = reference[cursor]?.language;
    if (
      expectedLanguage &&
      winner.candidate.language !== runnerUp.candidate.language &&
      runnerUp.candidate.language === expectedLanguage
    ) {
      winner = runnerUp;
      reason = "expected-language";
    } else if (
      runnerUp.alignment.exactMatches > winner.alignment.exactMatches
    ) {
      winner = runnerUp;
      reason = "matches";
    } else if (runnerUp.modelConfidence > winner.modelConfidence) {
      winner = runnerUp;
      reason = "confidence";
    }
  }

  return {
    winner,
    alternatives: [winner, ...scored.filter((candidate) => candidate !== winner)],
    reason,
  };
}

export function intervalOverlapRatio(
  left: Pick<StreamCandidate, "start" | "duration">,
  right: Pick<StreamCandidate, "start" | "duration">,
): number {
  const leftEnd = left.start + left.duration;
  const rightEnd = right.start + right.duration;
  const overlap = Math.max(0, Math.min(leftEnd, rightEnd) - Math.max(left.start, right.start));
  return overlap / Math.max(0.001, Math.min(left.duration, right.duration));
}
