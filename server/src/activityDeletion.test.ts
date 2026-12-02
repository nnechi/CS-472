import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createServer } from "node:http";
import { once } from "node:events";
import { Server } from "socket.io";
import { io as connect, type Socket as ClientSocket } from "socket.io-client";
import { Types } from "mongoose";
import { activityDeletionRouter } from "./activityDeletion";
import { registerSocketHandlers, closeRoom, isLiveRoomCode, setLiveRoomActivity, type AppServer } from "./socket";
import { Activity } from "./models/Activity";
import { Room } from "./models/Room";
import { User } from "./models/User";
import { Message } from "./models/Message";
import { Note } from "./models/Note";
import { PastRoom } from "./models/PastRoom";
import { RoomLog } from "./models/RoomLog";

function socketEvent(socket: ClientSocket, event: string): Promise<any[]> {
  return new Promise(resolve => socket.once(event, (...args) => resolve(args)));
}

// Real HTTP and Socket.IO boundaries, with persistence mocked to avoid a test DB.
test("deleting an owned activity deletes its rooms and ejects live and waiting participants", { timeout: 10_000 }, async t => {
  const activityId = new Types.ObjectId().toString();
  const otherId = new Types.ObjectId().toString();
  let activityExists = true;
  const rooms = new Map<string, any>([
    ["ACTIVE", { code: "ACTIVE", hostID: "teacher", activityId, isOpen: true }],
    ["EXPIRED", { code: "EXPIRED", hostID: "teacher", activityId: new Types.ObjectId(activityId), isOpen: true }],
    ["LOBBY", { code: "LOBBY", hostID: "teacher", activityId, isOpen: false }],
    ["OTHER", { code: "OTHER", hostID: "teacher", activityId: otherId, isOpen: true }],
    ["SWITCHED", { code: "SWITCHED", hostID: "teacher", activityId, isOpen: false }],
    ["FOREIGN", { code: "FOREIGN", hostID: "another", activityId, isOpen: false }],
  ]);
  for (const room of rooms.values()) room.expiresAt = new Date(Date.now() + 60_000);
  t.mock.method(User, "findById", async () => ({ authVersion: 0, email: "test@example.com" }));
  t.mock.method(Activity, "findOneAndDelete", async (filter: any) => {
    if (filter.teacherId !== "teacher" || filter._id !== activityId || !activityExists) return null;
    activityExists = false;
    return { _id: activityId };
  });
  t.mock.method(Activity, "findById", () => ({ lean: async () => activityExists
    ? { _id: activityId, name: "Original activity", type: "coding", language: "python", questions: [{ question: "Print hello", output: "hello" }] } : null }));
  t.mock.method(Room, "findOne", async (filter: any) => rooms.get(filter.code) ?? null);
  const matches = (room: any, filter: any) => String(room.activityId) === filter.activityId && room.hostID === filter.hostID;
  t.mock.method(Room, "distinct", async (_field: string, filter: any) => [...rooms.values()].filter(room => matches(room, filter)).map(room => room.code));
  t.mock.method(Room, "deleteMany", async (filter: any) => {
    let deletedCount = 0;
    for (const [code, room] of rooms) if (matches(room, filter)) { rooms.delete(code); deletedCount++; }
    return { deletedCount };
  });
  t.mock.method(Message, "find", () => {
    const query: any = { sort: () => query, limit: () => query, lean: async () => [] };
    return query;
  });
  t.mock.method(Message, "deleteMany", async () => ({}));
  t.mock.method(Note, "deleteMany", async () => ({}));
  t.mock.method(Note, "deleteOne", async () => ({}));
  const archived: any[] = [];
  t.mock.method(PastRoom, "create", async (doc: any) => { archived.push(doc); return doc; });
  t.mock.method(RoomLog, "create", async () => ({}));
  const app = express();
  // The fixture supplies sessions; production uses the regular login middleware.
  app.use((req, _res, next) => {
    req.session = (req.headers["x-test-user"] ? { user: { id: req.headers["x-test-user"], authVersion: 0 } } : {}) as any;
    next();
  });
  const http = createServer(app);
  const io = new Server(http) as AppServer;
  io.use((socket, next) => { (socket.request as any).session = { user: { id: "teacher" } }; next(); });
  registerSocketHandlers(io);
  app.use(activityDeletionRouter(io));
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  const base = `http://127.0.0.1:${(http.address() as any).port}`;
  const clients: ClientSocket[] = [];
  t.after(async () => {
    for (const client of clients) client.disconnect();
    for (const code of ["ACTIVE", "EXPIRED", "LOBBY", "OTHER", "SWITCHED"]) closeRoom(io, code, "ended", false);
    await new Promise<void>(resolve => io.close(() => resolve()));
    http.closeAllConnections();
  });
  async function join(code: string, role: "teacher" | "student") {
    const client = connect(base, { transports: ["websocket"], forceNew: true });
    clients.push(client);
    await socketEvent(client, "connect");
    const ready = socketEvent(client, code === "LOBBY" ? "room waiting" : "room activity");
    client.emit("join", { room: code, role, username: role });
    await ready;
    return client;
  }
  const teacher = await join("ACTIVE", "teacher");
  const student = await join("ACTIVE", "student");
  const expired = await join("EXPIRED", "teacher");
  const waiting = await join("LOBBY", "student");
  const unrelated = await join("OTHER", "teacher");
  const switched = await join("SWITCHED", "teacher");
  rooms.get("SWITCHED").activityId = otherId;
  setLiveRoomActivity("SWITCHED", otherId);
  rooms.delete("EXPIRED"); // Mongo TTL can remove a room while people remain connected.
  const request = (id: string, user?: string) => fetch(`${base}/api/activities/${id}`, {
    method: "DELETE", headers: user ? { "x-test-user": user } : {},
  });
  assert.equal((await request(activityId)).status, 401);
  assert.equal((await request("invalid", "teacher")).status, 400);
  assert.equal((await request(activityId, "intruder")).status, 404);
  assert.equal(teacher.connected, true);
  const affected = [teacher, student, expired, waiting];
  const closures = affected.map(client => socketEvent(client, "room closed"));
  const disconnections = affected.map(client => socketEvent(client, "disconnect"));
  assert.equal((await request(activityId, "teacher")).status, 200);
  for (const event of await Promise.all(closures)) assert.equal(event[0], "activity-deleted");
  await Promise.all(disconnections);
  assert.deepEqual([...rooms.keys()].sort(), ["FOREIGN", "OTHER", "SWITCHED"]);
  assert.equal(isLiveRoomCode("EXPIRED"), false);
  assert.equal(isLiveRoomCode("ACTIVE"), false);
  assert.equal(unrelated.connected, true);
  assert.equal(isLiveRoomCode("OTHER"), true);
  assert.equal(switched.connected, true);
  assert.equal(isLiveRoomCode("SWITCHED"), true);
  assert.equal((await request(activityId, "teacher")).status, 404);
  // Archiving still has the questions even though the activity was deleted first.
  assert.equal(archived.find(room => room.code === "ACTIVE")?.activity?.name, "Original activity");
  const late = connect(base, { transports: ["websocket"], forceNew: true });
  clients.push(late);
  await socketEvent(late, "connect");
  const refused = socketEvent(late, "join error");
  late.emit("join", { room: "ACTIVE", role: "student", username: "late" });
  assert.equal((await refused)[0], "ended");
});
