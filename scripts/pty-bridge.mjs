#!/usr/bin/env node

/**
 * Loupe Local Browser PTY Bridge (Optional Companion)
 * Localhost-only, token-authenticated WebSocket PTY bridge for browser-only mode.
 * Never binds to external interfaces or accepts non-localhost origins.
 */

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execFile } from "node:child_process";

const PORT = Number(process.env.LOUPE_PTY_BRIDGE_PORT || 9877);
const TOKEN =
  process.env.LOUPE_PTY_TOKEN || crypto.randomBytes(24).toString("hex");

try {
  const tokenDir = path.join(os.homedir(), ".loupe");
  fs.mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(tokenDir, "pty-bridge.token"), TOKEN, {
    mode: 0o600,
  });
} catch {
  // Non-fatal in read-only environments
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
    /^tauri:\/\/localhost$/i.test(origin)
  );
}

function timingSafeTokenMatch(candidate) {
  if (typeof candidate !== "string") return false;
  const a = Buffer.from(candidate, "utf-8");
  const b = Buffer.from(TOKEN, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendWsFrame(socket, text) {
  if (!socket || socket.destroyed) return;
  const payload = Buffer.from(text, "utf-8");
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length <= 65535) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function resolveProjectBundleCwd(projectId, customDir) {
  const safeId = String(projectId || "default_project").replace(/[^a-zA-Z0-9._-]/g, "_");
  const base =
    customDir && typeof customDir === "string"
      ? customDir.startsWith("~/")
        ? path.join(os.homedir(), customDir.slice(2))
        : path.resolve(customDir)
      : path.join(os.homedir(), "Desktop", "Projects");
  const dir = path.join(base, `${safeId}.loupe`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const sessions = new Map();

function killSession(sessionId) {
  const proc = sessions.get(sessionId);
  if (proc) {
    sessions.delete(sessionId);
    try {
      proc.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}

function killAll() {
  for (const id of Array.from(sessions.keys())) {
    killSession(id);
  }
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", sessions: sessions.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});

server.on("upgrade", (req, socket) => {
  const origin = req.headers.origin;
  if (!isAllowedOrigin(origin)) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const token = url.searchParams.get("token") || "";
  if (!timingSafeTokenMatch(token)) {
    socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
    socket.destroy();
    return;
  }

  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "\r\n",
    ].join("\r\n")
  );

  let buffer = Buffer.alloc(0);
  const ownedSessions = new Set();

  const handleMessage = (rawText) => {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return;
    }

    if (msg.type === "check") {
      const { requestId, command } = msg;
      const reply = (extra) =>
        sendWsFrame(socket, JSON.stringify({ type: "checked", requestId, command, ...extra }));
      if (typeof command !== "string" || !/^[A-Za-z0-9._-]+$/.test(command)) {
        reply({ installed: false, resolvedPath: null, error: "Invalid command name" });
        return;
      }
      const finder = process.platform === "win32" ? "where.exe" : "which";
      execFile(finder, [command], { timeout: 5000, env: process.env }, (err, stdout) => {
        const first = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).find(Boolean);
        if (err || !first) {
          reply({ installed: false, resolvedPath: null, error: `${command} was not found on the PATH of the PTY bridge` });
          return;
        }
        reply({ installed: true, resolvedPath: first, error: null });
      });
      return;
    }

    if (msg.type === "spawn") {
      const { sessionId, projectId, customDir, command, args = [], extraEnv = {} } = msg;
      if (!sessionId || !command) return;
      killSession(sessionId);

      const cwd = resolveProjectBundleCwd(projectId, customDir);
      const env = { ...process.env, TERM: "xterm-256color", ...extraEnv };
      const proc =
        process.platform === "win32"
          ? spawn(command, args, { cwd, env, stdio: "pipe" })
          : spawn("script", ["-q", "/dev/null", command, ...args], {
              cwd,
              env,
              stdio: "pipe",
            });

      sessions.set(sessionId, proc);
      ownedSessions.add(sessionId);

      proc.on("error", (err) => {
        sessions.delete(sessionId);
        ownedSessions.delete(sessionId);
        sendWsFrame(
          socket,
          JSON.stringify({
            type: "data",
            sessionId,
            data: `\r\n[Loupe bridge] Could not start "${command}": ${err.message}\r\n`,
          })
        );
        sendWsFrame(socket, JSON.stringify({ type: "exit", sessionId, code: 127 }));
      });

      proc.stdout?.on("data", (chunk) => {
        sendWsFrame(
          socket,
          JSON.stringify({
            type: "data",
            sessionId,
            data: chunk.toString("utf-8"),
          })
        );
      });
      proc.stderr?.on("data", (chunk) => {
        sendWsFrame(
          socket,
          JSON.stringify({
            type: "data",
            sessionId,
            data: chunk.toString("utf-8"),
          })
        );
      });
      proc.on("exit", (code) => {
        sessions.delete(sessionId);
        ownedSessions.delete(sessionId);
        sendWsFrame(
          socket,
          JSON.stringify({
            type: "exit",
            sessionId,
            code: typeof code === "number" ? code : 0,
          })
        );
      });
      sendWsFrame(
        socket,
        JSON.stringify({ type: "spawned", sessionId, cwd, command })
      );
    } else if (msg.type === "write") {
      const proc = sessions.get(msg.sessionId);
      if (proc && proc.stdin && !proc.stdin.destroyed) {
        proc.stdin.write(String(msg.data || ""));
      }
    } else if (msg.type === "kill") {
      killSession(msg.sessionId);
      ownedSessions.delete(msg.sessionId);
    }
  };

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) return;
        len = buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) return;
        len = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + len) return;

      let payload = buffer.subarray(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buffer.subarray(offset, offset + 4);
        const decoded = Buffer.alloc(len);
        for (let i = 0; i < len; i++) {
          decoded[i] = payload[i] ^ mask[i % 4];
        }
        payload = decoded;
      }
      buffer = buffer.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x1) {
        handleMessage(payload.toString("utf-8"));
      }
    }
  });

  socket.on("close", () => {
    for (const sid of ownedSessions) {
      killSession(sid);
    }
    ownedSessions.clear();
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[loupe-pty-bridge] Listening on ws://127.0.0.1:${PORT}`);
  console.log(`[loupe-pty-bridge] Token: ${TOKEN}`);
});

process.on("SIGINT", () => {
  killAll();
  process.exit(0);
});
process.on("SIGTERM", () => {
  killAll();
  process.exit(0);
});
