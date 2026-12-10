/**
 * 忍界决斗场 - 零依赖静态资源 + WebSocket 联机对战服务器
 * 仅使用 Node.js 内置模块（http / fs / path / crypto / os），无需 npm install
 *
 * 启动方式：node server.js
 * 默认端口：3000（可通过环境变量 PORT 修改）
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");

let activePort = Number(process.argv[2] || process.env.PORT) || 3000;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

// ========================
// 简易 RFC 6455 WebSocket 封装
// ========================
class SimpleWSClient {
  constructor(socket, id) {
    this.socket = socket;
    this.id = id;
    this.roomCode = null;
    this.role = null; // "p1" | "p2"
    this.buffer = Buffer.alloc(0);
    this.closed = false;

    this.onMessage = null;
    this.onClose = null;

    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._handleClose());
    socket.on("error", () => this._handleClose());
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      const opcode = firstByte & 0x0f;
      const masked = (secondByte & 0x80) !== 0;
      let payloadLen = secondByte & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        payloadLen = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskBytes = masked ? 4 : 0;
      if (this.buffer.length < offset + maskBytes + payloadLen) {
        return;
      }

      let payload = this.buffer.subarray(offset + maskBytes, offset + maskBytes + payloadLen);
      if (masked) {
        const maskKey = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i % 4];
        }
        payload = unmasked;
      }

      this.buffer = this.buffer.subarray(offset + maskBytes + payloadLen);

      if (opcode === 0x8) {
        // Close 帧
        this.close();
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        this._sendRawFrame(0x0a, payload);
      } else if (opcode === 0x1) {
        // Text 帧
        const text = payload.toString("utf8");
        if (this.onMessage) {
          try {
            const parsed = JSON.parse(text);
            this.onMessage(parsed);
          } catch (_) {
            // 忽略非法 JSON
          }
        }
      }
    }
  }

  _sendRawFrame(opcode, payloadBuf) {
    if (this.closed || this.socket.destroyed) return;
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, payloadBuf]));
    } catch (_) {
      this._handleClose();
    }
  }

  send(obj) {
    const payload = Buffer.from(JSON.stringify(obj), "utf8");
    this._sendRawFrame(0x1, payload);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this._sendRawFrame(0x8, Buffer.alloc(0));
      this.socket.end();
    } catch (_) {}
    if (this.onClose) this.onClose();
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    if (this.onClose) this.onClose();
  }
}

// ========================
// 房间与匹配管理
// ========================
const rooms = new Map(); // code -> { code, p1: client, p2: client | null, createdAt }
let nextClientId = 1;

function generateRoomCode() {
  for (let i = 0; i < 50; i++) {
    const code = Math.floor(1000 + Math.random() * 9000).toString();
    if (!rooms.has(code)) return code;
  }
  return Math.floor(10000 + Math.random() * 90000).toString();
}

function leaveCurrentRoom(client, notifyPeer = true) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  const oldRole = client.role;
  client.roomCode = null;
  client.role = null;
  if (!room) return;

  const peer = oldRole === "p1" ? room.p2 : room.p1;
  if (oldRole === "p1") room.p1 = null;
  if (oldRole === "p2") room.p2 = null;

  if (notifyPeer && peer && !peer.closed) {
    peer.send({ type: "peer_left", reason: "对手已离开房间" });
    peer.roomCode = null;
    peer.role = null;
  }

  rooms.delete(room.code);
}

function normalizeSummonList(list, fallback) {
  if (Array.isArray(list) && list.length > 0) return list.slice(0, 3);
  if (typeof list === "string" && list) return [list];
  return fallback;
}

function createRoomForClient(client, loadout) {
  leaveCurrentRoom(client);
  const code = generateRoomCode();
  const p1Char = (loadout && loadout.charId) || "wind_blade";
  const p1Scroll = (loadout && loadout.scrollId) || "lightning_strike";
  const p1Summons = normalizeSummonList(
    loadout && (loadout.summonIds || loadout.summonId),
    ["gamakichi", "ninja_hounds", "blue_snake"]
  );
  const room = {
    code,
    p1: client,
    p2: null,
    p1Char,
    p1Scroll,
    p1Summons,
    p2Char: "flame_thunder",
    p2Scroll: "lightning_strike",
    p2Summons: ["salamander", "gamakichi", "ninja_hounds"],
    createdAt: Date.now(),
  };
  rooms.set(code, room);
  client.roomCode = code;
  client.role = "p1";
  client.send({ type: "room_created", code, role: "p1", p1Char, p1Scroll, p1Summons });
  console.log(`[Room ${code}] 创建房间 (玩家#${client.id}, 角色=${p1Char}, 密卷=${p1Scroll}, 通灵=${p1Summons.join(">")})`);
}

function joinRoomForClient(client, rawCode, loadout) {
  const code = String(rawCode || "").trim();
  const room = rooms.get(code);
  if (!room) {
    client.send({ type: "error", message: `未找到房间 ${code}` });
    return;
  }
  if (room.p2) {
    client.send({ type: "error", message: `房间 ${code} 已满` });
    return;
  }
  if (room.p1 === client) {
    return;
  }

  leaveCurrentRoom(client);
  room.p2 = client;
  room.p2Char = (loadout && loadout.charId) || "flame_thunder";
  room.p2Scroll = (loadout && loadout.scrollId) || "lightning_strike";
  room.p2Summons = normalizeSummonList(
    loadout && (loadout.summonIds || loadout.summonId),
    ["salamander", "gamakichi", "ninja_hounds"]
  );
  client.roomCode = code;
  client.role = "p2";

  const payloadBase = {
    type: "match_ready",
    code,
    p1Char: room.p1Char,
    p1Scroll: room.p1Scroll,
    p1Summons: room.p1Summons,
    p2Char: room.p2Char,
    p2Scroll: room.p2Scroll,
    p2Summons: room.p2Summons,
  };
  console.log(`[Room ${code}] 玩家#${client.id} 加入 (1P=${room.p1Char}, 2P=${room.p2Char})，开始 1v1 决斗！`);
  room.p1.send({ ...payloadBase, role: "p1" });
  room.p2.send({ ...payloadBase, role: "p2" });
}

function quickMatchForClient(client, loadout) {
  leaveCurrentRoom(client);
  for (const room of rooms.values()) {
    if (room.p1 && !room.p2 && room.p1 !== client) {
      joinRoomForClient(client, room.code, loadout);
      return;
    }
  }
  createRoomForClient(client, loadout);
}

function getPeer(client) {
  if (!client.roomCode) return null;
  const room = rooms.get(client.roomCode);
  if (!room) return null;
  return client.role === "p1" ? room.p2 : room.p1;
}

function handleWSMessage(client, msg) {
  switch (msg.type) {
    case "ping":
      client.send({ type: "pong", t: msg.t });
      break;
    case "create_room":
      createRoomForClient(client, msg);
      break;
    case "join_room":
      joinRoomForClient(client, msg.code, msg);
      break;
    case "quick_match":
      quickMatchForClient(client, msg);
      break;
    case "leave_room":
      leaveCurrentRoom(client, true);
      client.send({ type: "room_left" });
      break;
    case "guest_input":
    case "state_sync":
    case "fx_event":
    case "rematch_request": {
      const peer = getPeer(client);
      if (peer && !peer.closed) {
        peer.send(msg);
      }
      break;
    }
    default:
      break;
  }
}

// ========================
// HTTP 静态文件服务 + WebSocket 升级
// ========================
const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  let relPath = urlPath === "/" ? "/index.html" : decodeURIComponent(urlPath);
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(ROOT_DIR, safePath);

  if (!fullPath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const acceptKey = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  const headers = [
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${acceptKey}`,
    "\r\n",
  ].join("\r\n");

  socket.write(headers);
  socket.setNoDelay(true);

  const client = new SimpleWSClient(socket, nextClientId++);
  client.onMessage = (msg) => handleWSMessage(client, msg);
  client.onClose = () => leaveCurrentRoom(client, true);
  client.send({ type: "welcome", id: client.id });
});

function getLocalIPv4s() {
  const result = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === "IPv4" && !info.internal) {
        result.push(info.address);
      }
    }
  }
  return result;
}

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`端口 ${activePort} 已被占用，自动切换到 ${activePort + 1}...`);
    activePort += 1;
    server.listen(activePort, "0.0.0.0");
  } else {
    throw err;
  }
});

server.listen(activePort, "0.0.0.0", () => {
  const ips = getLocalIPv4s();
  console.log("==================================================");
  console.log("  忍界决斗场 · 联机对战服务器已启动！");
  console.log(`  本机访问:   http://localhost:${activePort}`);
  ips.forEach((ip) => {
    console.log(`  手机/局域网: http://${ip}:${activePort}`);
  });
  console.log("  手机连接同一 Wi-Fi 后，用浏览器打开上方局域网地址即可开战！");
  console.log("==================================================");
});
