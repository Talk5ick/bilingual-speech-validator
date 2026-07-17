"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AssessmentSession } from "@/lib/assessment";
import { FinalCandidateBuffer } from "@/lib/arbitration-buffer";
import { PcmMicrophone } from "@/lib/audio-capture";
import { DualDeepgramSession } from "@/lib/deepgram-session";
import {
  chooseDecoderCandidate,
  intervalOverlapRatio,
  scoreCandidate,
} from "@/lib/matching";
import { generateSpeech, randomSeed } from "@/lib/speech";
import { releaseFailedSession } from "@/lib/session-cleanup";
import type {
  GeneratedSpeech,
  LanguageCode,
  ReferenceWordState,
  SessionMetrics,
  StreamCandidate,
} from "@/lib/types";

type SessionPhase =
  | "idle"
  | "connecting"
  | "listening"
  | "stopping"
  | "complete"
  | "error";

interface DecoderView {
  transcript: string;
  confidence: number;
  scriptMatch: number;
  connected: boolean;
}

const EMPTY_DECODERS: Record<LanguageCode, DecoderView> = {
  "en-US": { transcript: "Waiting for speech…", confidence: 0, scriptMatch: 0, connected: false },
  ar: { transcript: "في انتظار الكلام…", confidence: 0, scriptMatch: 0, connected: false },
};

const subscribeToHydration = () => () => undefined;
const hydratedSnapshot = () => true;
const serverSnapshot = () => false;

function formatPercent(value: number): string {
  return `${Math.round(value)}%`;
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

function statusCopy(phase: SessionPhase): { eyebrow: string; label: string } {
  switch (phase) {
    case "connecting":
      return { eyebrow: "Preparing", label: "Opening both language channels" };
    case "listening":
      return { eyebrow: "Live", label: "Listening and matching" };
    case "stopping":
      return { eyebrow: "Finalising", label: "Collecting the last words" };
    case "complete":
      return { eyebrow: "Complete", label: "Practice report ready" };
    case "error":
      return { eyebrow: "Attention", label: "Session needs a retry" };
    default:
      return { eyebrow: "Ready", label: "Two decoders, one microphone" };
  }
}

function WaveIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12h2m2-4v8m3-12v16m3-12v8m3-6v4m3-2h2" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 7v5h-5M4 17v-5h5" />
      <path d="M6.1 9a7 7 0 0 1 11.5-2L20 9M4 15l2.4 2A7 7 0 0 0 18 15" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3m-3 0h6" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2" />
    </svg>
  );
}

const DecoderCard = memo(function DecoderCard({
  language,
  view,
  selected,
}: {
  language: LanguageCode;
  view: DecoderView;
  selected: boolean;
}) {
  const arabic = language === "ar";
  return (
    <article className={`decoder-card ${selected ? "decoder-card--selected" : ""}`}>
      <div className="decoder-card__heading">
        <div>
          <span className="decoder-card__code">{arabic ? "AR" : "EN"}</span>
          <h3 lang={arabic ? "ar" : "en"}>{arabic ? "المحلل العربي" : "English decoder"}</h3>
        </div>
        <span className={`connection-dot ${view.connected ? "is-connected" : ""}`}>
          {view.connected ? "Connected" : "Offline"}
        </span>
      </div>
      <p
        className={`decoder-card__transcript ${arabic ? "is-arabic" : ""}`}
        dir={arabic ? "rtl" : "ltr"}
        lang={arabic ? "ar" : "en"}
      >
        {view.transcript}
      </p>
      <dl className="decoder-card__metrics">
        <div>
          <dt>Model confidence</dt>
          <dd>{formatPercent(view.confidence)}</dd>
        </div>
        <div>
          <dt>Script match</dt>
          <dd>{formatPercent(view.scriptMatch)}</dd>
        </div>
      </dl>
      <div className="decoder-card__footer">
        <span className={selected ? "winner-pill is-selected" : "winner-pill"}>
          {selected ? "Selected signal" : "Comparing signal"}
        </span>
        <span>Nova-3 · {language}</span>
      </div>
    </article>
  );
});

