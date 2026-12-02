import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as lancedb from "@lancedb/lancedb";
import { loadTmdbCatalog } from "./tmdb.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(path.join(root, ".env"));

const tmdbKey = (process.env.TMDB_API_KEY || "").trim();
if (!tmdbKey) {
  throw new Error("Crie o arquivo .env com TMDB_API_KEY=sua_chave. A chave gratuita sai em https://www.themoviedb.org/settings/api");
}

const tmdbCatalog = await loadTmdbCatalog(tmdbKey);
const catalog = tmdbCatalog.titles;
const modelFile = path.join(root, "data", "model.json");
const sourceFile = path.join(root, "data", "catalog-source.txt");
const catalogSource = fs.existsSync(sourceFile) ? fs.readFileSync(sourceFile, "utf8").trim() : "";
if (catalogSource !== "tmdb") {
  if (fs.existsSync(modelFile)) fs.rmSync(modelFile);
  fs.writeFileSync(sourceFile, "tmdb\n");
}
const tableName = "titles";
const db = await lancedb.connect(path.join(root, "data", "lancedb"));

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 80 * 1024 * 1024) {
        reject(new Error("Corpo da requisição grande demais."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

async function openTable() {
  const names = await db.tableNames();
  if (!names.includes(tableName)) return null;
  return db.openTable(tableName);
}

function asNumbers(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(Number);
  if (ArrayBuffer.isView(value)) return Array.from(value, Number);
  return Array.from(value, Number);
}

function toItem(row) {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    year: row.year,
    rating: row.rating,
    duration: row.duration,
    genres: row.genres,
    description: row.description,
    poster: row.poster || "",
    vector: asNumbers(row.vector),
    distance: row._distance ?? null,
  };
}

function safeIds(ids) {
  return (Array.isArray(ids) ? ids : []).filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
}

async function statusPayload() {
  const table = await openTable();
  return {
    hasModel: fs.existsSync(modelFile),
    vectorCount: table ? await table.countRows() : 0,
    titleCount: catalog.length,
  };
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/titles") {
    sendJson(response, 200, { titles: catalog });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/search") {
    const query = url.searchParams.get("q")?.trim() || "";
    if (query.length < 2) {
      sendJson(response, 200, { titles: [] });
      return;
    }
    const type = url.searchParams.get("type") || "";
    sendJson(response, 200, { titles: await tmdbCatalog.search(query, type) });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/status") {
    sendJson(response, 200, await statusPayload());
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/model") {
    if (!fs.existsSync(modelFile)) {
      sendJson(response, 404, { error: "Nenhum modelo salvo." });
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    fs.createReadStream(modelFile).pipe(response);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/model") {
    const payload = JSON.parse(await readBody(request));
    if (!payload.modelTopology || !payload.weightSpecs || !payload.weightData) {
      sendJson(response, 400, { error: "Modelo incompleto." });
      return;
    }
    fs.writeFileSync(modelFile, JSON.stringify(payload));
    sendJson(response, 200, { saved: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/vectors") {
    const payload = JSON.parse(await readBody(request));
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (!items.length || !Array.isArray(items[0].vector)) {
      sendJson(response, 400, { error: "Envie a lista de vetores." });
      return;
    }
    const dimension = items[0].vector.length;
    const records = items.map((item) => ({
      id: String(item.id),
      title: String(item.title || ""),
      type: String(item.type || ""),
      year: Number(item.year) || 0,
      rating: String(item.rating || ""),
      duration: String(item.duration || ""),
      genres: String(item.genres || ""),
      description: String(item.description || ""),
      poster: String(item.poster || ""),
      vector: asNumbers(item.vector),
    }));
    if (records.some((item) => item.vector.length !== dimension)) {
      sendJson(response, 400, { error: "Os vetores não têm o mesmo tamanho." });
      return;
    }
    await db.createTable(tableName, records, { mode: "overwrite" });
    sendJson(response, 200, { saved: records.length, dimension });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/items") {
    const payload = JSON.parse(await readBody(request));
    const ids = safeIds(payload.ids);
    const table = await openTable();
    if (!table || !ids.length) {
      sendJson(response, 200, { items: [] });
      return;
    }
    const predicate = `id IN (${ids.map((id) => `'${id}'`).join(", ")})`;
    const rows = await table.query().where(predicate).limit(ids.length).toArray();
    sendJson(response, 200, { items: rows.map(toItem) });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/similar") {
    const payload = JSON.parse(await readBody(request));
    const table = await openTable();
    if (!table) {
      sendJson(response, 409, { error: "O índice ainda não foi treinado." });
      return;
    }
    const vector = asNumbers(payload.vector);
    const limit = Math.min(Math.max(Number(payload.limit) || 10, 1), 30);
    const exclude = new Set(safeIds(payload.excludeIds));
    const rows = await table
      .vectorSearch(vector)
      .limit(limit + exclude.size)
      .toArray();
    const items = rows
      .map(toItem)
      .filter((item) => !exclude.has(item.id))
      .slice(0, limit);
    sendJson(response, 200, { items });
    return;
  }

  sendJson(response, 404, { error: "Rota não encontrada." });
}

function serveStatic(request, response, url) {
  const requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filePath = path.resolve(root, `.${requested}`);
  const relative = path.relative(root, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    response.writeHead(403);
    response.end();
    return;
  }
  if (relative.startsWith(`node_modules${path.sep}`) || relative.startsWith(`.git${path.sep}`)) {
    response.writeHead(404);
    response.end();
    return;
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    response.writeHead(404);
    response.end("Não encontrado");
    return;
  }
  response.writeHead(200, {
    "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
  });
  fs.createReadStream(filePath).pipe(response);
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }
    serveStatic(request, response, url);
  } catch (error) {
    if (!response.headersSent) {
      sendJson(response, 500, { error: error.message || "Erro interno." });
    }
  }
});

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => {
  console.log(`Cartaz em http://localhost:${port}`);
  console.log(`Catálogo: ${catalog.length} títulos`);
});
