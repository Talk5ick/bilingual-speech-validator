import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  grant: vi.fn(),
}));

vi.mock("@deepgram/sdk", () => ({
  DeepgramClient: class {
    auth = { v1: { tokens: { grant: mocks.grant } } };
  },
}));

import { POST } from "@/app/api/deepgram/token/route";

describe("Deepgram token route", () => {
  const originalKey = process.env.DEEPGRAM_API_KEY;

  beforeEach(() => {
    mocks.grant.mockReset();
    process.env.DEEPGRAM_API_KEY = "server-only-test-key";
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.DEEPGRAM_API_KEY;
    else process.env.DEEPGRAM_API_KEY = originalKey;
  });

  it("returns a short-lived token without leaking the API key", async () => {
    mocks.grant.mockResolvedValue({ access_token: "temporary-jwt", expires_in: 30 });
    const response = await POST();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.parse(body)).toEqual({ accessToken: "temporary-jwt", expiresIn: 30 });
    expect(body).not.toContain("server-only-test-key");
  });

  it("explains missing local configuration", async () => {
    delete process.env.DEEPGRAM_API_KEY;
    const response = await POST();

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining(".env.local"),
    });
  });

  it("maps authorization failures to a Member-permission message", async () => {
    mocks.grant.mockRejectedValue({ statusCode: 403 });
    const response = await POST();

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining("Member permission"),
    });
  });
});
