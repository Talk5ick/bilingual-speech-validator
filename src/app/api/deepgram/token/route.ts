import { DeepgramClient } from "@deepgram/sdk";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "Deepgram is not configured. Add DEEPGRAM_API_KEY to .env.local and restart the server.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const client = new DeepgramClient({ apiKey });
    const token = await client.auth.v1.tokens.grant();
    return NextResponse.json(
      {
        accessToken: token.access_token,
        expiresIn: token.expires_in ?? 30,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const statusCode =
      typeof error === "object" && error && "statusCode" in error
        ? Number(error.statusCode)
        : 500;
    const forbidden = statusCode === 401 || statusCode === 403;
    return NextResponse.json(
      {
        error: forbidden
          ? "Deepgram rejected token creation. Use an API key with Member permission."
          : "Deepgram token creation failed. Check the key and your network, then retry.",
      },
      {
        status: forbidden ? 403 : 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
