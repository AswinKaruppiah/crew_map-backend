import { Room } from "../models/Room.js";
import { generateCode } from "../utils/generateCode.js";

// Rooms over Socket.IO. Each socket remembers its room and phone in
// socket.data, so on disconnect we know who went offline.
// Replies are { ok: true, room } or { ok: false, error }.
export function registerRoomHandlers(io) {
  // Tell everyone in the room the current member list.
  const sendMembers = (room) =>
    io.to(room.code).emit("room:members", room.members);

  // This socket's member goes offline and leaves the Socket.IO room.
  async function goOffline(socket) {
    const { code, phone } = socket.data;
    if (!code) return;
    socket.leave(code);
    socket.data = {};

    const room = await Room.findOneAndUpdate(
      { code, "members.phone": phone },
      { $set: { "members.$.isActive": false } },
      { new: true },
    );
    sendMembers(room);
  }

  // This socket is now `phone` in `room` (leaving any room it was in).
  async function enter(socket, room, phone) {
    await goOffline(socket);
    socket.data = { code: room.code, phone };
    socket.join(room.code);
    sendMembers(room);
  }

  io.on("connection", (socket) => {
    // New room, with the creator as the host.
    socket.on("room:create", async ({ name, phone }, reply) => {
      const room = await Room.create({
        code: generateCode(),
        members: [{ name, phone, host: true, isActive: true }],
      });
      await enter(socket, room, phone);
      reply({ ok: true, room });
    });

    // Join with a code:
    //   no room                → "Room not found"
    //   phone here and online  → "already in the room"
    //   phone here, offline    → back online
    //   new phone              → added
    socket.on("room:join", async ({ code, name, phone }, reply) => {
      const room = await Room.findOne({ code });
      if (!room) return reply({ ok: false, error: "Room not found" });

      const member = room.members.find((m) => m.phone === phone);
      if (member?.isActive) {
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
      reply({ ok: true, room });
    });

    // Leave, Stop, app closed, internet lost: all end up here.
    socket.on("disconnect", () => goOffline(socket));
  });
}
