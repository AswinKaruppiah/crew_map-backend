import { Room } from "../models/Room.js";
import { generateCode } from "../utils/generateCode.js";
import { isDestination } from "../utils/isDestination.js";

// Debug log: time, short socket id, then the message.
const log = (socket, ...args) =>
  console.log(
    `[room] ${new Date().toISOString().slice(11, 23)} ${socket.id.slice(0, 6)}`,
    ...args,
  );

// Rooms over Socket.IO. Each socket remembers its room, phone and whether
// it's the host in socket.data, so on disconnect we know who went offline
// and only the host can send the trip and location.
// Replies are { ok: true, room } or { ok: false, error }.
export function registerRoomHandlers(io) {
  // The host's latest position per room code. Kept in memory only: it
  // changes every few seconds and only the newest one matters.
  const liveByRoom = new Map();

  // Tell everyone in the room the current member list.
  const sendMembers = (room) =>
    io.to(room.code).emit("room:members", room.members);

  // The room as the app gets it: saved fields plus the latest position.
  const withLive = (room) => ({
    ...room.toJSON(),
    live: liveByRoom.get(room.code) ?? null,
  });

  // This socket's member goes offline and leaves the Socket.IO room.
  async function goOffline(socket) {
    const { code, phone } = socket.data;
    if (!code) return;
    socket.leave(code);
    socket.data = {};

    const room = await Room.findOneAndUpdate(
      { code, "members.phone": phone },
      { $set: { "members.$.isActive": false } },
      { returnDocument: "after" },
    );
    log(socket, `offline: ${phone} in ${code}`);
    sendMembers(room);
  }

  // This socket is now `phone` in `room` (leaving any room it was in).
  async function enter(socket, room, phone) {
    await goOffline(socket);
    const { host } = room.members.find((m) => m.phone === phone);
    socket.data = { code: room.code, phone, host };
    socket.join(room.code);
    sendMembers(room);
  }

  io.on("connection", (socket) => {
    log(
      socket,
      `connected from ${socket.handshake.address} (${socket.conn.transport.name})`,
    );

    // Every event that arrives, before its handler runs. Location updates
    // (every 2 s) are logged briefly in their handler instead.
    socket.onAny((event, data) => {
      if (event === "location:update") return;
      if (event === "trip:update") {
        return log(socket, `← trip:update to ${data?.destination?.name}`);
      }
      log(socket, `← ${event}`, data);
    });

    // New room for the creator's pin ({ name, lngLat }), with the creator
    // as the host.
    socket.on("room:create", async ({ name, phone, destination }, reply) => {
      const started = Date.now();
      if (!isDestination(destination)) {
        log(socket, "→ create refused: no destination");
        return reply({ ok: false, error: "Drop a pin first" });
      }
      const room = await Room.create({
        code: generateCode(),
        destination: { name: destination.name, lngLat: destination.lngLat },
        members: [{ name, phone, host: true, isActive: true }],
      });
      await enter(socket, room, phone);
      log(socket, `→ created ${room.code} (${Date.now() - started}ms)`);
      reply({ ok: true, room: withLive(room) });
    });

    // Join with a code:
    //   no room                → "Room not found"
    //   phone here and online  → "already in the room"
    //   phone here, offline    → back online
    //   new phone              → added
    socket.on("room:join", async ({ code, name, phone }, reply) => {
      const started = Date.now();
      const room = await Room.findOne({ code });
      if (!room) {
        log(socket, `→ join ${code} refused: not found`);
        return reply({ ok: false, error: "Room not found" });
      }
      // Rooms made before pins existed: nowhere to head to.
      if (!room.destination) {
        log(socket, `→ join ${code} refused: no destination`);
        return reply({
          ok: false,
          error: "This room is from an older version. Ask for a new code.",
        });
      }

      const member = room.members.find((m) => m.phone === phone);
      if (member?.isActive) {
        log(socket, `→ join ${code} refused: ${phone} already online`);
        return reply({
          ok: false,
          error: "This phone number is already in the room",
        });
      }

      if (member) {
        member.isActive = true;
        member.name = name;
      } else {
        room.members.push({ name, phone, host: false, isActive: true });
      }
      await room.save();

      await enter(socket, room, phone);
      log(
        socket,
        `→ joined ${code} as ${phone} (${member ? "rejoin" : "new"}, ${Date.now() - started}ms)`,
      );
      // Includes the trip and the host's last position, so a late joiner
      // sees everything at once.
      reply({ ok: true, room: withLive(room) });
    });

    // Host only: the trip ({ destination, mode, route }), on Start and on
    // every reroute. Saved, then sent to everyone else in the room.
    socket.on("trip:update", async (trip) => {
      const { code, host } = socket.data;
      if (!host) return log(socket, "trip:update ignored: not the host");
      await Room.updateOne({ code }, { trip });
      log(socket, `→ trip saved for ${code} (${trip.route.length} points)`);
      socket.to(code).emit("trip:updated", trip);
    });

    // Host only: the latest position ({ lngLat, heading, speed, remaining }),
    // every ~2 s while driving. Kept in memory and sent to everyone else.
    socket.on("location:update", (live) => {
      const { code, host } = socket.data;
      if (!host) return log(socket, "location:update ignored: not the host");
      log(socket, `← location ${code} ${JSON.stringify(live.lngLat)}`);
      liveByRoom.set(code, live);
      socket.to(code).emit("location:updated", live);
    });

    // Leave, Stop, app closed, internet lost: all end up here.
    socket.on("disconnect", (reason) => {
      log(socket, `disconnected: ${reason}`);
      goOffline(socket);
    });
  });
}
