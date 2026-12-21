"use strict";
// Sparky relay: passes commands from the robot page to the ESP32 and events back.
// Both sides connect OUT to this server, so no router ports need opening.
const http = require("http");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 10000;
const ROBOT_KEY = process.env.ROBOT_KEY || "";
const PAGE_KEY = process.env.PAGE_KEY || "";
if (!ROBOT_KEY || !PAGE_KEY) {
  console.error("Set the ROBOT_KEY and PAGE_KEY environment variables, then start again.");
  process.exit(1);
}

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

// only these command shapes may reach the robot
const CMD_OK = /^(MOVE|DRV|FLIP|TSTREAM):[-A-Za-z0-9:]{1,40}$/;
const ROOM_OK = /^[A-Za-z0-9]{8,64}$/;
const STOP = "MOVE:S:0:0:0";

const rooms = new Map(); // room -> { robot: ws|null, pages: Set<ws> }
const getRoom = (r) => { if (!rooms.has(r)) rooms.set(r, { robot: null, pages: new Set() }); return rooms.get(r); };
const send = (ws, t) => { if (ws && ws.readyState === 1) ws.send(t); };

const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("sparky relay ok");
    return;
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 256 });

function tooFast(ws, limit) {
  const now = Date.now();
  if (now - ws.winStart > 1000) { ws.winStart = now; ws.winCount = 0; }
  return ++ws.winCount > limit;
}

wss.on("connection", (ws) => {
  ws.isAlive = true; ws.role = null; ws.room = null; ws.winStart = 0; ws.winCount = 0;
  const authTimer = setTimeout(() => { if (!ws.role) ws.close(4001, "auth timeout"); }, 5000);
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("error", () => {});

  ws.on("message", (data, isBinary) => {
    if (isBinary) return;
    const text = data.toString().trim();

    // first message: AUTH:<robot|page>:<room>:<key>
    if (!ws.role) {
      const p = text.split(":");
      const role = p[1], room = p[2], key = p.slice(3).join(":");
      const good = p[0] === "AUTH" && ROOM_OK.test(room || "") &&
        ((role === "robot" && same(key, ROBOT_KEY)) || (role === "page" && same(key, PAGE_KEY)));
      if (!good) { setTimeout(() => { send(ws, "AUTH-FAIL"); ws.close(4003, "refused"); }, 700); return; }
      clearTimeout(authTimer);
      ws.role = role; ws.room = room;
      const r = getRoom(room);
      send(ws, "OK");
      if (role === "robot") {
        if (r.robot && r.robot !== ws) r.robot.close(4004, "replaced");
        r.robot = ws;
        r.pages.forEach((pg) => send(pg, "STATUS:online"));
      } else {
        r.pages.add(ws);
        send(ws, r.robot ? "STATUS:online" : "STATUS:offline");
      }
      return;
    }

    const r = rooms.get(ws.room);
    if (!r) return;
    if (ws.role === "page") {
      if (tooFast(ws, 40)) return;
      if (CMD_OK.test(text) && r.robot) send(r.robot, text);
    } else {
      if (tooFast(ws, 100) || text.length > 100) return;
      r.pages.forEach((pg) => send(pg, text));
    }
  });

  ws.on("close", () => {
    clearTimeout(authTimer);
    const r = ws.room && rooms.get(ws.room);
    if (!r) return;
    if (ws.role === "robot" && r.robot === ws) {
      r.robot = null;
      r.pages.forEach((pg) => send(pg, "STATUS:offline"));
    } else if (ws.role === "page") {
      r.pages.delete(ws);
      if (r.pages.size === 0) send(r.robot, STOP);   // nobody is steering any more
    }
    if (!r.robot && r.pages.size === 0) rooms.delete(ws.room);
  });
});

// keep connections alive through Render's proxy and drop dead ones
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) { ws.terminate(); return; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 25000);

server.listen(PORT, () => console.log("Sparky relay listening on port " + PORT));
process.on("SIGTERM", () => { wss.clients.forEach((c) => c.close(1001)); server.close(() => process.exit(0)); });