function ResultsPanel({ metrics }: { metrics: SessionMetrics }) {
  return (
    <section className="results-panel" aria-labelledby="results-title">
      <div className="section-kicker">Session report</div>
      <h2 id="results-title">What the reading revealed</h2>
      <p className="results-panel__note">
        Script accuracy measures word agreement. Model confidence is Deepgram&apos;s certainty,
        not a pronunciation or accent score.
      </p>
      <div className="results-panel__hero">
        <div>
          <strong>{formatPercent(metrics.accuracy)}</strong>
          <span>Script accuracy</span>
        </div>
        <div>
          <strong>{formatPercent(metrics.completion)}</strong>
          <span>Completion</span>
        </div>
        <div>
          <strong>{formatPercent(metrics.confidence)}</strong>
          <span>Model confidence</span>
        </div>
      </div>
      <dl className="results-panel__counts">
        <div><dt>Matched</dt><dd>{metrics.matched}</dd></div>
        <div><dt>Omitted</dt><dd>{metrics.omissions}</dd></div>
        <div><dt>Substituted</dt><dd>{metrics.substitutions}</dd></div>
        <div><dt>Extra</dt><dd>{metrics.insertions}</dd></div>
      </dl>
      <div className="language-results">
        {(["en-US", "ar"] as const).map((language) => {
          const item = metrics.byLanguage[language];
          return (
            <div key={language}>
              <span>{language === "ar" ? "Arabic" : "English"}</span>
              <strong>{formatPercent(item.accuracy)}</strong>
              <small>{item.matched} of {item.attempted} attempted words matched</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function SpeechValidator({ initialSpeech }: { initialSpeech: GeneratedSpeech }) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    hydratedSnapshot,
    serverSnapshot,
  );
  const [speech, setSpeech] = useState(initialSpeech);
  const [phase, setPhase] = useState<SessionPhase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageCode | null>(null);
  const [interimIndices, setInterimIndices] = useState<Set<number>>(() => new Set());
  const initialAssessment = useMemo(() => new AssessmentSession(initialSpeech), [initialSpeech]);
  const [metrics, setMetrics] = useState<SessionMetrics>(() => initialAssessment.metrics());
  const [wordStates, setWordStates] = useState<readonly ReferenceWordState[]>(
    initialAssessment.wordStates,
  );
  const [decoders, setDecoders] = useState<Record<LanguageCode, DecoderView>>(
    EMPTY_DECODERS,
  );

  const assessmentRef = useRef(new AssessmentSession(initialSpeech));
  const sessionRef = useRef<DualDeepgramSession | null>(null);
  const microphoneRef = useRef<PcmMicrophone | null>(null);
  const pendingFinalsRef = useRef(new FinalCandidateBuffer());
  const latestCandidatesRef = useRef<Partial<Record<LanguageCode, StreamCandidate>>>({});
  const arbitrationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const audioFillRef = useRef<HTMLSpanElement | null>(null);
  const audioFrameRef = useRef<number | null>(null);
  const flushFinalCandidatesRef = useRef<(force?: boolean) => void>(() => undefined);
  const processCandidateRef = useRef<(candidate: StreamCandidate) => void>(() => undefined);

  const refreshAssessment = useCallback(() => {
    const assessment = assessmentRef.current;
    setWordStates([...assessment.wordStates]);
    setMetrics(assessment.metrics());
  }, []);

  const applyCleanSessionState = useCallback((assessment: AssessmentSession) => {
    pendingFinalsRef.current.clear();
    latestCandidatesRef.current = {};
    setWordStates([...assessment.wordStates]);
    setMetrics(assessment.metrics());
    setElapsed(0);
    setError(null);
    setSelectedLanguage(null);
    setInterimIndices(new Set());
    setDecoders(EMPTY_DECODERS);
  }, []);

  const flushFinalCandidates = useCallback((force = false) => {
    const pending = force
      ? pendingFinalsRef.current.drainAll()
      : pendingFinalsRef.current.drainReady();
    const assessment = assessmentRef.current;

    while (pending.length > 0) {
      const anchor = pending.shift()!;
      const group = [anchor];
      for (let index = pending.length - 1; index >= 0; index -= 1) {
        if (intervalOverlapRatio(anchor, pending[index]!) >= 0.25) {
          group.push(pending[index]!);
          pending.splice(index, 1);
        }
      }
      const decision = chooseDecoderCandidate(group, speech.words, assessment.cursor);
      if (decision && assessment.commit(decision)) {
        const language = decision.winner.candidate.language;
        setSelectedLanguage(language);
        setDecoders((current) => ({
          ...current,
          [language]: {
            ...current[language],
            scriptMatch: decision.winner.alignment.matchQuality * 100,
          },
        }));
      }
    }
    setInterimIndices(new Set());
    refreshAssessment();
    const remainingDelay = pendingFinalsRef.current.delayUntilReady();
    if (remainingDelay !== null && !arbitrationTimerRef.current) {
      arbitrationTimerRef.current = setTimeout(() => {
        arbitrationTimerRef.current = null;
        flushFinalCandidatesRef.current();
      }, Math.max(1, remainingDelay));
    }
  }, [refreshAssessment, speech.words]);

  const processCandidate = useCallback(
    (candidate: StreamCandidate) => {
      const assessment = assessmentRef.current;
      const scored = scoreCandidate(candidate, speech.words, assessment.cursor);
      latestCandidatesRef.current[candidate.language] = candidate;
      setDecoders((current) => ({
        ...current,
        [candidate.language]: {
          ...current[candidate.language],
          transcript: candidate.transcript,
          confidence: scored.modelConfidence * 100,
          scriptMatch: scored.alignment.matchQuality * 100,
        },
      }));

      if (candidate.isFinal) {
        if (assessment.hasConsumed(candidate)) return;
        const delay = pendingFinalsRef.current.push(candidate);
        if (arbitrationTimerRef.current) clearTimeout(arbitrationTimerRef.current);
        arbitrationTimerRef.current = setTimeout(() => {
          arbitrationTimerRef.current = null;
          flushFinalCandidates();
        }, delay);
        return;
      }

      const recent = Object.values(latestCandidatesRef.current).filter(
        (item): item is StreamCandidate => Boolean(item),
      );
      const comparable = recent.filter(
        (item) => item === candidate || intervalOverlapRatio(item, candidate) >= 0.2,
      );
      const decision = chooseDecoderCandidate(comparable, speech.words, assessment.cursor);
      if (decision) {
        setSelectedLanguage(decision.winner.candidate.language);
        setInterimIndices(new Set(decision.winner.alignment.matchedIndices));
      } else {
        setInterimIndices(new Set());
      }
    },
    [flushFinalCandidates, speech.words],
  );

  useEffect(() => {
    flushFinalCandidatesRef.current = flushFinalCandidates;
    processCandidateRef.current = processCandidate;
  }, [flushFinalCandidates, processCandidate]);

  const resetForSpeech = useCallback((nextSpeech: GeneratedSpeech) => {
    const assessment = new AssessmentSession(nextSpeech);
    assessmentRef.current = assessment;
    setSpeech(nextSpeech);
    applyCleanSessionState(assessment);
  }, [applyCleanSessionState]);

  const failActiveSession = useCallback(async (message: string) => {
    if (arbitrationTimerRef.current) {
      clearTimeout(arbitrationTimerRef.current);
      arbitrationTimerRef.current = null;
    }
    const session = sessionRef.current;
    const microphone = microphoneRef.current;
    sessionRef.current = null;
    microphoneRef.current = null;
    await releaseFailedSession(session, microphone);
    startTimeRef.current = null;
    setError(message);
    setPhase("error");
  }, []);

  const startSession = useCallback(async () => {
    if (phase === "connecting" || phase === "listening" || phase === "stopping") return;
    const assessment = new AssessmentSession(speech);
    assessmentRef.current = assessment;
    applyCleanSessionState(assessment);
    setPhase("connecting");

    const microphone = new PcmMicrophone(({ pcm, level }) => {
      sessionRef.current?.send(pcm);
      if (!audioFrameRef.current) {
        audioFrameRef.current = requestAnimationFrame(() => {
          audioFillRef.current?.style.setProperty("transform", `scaleX(${level})`);
          audioFrameRef.current = null;
        });
      }
    });
    microphoneRef.current = microphone;

    try {
      await microphone.prepare();
      const session = await DualDeepgramSession.connect({
        onCandidate: (candidate) => processCandidateRef.current(candidate),
        onConnectionState: (language, connected) => {
          setDecoders((current) => ({
            ...current,
            [language]: { ...current[language], connected },
          }));
        },
        onError: (message) => void failActiveSession(message),
      });
      sessionRef.current = session;
      await microphone.start();
      startTimeRef.current = performance.now();
      setPhase("listening");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "The session could not start.";
      await failActiveSession(message);
    }
  }, [applyCleanSessionState, failActiveSession, phase, speech]);

  const stopSession = useCallback(async () => {
    if (phase !== "listening") return;
    setPhase("stopping");
    await microphoneRef.current?.stop();
    microphoneRef.current = null;
    await sessionRef.current?.finish();
    sessionRef.current = null;
    if (arbitrationTimerRef.current) {
      clearTimeout(arbitrationTimerRef.current);
      arbitrationTimerRef.current = null;
    }
    flushFinalCandidates(true);
    startTimeRef.current = null;
    setPhase("complete");
  }, [flushFinalCandidates, phase]);

  const regenerate = useCallback(() => {
    if (phase === "connecting" || phase === "listening" || phase === "stopping") return;
    let seed = randomSeed();
    if (Math.abs(seed) % 2 === Math.abs(speech.seed) % 2) seed += 1;
    resetForSpeech(generateSpeech(seed));
    setPhase("idle");
  }, [phase, resetForSpeech, speech.seed]);

  useEffect(() => {
    if (phase !== "listening") return;
    const timer = window.setInterval(() => {
      if (startTimeRef.current !== null) {
        setElapsed(Math.floor((performance.now() - startTimeRef.current) / 1000));
      }
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase !== "listening") return;
    const currentWord = speech.words[metrics.attempted];
    if (!currentWord) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(currentWord.id)?.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
      inline: "nearest",
    });
  }, [metrics.attempted, phase, speech.words]);

  useEffect(() => {
    return () => {
      if (arbitrationTimerRef.current) clearTimeout(arbitrationTimerRef.current);
      if (audioFrameRef.current) cancelAnimationFrame(audioFrameRef.current);
      sessionRef.current?.closeNow();
      void microphoneRef.current?.stop();
    };
  }, []);

  const status = statusCopy(phase);
  const busy = phase === "connecting" || phase === "listening" || phase === "stopping";
  const currentIndex = metrics.attempted < speech.words.length ? metrics.attempted : -1;

  return (
    <main className="app-frame">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Mizān speech laboratory home">
          <span className="brand__mark">M</span>
          <span><strong>Mizān</strong><small>Speech laboratory</small></span>
        </a>
        <div className="site-header__note">
          <WaveIcon />
          <span>Arabic + English</span>
          <span className="site-header__rule" />
          <span>Local session</span>
        </div>
      </header>

      <section className="intro" id="top">
        <div>
          <p className="section-kicker">Live bilingual reading analysis</p>
          <h1>Follow the words.<br /><em>Trust the signal.</em></h1>
        </div>
        <p className="intro__copy">
          One microphone feeds two monolingual listeners. Mizān compares their confidence
          and their fit to the prepared script, then follows the stronger reading in real time.
        </p>
      </section>

      <section className="session-strip" aria-live="polite">
        <div className={`session-status session-status--${phase}`}>
          <span className="session-status__pulse" />
          <div><small>{status.eyebrow}</small><strong>{status.label}</strong></div>
        </div>
        <div className="audio-meter" aria-label="Microphone level">
          <span ref={audioFillRef} />
        </div>
        <dl className="session-strip__stats">
          <div><dt>Elapsed</dt><dd>{formatTime(elapsed)}</dd></div>
          <div><dt>Progress</dt><dd>{formatPercent(metrics.completion)}</dd></div>
          <div><dt>Matched</dt><dd>{metrics.matched}<span>/200</span></dd></div>
        </dl>
      </section>

      {error ? (
        <div className="error-banner" role="alert">
          <strong>We could not keep both language channels open.</strong>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="workspace">
        <section
          className="script-panel"
          aria-labelledby="speech-title"
          data-speech-seed={speech.seed}
        >
          <header className="script-panel__header">
            <div>
              <p className="section-kicker">Prepared speech · 200 words</p>
              <h2 id="speech-title">{speech.title}</h2>
            </div>
            <button className="ghost-button" type="button" onClick={regenerate} disabled={!hydrated || busy}>
              <RefreshIcon /> New speech
            </button>
          </header>

          <div className="script-legend" aria-label="Word status legend">
            <span><i className="legend-pending" />Pending</span>
            <span><i className="legend-current" />Current</span>
            <span><i className="legend-match" />Matched</span>
            <span><i className="legend-omitted" />Omitted</span>
            <span><i className="legend-substitution" />Different</span>
          </div>

          <div className="speech-sheet">
            {speech.blocks.map((block) => (
              <article
                key={block.id}
                className={`speech-block ${block.language === "ar" ? "speech-block--arabic" : ""}`}
                dir={block.direction}
                lang={block.language === "ar" ? "ar" : "en"}
              >
                <span className="speech-block__number" aria-hidden="true">
                  {(block.index + 1).toString().padStart(2, "0")}
                </span>
                <p>
                  {block.words.map((word) => {
                    const state = wordStates[word.index] ?? "pending";
                    const interim = interimIndices.has(word.index) && state === "pending";
                    const current = word.index === currentIndex && phase === "listening";
                    const className = [
                      "speech-word",
                      `speech-word--${state}`,
                      interim ? "speech-word--interim" : "",
                      current ? "speech-word--current" : "",
                    ].filter(Boolean).join(" ");
                    return (
                      <span
                        id={word.id}
                        key={word.id}
                        className={className}
                        aria-current={current ? "true" : undefined}
                        data-state={state}
                      >
                        {word.text}{" "}
                      </span>
                    );
                  })}
                </p>
              </article>
            ))}
          </div>

          <footer className="script-controls">
            <div>
              <span className="script-controls__label">Reading control</span>
              <p>{phase === "listening" ? "Speak naturally; short corrections are allowed." : "Your audio is never recorded or stored."}</p>
            </div>
            {phase === "listening" ? (
              <button className="primary-button primary-button--stop" type="button" onClick={stopSession}>
                <StopIcon /> Finish reading
              </button>
            ) : (
              <button
                className="primary-button"
                type="button"
                onClick={startSession}
                disabled={!hydrated || phase === "connecting" || phase === "stopping"}
              >
                <MicIcon />
                {phase === "connecting" ? "Opening channels…" : phase === "stopping" ? "Finalising…" : "Start reading"}
              </button>
            )}
          </footer>
        </section>

        <aside className="analysis-rail" aria-label="Live decoder analysis">
          <div className="analysis-rail__header">
            <div><p className="section-kicker">Signal comparison</p><h2>Decoder desk</h2></div>
            <span className="live-badge">{phase === "listening" ? "Live" : "Standby"}</span>
          </div>
          <DecoderCard language="en-US" view={decoders["en-US"]} selected={selectedLanguage === "en-US"} />
          <DecoderCard language="ar" view={decoders.ar} selected={selectedLanguage === "ar"} />

          {phase === "complete" ? <ResultsPanel metrics={metrics} /> : (
            <section className="method-note">
              <span className="method-note__index">01</span>
              <div>
                <h3>How selection works</h3>
                <p>Script alignment carries the most weight, followed by model confidence and alphabet purity.</p>
                <div className="weight-bar" aria-label="Selection weights: 60 percent match, 25 percent confidence, 15 percent alphabet">
                  <span /><span /><span />
                </div>
                <dl><div><dt>Match</dt><dd>60</dd></div><div><dt>Confidence</dt><dd>25</dd></div><div><dt>Alphabet</dt><dd>15</dd></div></dl>
              </div>
            </section>
          )}
        </aside>
      </div>

      <footer className="page-footer">
        <span>Mizān / ميزان</span>
        <p>Script adherence only. No audio saved. No pronunciation claims.</p>
        <span>Powered by Deepgram Nova-3</span>
      </footer>
    </main>
  );
}
