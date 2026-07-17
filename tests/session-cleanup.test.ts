import { describe, expect, it, vi } from "vitest";
import { releaseFailedSession } from "@/lib/session-cleanup";

describe("failed session cleanup", () => {
  it("closes the decoder pair and releases the microphone", async () => {
    const session = { closeNow: vi.fn() };
    const microphone = { stop: vi.fn().mockResolvedValue(undefined) };

    await releaseFailedSession(session, microphone);

    expect(session.closeNow).toHaveBeenCalledOnce();
    expect(microphone.stop).toHaveBeenCalledOnce();
  });
});
