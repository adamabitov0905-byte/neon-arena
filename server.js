import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const W = 960;
const H = 600;
const COIN_COUNT = 10;
const SPEED = 260;
const PICK_RADIUS = 26;
const COLORS = ["#22d3ee", "#7c5cff", "#ff3d81", "#ffd166", "#4ade80", "#f472b6", "#38bdf8", "#a78bfa"];

const rooms = new Map();

function spawnCoin() {
  return {
    x: 40 + Math.random() * (W - 80),
    y: 40 + Math.random() * (H - 80)
  };
}

function getRoom(id) {
  let room = rooms.get(id);
  if (!room) {
    room = { id, players: new Map(), coins: [], timer: null, lastTick: Date.now() };
    for (let i = 0; i < COIN_COUNT; i += 1) room.coins.push(spawnCoin());
    rooms.set(id, room);
  }
  return room;
}

function snapshot(room) {
  return {
    type: "state",
    players: [...room.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      x: Math.round(p.x),
      y: Math.round(p.y),
      score: p.score,
      color: p.color
    })),
    coins: room.coins.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y) }))
  };
}

function broadcast(room, payload) {
  const data = JSON.stringify(payload);
  for (const player of room.players.values()) {
    if (player.ws.readyState === 1) {
      try {
        player.ws.send(data);
      } catch {
        room.players.delete(player.id);
      }
    }
  }
}

function tick(room) {
  const now = Date.now();
  const dt = Math.min(0.25, (now - room.lastTick) / 1000);
  room.lastTick = now;
  const maxStep = SPEED * dt;
  const taken = [];

  for (const player of room.players.values()) {
    if (player.tx !== null) {
      const dx = player.tx - player.x;
      const dy = player.ty - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const step = Math.min(maxStep, dist);
        player.x += (dx / dist) * step;
        player.y += (dy / dist) * step;
      }
    }
    for (let i = 0; i < room.coins.length; i += 1) {
      const coin = room.coins[i];
      if (Math.hypot(coin.x - player.x, coin.y - player.y) < PICK_RADIUS) {
        player.score += 1;
        taken.push(i);
      }
    }
  }

  if (taken.length) {
    room.coins = room.coins.filter((_, index) => !taken.includes(index));
    while (room.coins.length < COIN_COUNT) room.coins.push(spawnCoin());
  }

  broadcast(room, snapshot(room));
}

function ensureTimer(room) {
  if (room.timer) return;
  room.lastTick = Date.now();
  room.timer = setInterval(() => tick(room), 100);
}

function stopIfEmpty(room) {
  if (room.players.size === 0 && room.timer) {
    clearInterval(room.timer);
    room.timer = null;
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  let rel = url.pathname === "/" ? "/index.html" : url.pathname;
  rel = rel.replace(/\.\./g, "");
  const file = path.join(__dirname, "public", rel);

  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Не найдено");
      return;
    }
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws, req) => {
  const url = new URL(req.url, "http://localhost");
  const roomId = (url.searchParams.get("room") || "lobby").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) || "lobby";
  const name = (url.searchParams.get("name") || "Игрок").slice(0, 14) || "Игрок";

  const room = getRoom(roomId);
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const player = {
    id,
    ws,
    name,
    x: 60 + Math.random() * (W - 120),
    y: 60 + Math.random() * (H - 120),
    tx: null,
    ty: null,
    score: 0,
    color: COLORS[room.players.size % COLORS.length]
  };
  room.players.set(id, player);

  ws.send(JSON.stringify({ type: "init", you: id, w: W, h: H }));
  ws.send(JSON.stringify(snapshot(room)));

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || msg.type !== "move") return;
    const x = Number(msg.x);
    const y = Number(msg.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    player.tx = Math.max(16, Math.min(W - 16, x));
    player.ty = Math.max(16, Math.min(H - 16, y));
  });

  const drop = () => {
    if (room.players.delete(id)) {
      broadcast(room, snapshot(room));
      stopIfEmpty(room);
      if (room.players.size === 0) rooms.delete(roomId);
    }
  };
  ws.on("close", drop);
  ws.on("error", drop);

  ensureTimer(room);
  broadcast(room, snapshot(room));
});

server.listen(PORT, () => {
  console.log(`Neon Arena listening on ${PORT}`);
});
