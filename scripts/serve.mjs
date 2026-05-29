import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const host = process.env.HOST ?? "127.0.0.1";
const preferredPort = Number(process.env.PORT ?? 5173);
const maxAttempts = 20;

const mimeTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"],
  [".png", "image/png"],
]);

const server = createServer(async (request, response) => {
  const filePath = resolveRequestPath(request.url ?? "/");
  if (!filePath) {
    sendText(response, 403, "Forbidden");
    return;
  }

  try {
    const info = await stat(filePath);
    const finalPath = info.isDirectory() ? path.join(filePath, "index.html") : filePath;
    const finalInfo = await stat(finalPath);

    if (!finalInfo.isFile()) {
      sendText(response, 404, "Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Length": finalInfo.size,
      "Content-Type": mimeTypes.get(path.extname(finalPath)) ?? "application/octet-stream",
    });
    createReadStream(finalPath).pipe(response);
  } catch {
    sendText(response, 404, "Not found");
  }
});

const port = await findOpenPort(preferredPort);
server.listen(port, host, () => {
  const suffix = port === preferredPort ? "" : ` (${preferredPort} が使用中だったため ${port} を使用)`;
  console.log(`Serving ${root}`);
  console.log(`Open http://${host}:${port}/${suffix}`);
});

function resolveRequestPath(requestUrl) {
  const url = new URL(requestUrl, `http://${host}`);
  const decodedPath = decodeURIComponent(url.pathname);
  const requestedPath = path.resolve(root, `.${decodedPath}`);
  const isInsideRoot = requestedPath === root || requestedPath.startsWith(`${root}${path.sep}`);
  return isInsideRoot ? requestedPath : null;
}

async function findOpenPort(startPort) {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const port = startPort + attempt;
    if (await canListen(port)) return port;
  }

  throw new Error(`${startPort} から ${startPort + maxAttempts - 1} まで空きポートがありません`);
}

function canListen(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.once("listening", () => {
      probe.close(() => resolve(true));
    });
    probe.listen(port, host);
  });
}

function sendText(response, statusCode, text) {
  response.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(text);
}
