import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { z } from "zod";
import { allowedOrigins } from "../helper/cookie-config.js";
import User from "../models/user.model.js";
import { blitzCommand, blitzConnection, blitzState, blitzTick, recoverBlitzConnections } from "../services/blitz.service.js";
import { ApiError } from "../utils/ApiError.js";
import { getUserFromAccessToken } from "../utils/generate-token.js";

const id = z.string().regex(/^[a-f0-9]{24}$/i);
const mutation = z.strictObject({ requestId: z.uuid() });
const inMatch = mutation.extend({ matchId: id });
const commands = {
  "queue:join": mutation.extend({ courseId: id }),
  "queue:cancel": mutation,
  "match:answer": inMatch.extend({ roundIndex: z.number().int().min(0).max(9), optionIndex: z.number().int().min(0).max(3) }),
  "match:leave": inMatch.extend({ intent: z.enum(["cancel", "forfeit"]) }),
  "match:sync": z.strictObject({ matchId: id.optional() }),
};
type Command = keyof typeof commands;

async function activeSession(userId: string, sessionId: string) {
  return User.exists({ _id: userId, authSessionId: sessionId, isUserVerified: true, role: "student" });
}

export function attachBlitz(server: HttpServer) {
  const connectionAttempts = new Map<string, number>();
  const io = new Server(server, {
    serveClient: false,
    transports: ["websocket"],
    maxHttpBufferSize: 8192,
    allowRequest(req, answer) {
      const origin = req.headers.origin;
      if (origin && !allowedOrigins.has(origin)) return answer("Origin unavailable", false);
      const peer = req.socket.remoteAddress || "unknown";
      const attempts = (connectionAttempts.get(peer) ?? 0) + 1;
      connectionAttempts.set(peer, attempts);
      answer(null, attempts <= 120);
    },
  });
  const resetLimits = setInterval(() => connectionAttempts.clear(), 60_000);
  resetLimits.unref();
  io.use((_socket, next) => next(new Error("Choose a game namespace")));
  const game = io.of("/blitz");
  const room = (userId: string) => "player:" + userId;
  const connections = new Map<string, string>();
  const operations = new Map<string, Promise<unknown>>();
  let recovery: Promise<void>;
  function recover() {
    recovery ??= recoverBlitzConnections().catch(error => {
      recovery = undefined;
      throw error;
    });
    return recovery;
  }

  // Serialize ownership changes with in-flight commands for the same account.
  // Different players still submit concurrently inside MongoDB transactions.
  function ordered<T>(userId: string, action: () => Promise<T>) {
    const previous = operations.get(userId) ?? Promise.resolve();
    const current = previous.then(action, action);
    operations.set(userId, current);
    const release = () => { if (operations.get(userId) === current) operations.delete(userId); };
    void current.then(release, release);
    return current;
  }
  const commandLimits = new Map<string, { start: number; count: number }>();
  const clearCommands = setInterval(() => {
    for (const [id, limit] of commandLimits) {
      if (Date.now() - limit.start >= 10_000) commandLimits.delete(id);
    }
  }, 10_000);
  clearCommands.unref();
  game.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== "string" || token.length > 4096) throw new Error();
      const claims = getUserFromAccessToken(token);
      await recover().catch(() => { throw new ApiError("Blitz is temporarily unavailable", 503); });
      if (!await activeSession(claims._id, claims.sid)) throw new Error();
      socket.data.userId = claims._id;
      socket.data.sessionId = claims.sid;
      socket.data.expiresAt = claims.exp * 1000;
      next();
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 503) {
        return next(Object.assign(new Error(error.message), { data: { code: 503 } }));
      }
      next(Object.assign(new Error("Sign in to play Blitz"), { data: { code: 401 } }));
    }
  });

  // States contain the requesting player's receipt. Deliver only to that player's
  // authenticated sockets, including when both participants share the same match.
  async function publish(userId: string) {
    const socketIds = game.adapter.rooms.get(room(userId));
    if (!socketIds?.size) return;
    const recipients = [...socketIds].map(id => game.sockets.get(id)).filter(Boolean);
    const state = await blitzState(userId);
    await Promise.all(recipients.map(async socket => {
      if (!socket.connected) return;
      if (Date.now() >= socket.data.expiresAt || !await activeSession(userId, socket.data.sessionId)) {
        socket.emit("blitz:auth-expired");
        socket.disconnect(true);
        return;
      }
      socket.emit("blitz:state", state);
    }));
  }

  async function notify(users: string[]) {
    await Promise.all([...new Set(users)].map(publish));
  }

  game.on("connection", socket => {
    const { userId, sessionId, expiresAt } = socket.data;
    const previous = game.sockets.get(connections.get(userId));
    connections.set(userId, socket.id);
    if (previous) {
      previous.emit("blitz:replaced");
      previous.disconnect(true);
    }
    const connected = ordered(userId, () => blitzConnection(userId, socket.id, true));
    void connected.catch(() => {
      console.error("Blitz session restore failed");
      socket.disconnect(true);
    });
    socket.join(room(userId));
    const expiry = setTimeout(() => {
      socket.emit("blitz:auth-expired");
      socket.disconnect(true);
    }, Math.max(1, expiresAt - Date.now()));
    socket.on("disconnect", () => {
      clearTimeout(expiry);
      if (connections.get(userId) === socket.id) connections.delete(userId);
      void ordered(userId, () => blitzConnection(userId, socket.id, false))
        .catch(() => console.error("Blitz disconnect persistence failed"));
    });
    socket.use((packet, next) => {
      const now = Date.now();
      let limit = commandLimits.get(userId);
      if (!limit || now - limit.start >= 10_000) {
        limit = { start: now, count: 0 };
        commandLimits.set(userId, limit);
      }
      if (++limit.count <= 40) return next();
      const ack = packet.at(-1);
      if (typeof ack === "function") ack({ ok: false, code: 429, message: "Too many commands. Try again shortly." });
      if (limit.count > 80) socket.disconnect(true);
      next(new Error("Blitz command limit exceeded"));
    });
    socket.on("error", () => { /* Rejected packets never reach their command handlers. */ });
    for (const event of Object.keys(commands) as Command[]) {
      socket.on(event, async (body, ack) => {
        if (typeof ack !== "function") return;
        try {
          const parsed = commands[event].safeParse(body);
          if (!parsed.success) throw new ApiError("Invalid Blitz command", 400);
          const matchId = "matchId" in parsed.data ? parsed.data.matchId : undefined;
          const { state, affected } = await ordered(userId, async () => {
            await connected;
            if (!socket.connected || connections.get(userId) !== socket.id) {
              throw new ApiError("This Blitz session has been replaced", 409);
            }
            if (Date.now() >= expiresAt || !await activeSession(userId, sessionId)) {
              throw new ApiError("Session expired", 401);
            }
            const result = event !== "match:sync" && "requestId" in parsed.data
              ? await blitzCommand(userId, event, parsed.data, socket.id) : { affected: [] };
            return { state: "state" in result ? result.state : await blitzState(userId, matchId), affected: result.affected };
          });
          if (!socket.connected) return;
          if (Date.now() >= expiresAt || !await activeSession(userId, sessionId)) throw new ApiError("Session expired", 401);
          ack({ ok: true, state });
          const others = affected.filter(id => id !== userId);
          if (others.length) void notify(others).catch(() => console.error("Blitz update delivery failed"));
        } catch (error) {
          if (!(error instanceof ApiError)) console.error("Blitz command failed", event);
          const code = error instanceof ApiError ? error.statusCode : 500;
          ack({ ok: false, code, message: code === 500 ? "Could not process game command" : error.message });
          if (code === 401) { socket.emit("blitz:auth-expired"); socket.disconnect(true); }
        }
      });
    }
  });
  let reconciling = false;
  const timer = setInterval(async () => {
    if (reconciling) return;
    reconciling = true;
    try { await recover(); await blitzTick(notify); }
    catch { console.error("Blitz recovery pass failed"); }
    finally { reconciling = false; }
  }, 500);
  timer.unref();
  server.once("close", () => { clearInterval(timer); clearInterval(resetLimits); clearInterval(clearCommands); });
  return io;
}
