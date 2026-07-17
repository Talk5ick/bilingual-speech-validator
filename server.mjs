import { createServer } from "node:http";
import next from "next";
import nextEnv from "@next/env";
import { DeepgramClient } from "@deepgram/sdk";
import { WebSocket, WebSocketServer } from "ws";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 3000);
const directory = process.cwd();
const { loadEnvConfig } = nextEnv;

loadEnvConfig(directory, dev);

const app = next({ dev, hostname, port, dir: directory });
const handle = app.getRequestHandler();
const webSocketServer = new WebSocketServer({ noServer: true });

function connectionOptions(language) {
  return {
    model: "nova-3",
    language,
    encoding: "linear16",
    sample_rate: 16_000,
    channels: 1,
    interim_results: "true",
    endpointing: 300,
    punctuate: "true",
    smart_format: "true",
    reconnectAttempts: 0,
    connectionTimeoutInSeconds: 10,
  };
}

function sendJson(socket, payload) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
}

async function openDeepgramPair(browserSocket) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    sendJson(browserSocket, {
      type: "error",
      message: "Deepgram is not configured. Add DEEPGRAM_API_KEY to .env.local.",
    });
    browserSocket.close(1011, "Deepgram is not configured");
    return;
  }

  const client = new DeepgramClient({ apiKey, reconnect: false });
  const languages = ["en-US", "ar"];
  let pair = [];
  let closing = false;

  const closePair = () => {
    closing = true;
    for (const connection of pair) connection.close();
    pair = [];
  };

  try {
    pair = await Promise.all(
      languages.map((language) => client.listen.v1.connect(connectionOptions(language))),
    );

    pair.forEach((connection, index) => {
      const language = languages[index];
      connection.on("message", (message) => {
        if (message.type === "Results") {
          sendJson(browserSocket, { type: "result", language, payload: message });
        }
      });
      connection.on("error", () => {
        if (closing) return;
        sendJson(browserSocket, {
          type: "error",
          message: `${language === "ar" ? "Arabic" : "English"} transcription encountered an error.`,
        });
        closePair();
        browserSocket.close(1011, "Deepgram stream error");
      });
      connection.on("close", () => {
        if (closing) return;
        sendJson(browserSocket, {
          type: "error",
          message: `${language === "ar" ? "Arabic" : "English"} transcription disconnected.`,
        });
        closePair();
        browserSocket.close(1011, "Deepgram stream closed");
      });
      connection.connect();
    });

    await Promise.all(pair.map((connection) => connection.waitForOpen()));
    sendJson(browserSocket, { type: "ready", languages });
  } catch {
    closePair();
    sendJson(browserSocket, {
      type: "error",
      message: "The local server could not open both Deepgram transcription streams.",
    });
    browserSocket.close(1011, "Deepgram connection failed");
    return;
  }

  browserSocket.on("message", (data, isBinary) => {
    if (isBinary) {
      for (const connection of pair) connection.sendMedia(data);
      return;
    }

    try {
      const message = JSON.parse(data.toString());
      if (message.type === "finish") {
        closing = true;
        for (const connection of pair) connection.sendFinalize({ type: "Finalize" });
        setTimeout(() => {
          for (const connection of pair) {
            try {
              connection.sendCloseStream({ type: "CloseStream" });
            } catch {
              connection.close();
            }
          }
          closePair();
          if (browserSocket.readyState === WebSocket.OPEN) browserSocket.close(1000);
        }, 2_000);
      }
    } catch {
      sendJson(browserSocket, { type: "error", message: "Invalid local audio message." });
    }
  });

  browserSocket.on("close", closePair);
  browserSocket.on("error", closePair);
}

await app.prepare();

const handleUpgrade = app.getUpgradeHandler();
const server = createServer((request, response) => {
  handle(request, response);
});

server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (pathname !== "/api/deepgram/live") {
    handleUpgrade(request, socket, head);
    return;
  }

  webSocketServer.handleUpgrade(request, socket, head, (browserSocket) => {
    webSocketServer.emit("connection", browserSocket, request);
  });
});

webSocketServer.on("connection", (browserSocket) => {
  void openDeepgramPair(browserSocket);
});

server.listen(port, hostname, () => {
  console.log(`Mizān is ready at http://${hostname}:${port}`);
});
