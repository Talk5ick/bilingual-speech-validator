export interface ClosableSpeechSession {
  closeNow(): void;
}

export interface StoppableMicrophone {
  stop(): Promise<void>;
}

export async function releaseFailedSession(
  session: ClosableSpeechSession | null,
  microphone: StoppableMicrophone | null,
): Promise<void> {
  session?.closeNow();
  await microphone?.stop();
}
