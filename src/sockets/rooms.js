import { Room, STATUSES } from "../models/Room.js";
import { generateCode } from "../utils/generateCode.js";
import { isDestination } from "../utils/isDestination.js";

// Debug log: time, short socket id, then the message.
const log = (socket, ...args) =>
  console.log(
    `[room] ${new Date().toISOString().slice(11, 23)} ${socket.id.slice(0, 6)}`,
    ...args,
  );

// Rooms over Socket.IO. Each socket remembers its room and phone in
// socket.data, so on disconnect we know who went offline and whose trip and
// location an update is. Every member is treated the same: the creator has
// no special rules.
// Replies are { ok: true, room } or { ok: false, error }.
//
// Every member shares their own trip, position and status:
//   trip:update      { destination, mode, route }, on Start and reroute —
//                    saved on the member, sent as trip:updated { phone, trip }
//   location:update  { lngLat, heading, speed, remaining }, every ~1 s —
//                    in memory only, sent as location:updated { phone, live }
//   status:update    { status, live? }, when it changes — saved on the
//                    member, sent as status:updated { phone, status, live }.
//                    `live` is the final position on Stop / Arrive.
//
// Positions: memory holds the newest one; the DB (`members.lastLive`) holds
// the last known one, written only on Stop / Arrive and on going offline, so
// it survives a server restart. Memory wins when both exist.
//
// Offline vs left:
//   disconnect   lost internet or closed the app: marked offline, everything
//                kept, so they can come back
//   room:leave   tapped Leave room: removed with their trip, position and
//                status; the others get member:left { phone, name, stays }.
//                Except after arriving: kept as `left` at their last
//                position (stays: true), so friends still see where they are
export function registerRoomHandlers(io) {
  // Each member's latest position: room code → Map(phone → live). Kept in
  // memory only: it changes every few seconds and only the newest matters.
  const liveByRoom = new Map();

  // Members as the app gets them: without their trips (routes are big, and
  // the list is sent on every join and leave).
  const membersOf = (room) =>
    room.members.map(
      ({ name, phone, host, isActive, status, joinedAt, left }) => ({
        name,
        phone,
        host,
        isActive,
        status,
        joinedAt,
        left,
      }),
    );

  // Tell everyone in the room the current member list.
  const sendMembers = (room) =>
    io.to(room.code).emit("room:members", membersOf(room));

  // The room as the app gets it, with everyone's trip and latest position,
  // keyed by phone — so a late joiner sees everyone at once. Positions come
  // from memory, falling back to the one saved in the DB (after a restart).
  //   { code, destination, members, trips: { phone: trip },
  //     live: { phone: live } }
  const toApp = (room) => ({
    code: room.code,
    destination: room.destination,
    members: membersOf(room),
    trips: Object.fromEntries(
      room.members.filter((m) => m.trip).map((m) => [m.phone, m.trip]),
    ),
    live: {
      ...Object.fromEntries(
        room.members
          .filter((m) => m.lastLive)
          .map((m) => [m.phone, m.lastLive]),
      ),
      ...Object.fromEntries(liveByRoom.get(room.code) ?? []),
    },
  });

  // This socket's member goes offline and leaves the Socket.IO room. Their
  // trip, status and last position are all kept (friends see where they
  // were, and they come back as they were). Only Leave room removes them.
  // Their last position is saved to the DB here, so it survives a restart.
  async function goOffline(socket) {
    const { code, phone } = socket.data;
    if (!code) return;
    socket.leave(code);
    socket.data = {};

    const live = liveByRoom.get(code)?.get(phone);
    const room = await Room.findOneAndUpdate(
      { code, "members.phone": phone },
      {
        $set: {
          "members.$.isActive": false,
          ...(live && { "members.$.lastLive": live }),
        },
      },
      { returnDocument: "after" },
    );
    log(socket, `offline: ${phone} in ${code}`);
    if (!room) return; // no longer a member (removed meanwhile)
    sendMembers(room);
  }

  // This socket is now `phone` in `room` (leaving any room it was in).
  async function enter(socket, room, phone) {
    await goOffline(socket);
    socket.data = { code: room.code, phone };
    socket.join(room.code);
    sendMembers(room);
  }

  // `status` if it's a real one, otherwise `fallback` (older apps send none).
  const statusOr = (status, fallback) =>
    STATUSES.includes(status) ? status : fallback;

  // True if another connection is in room `code` as `phone` right now.
  async function isOnline(code, phone, socket) {
    const sockets = await io.in(code).fetchSockets();
    return sockets.some((s) => s.id !== socket.id && s.data.phone === phone);
  }

  // Keeps this member's latest position (in memory).
  function setLive(socket, live) {
    const { code, phone } = socket.data;
    if (!liveByRoom.has(code)) liveByRoom.set(code, new Map());
    liveByRoom.get(code).set(phone, live);
  }

  io.on("connection", (socket) => {
    log(
      socket,
      `connected from ${socket.handshake.address} (${socket.conn.transport.name})`,
    );

    // Every event that arrives, before its handler runs. Location updates
    // (every second) are logged briefly in their handler instead.
    socket.onAny((event, data) => {
      if (event === "location:update") return;
      if (event === "trip:update") {
        return log(socket, `← trip:update to ${data?.destination?.name}`);
      }
      log(socket, `← ${event}`, data);
    });

    // New room for the creator's pin ({ name, lngLat }). `host: true` only
    // records who made it; the creator is a member like everyone else.
    // `status` is the creator's trip status right now (a room can be made
    // mid-trip).
    socket.on(
      "room:create",
      async ({ name, phone, destination, status }, reply) => {
        const started = Date.now();
        if (!isDestination(destination)) {
          log(socket, "→ create refused: no destination");
          return reply({ ok: false, error: "Drop a pin first" });
        }
        const room = await Room.create({
          code: generateCode(),
          destination: { name: destination.name, lngLat: destination.lngLat },
          members: [
            {
              name,
              phone,
              host: true,
              isActive: true,
              status: statusOr(status, "not-started"),
            },
          ],
        });
        await enter(socket, room, phone);
        log(socket, `→ created ${room.code} (${Date.now() - started}ms)`);
        reply({ ok: true, room: toApp(room) });
      },
    );

    // Join with a code:
    //   no room                → "Room not found"
    //   phone here and online  → "already in the room"
    //   phone here, offline    → back online
    //   new phone              → added
    // `status` is the phone's trip status right now. It's set before the
    // others are told, so they never see the status saved before this phone
    // went offline flash up first.
    socket.on("room:join", async ({ code, name, phone, status }, reply) => {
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

      // "Already in the room" only if a live connection for this phone is
      // in it. `isActive` alone can be stale: a server restart or crash
      // never marks anyone offline, which used to lock them out for good.
      const member = room.members.find((m) => m.phone === phone);
      if (member?.isActive && (await isOnline(code, phone, socket))) {
        log(socket, `→ join ${code} refused: ${phone} already online`);
        return reply({
          ok: false,
          error: "This phone number is already in the room",
        });
      }

      if (member) {
        member.isActive = true;
        member.left = false;
        member.name = name;
        member.status = statusOr(status, member.status);
      } else {
        room.members.push({
          name,
          phone,
          host: false,
          isActive: true,
          status: statusOr(status, "not-started"),
        });
      }
      await room.save();

      await enter(socket, room, phone);
      log(
        socket,
        `→ joined ${code} as ${phone} (${member ? "rejoin" : "new"}, ${Date.now() - started}ms)`,
      );
      // Includes everyone's trip and last position, so a late joiner sees
      // everything at once.
      reply({ ok: true, room: toApp(room) });
    });

    // Any member: their trip ({ destination, mode, route }), on Start and on
    // every reroute. Saved on their member entry, then sent to everyone else.
    socket.on("trip:update", async (trip) => {
      const { code, phone } = socket.data;
      if (!code) return log(socket, "trip:update ignored: not in a room");
      if (!Array.isArray(trip?.route)) {
        return log(socket, "trip:update ignored: no route");
      }
      await Room.updateOne(
        { code, "members.phone": phone },
        { $set: { "members.$.trip": trip } },
      );
      log(
        socket,
        `→ trip saved for ${phone} in ${code} (${trip.route.length} points)`,
      );
      socket.to(code).emit("trip:updated", { phone, trip });
    });

    // Any member: their latest position ({ lngLat, heading, speed,
    // remaining }), about every second while driving. Kept in memory and sent to
    // everyone else.
    socket.on("location:update", (live) => {
      const { code, phone } = socket.data;
      if (!code || !live) return;
      log(
        socket,
        `← location ${phone} in ${code} ${JSON.stringify(live.lngLat)}`,
      );
      setLive(socket, live);
      socket.to(code).emit("location:updated", { phone, live });
    });

    // Any member: their status changed (not-started, driving, stopped,
    // arrived). On Stop / Arrive it carries the final position, so the frozen
    // dot is exactly where they ended up. Saved, then sent to everyone else.
    socket.on("status:update", async ({ status, live } = {}) => {
      const { code, phone } = socket.data;
      if (!code) return log(socket, "status:update ignored: not in a room");
      if (!STATUSES.includes(status)) {
        return log(socket, `status:update ignored: bad status ${status}`);
      }
      // The final position on Stop / Arrive is saved too (see top).
      await Room.updateOne(
        { code, "members.phone": phone },
        {
          $set: {
            "members.$.status": status,
            ...(live && { "members.$.lastLive": live }),
          },
        },
      );
      if (live) setLive(socket, live);
      log(socket, `→ ${phone} in ${code} is ${status}`);
      socket.to(code).emit("status:updated", {
        phone,
        status,
        live: live ?? null,
      });
    });

    // Leave room: removed from the room with their trip, position and
    // status — not just offline. The others get the new member list and
    // member:left, so they know it was on purpose. The app disconnects after
    // the reply. The room goes on for everyone else, even if it was the
    // creator who left.
    // Left after arriving: kept instead, marked `left` at their last
    // position (stays: true), so friends still see where they are.
    socket.on("room:leave", async (...args) => {
      // The reply is the last argument (there may be no data before it).
      const reply = args.findLast((arg) => typeof arg === "function");
      const { code, phone } = socket.data;
      if (!code) return reply?.({ ok: true, room: null });
      socket.leave(code);
      socket.data = {}; // so the disconnect after this doesn't mark offline

      const before = await Room.findOne({ code });
      const member = before?.members.find((m) => m.phone === phone);
      const name = member?.name;
      const stays = member?.status === "arrived";

      if (stays) {
        const live = liveByRoom.get(code)?.get(phone);
        await Room.updateOne(
          { code, "members.phone": phone },
          {
            $set: {
              "members.$.isActive": false,
              "members.$.left": true,
              ...(live && { "members.$.lastLive": live }),
            },
          },
        );
      } else {
        await Room.updateOne({ code }, { $pull: { members: { phone } } });
        liveByRoom.get(code)?.delete(phone);
      }

      const room = await Room.findOne({ code });
      if (room) sendMembers(room);
      io.to(code).emit("member:left", { phone, name, stays });
      log(socket, `→ ${phone} (${name}) left ${code}${stays ? " (kept)" : ""}`);
      reply?.({ ok: true, room: null });
    });

    // Leave, Stop, app closed, internet lost: all end up here.
    socket.on("disconnect", (reason) => {
      log(socket, `disconnected: ${reason}`);
      goOffline(socket);
    });
  });
}
