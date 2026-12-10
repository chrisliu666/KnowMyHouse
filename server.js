import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(__dirname, "public");

function loadDotEnv() {
  const envPath = join(__dirname, ".env");
  if (!existsSync(envPath)) return;

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index < 1) continue;

    const key = trimmed.slice(0, index).trim();
    const value = trimmed
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

loadDotEnv();

const port = Number(process.env.PORT || 4173);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  // 离线 OCR 依赖：wasm 运行时、ONNX 模型、词表
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8"
};

// 离线模式：行政区划从本地 JSON 读取，运行时不依赖任何外部服务。
const locationTreePath = join(publicDir, "data", "guangdong-locations.json");
const fullLocationTree = JSON.parse(readFileSync(locationTreePath, "utf8"));

function getLocationOptions(query) {
  const tree = fullLocationTree;
  const { province, city, district } = query;
  if (!province) return Object.keys(tree);
  if (!city) return Object.keys(tree[province] || {});
  if (!district) return Object.keys(tree[province]?.[city] || {});
  return tree[province]?.[city]?.[district] || [];
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const normalized = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(publicDir, normalized);

  try {
    const content = await readFile(filePath);
    res.writeHead(200, {
      "content-type": mimeTypes[extname(filePath)] || "application/octet-stream"
    });
    res.end(content);
  } catch {
    const content = await readFile(join(publicDir, "index.html"));
    res.writeHead(200, { "content-type": mimeTypes[".html"] });
    res.end(content);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      app: "KnowMyHouse",
      mode: "offline",
      time: new Date().toISOString()
    });
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/api/locations")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    sendJson(res, 200, {
      options: getLocationOptions({
        province: url.searchParams.get("province"),
        city: url.searchParams.get("city"),
        district: url.searchParams.get("district")
      })
    });
    return;
  }

  if (req.method === "GET") {
    await serveStatic(req, res);
    return;
  }

  sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
});

server.listen(port, () => {
  console.log(`KnowMyHouse (offline) running at http://localhost:${port}`);
});
