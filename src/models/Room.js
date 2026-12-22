import mongoose from "mongoose";

// Where a member is in their own trip. Kept through going offline.
export const STATUSES = ["not-started", "driving", "stopped", "arrived"];

// One person in a room. `phone` identifies them (once per room);
// `isActive` is true while their socket is connected (false = offline: lost
// internet or closed the app; Leave room removes the member instead).
// `host` only records who created the room: every member is treated the
// same. `trip` is their own trip to the pin ({ destination, mode, route }),
// sent on Start and on every reroute; null until they start.
// `lastLive` is their last known position ({ lngLat, heading, speed,
// remaining }), saved only at key moments (Stop / Arrive, going offline) so
// it survives a server restart. The every-2-s updates stay in memory.
// `left` is true for a member who tapped Leave room after arriving: kept at
// their last position instead of removed (see room:leave).
const memberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    host: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    status: { type: String, enum: STATUSES, default: "not-started" },
    joinedAt: { type: Date, default: Date.now },
    trip: { type: mongoose.Schema.Types.Mixed, default: null },
    lastLive: { type: mongoose.Schema.Types.Mixed, default: null },
    left: { type: Boolean, default: false },
  },
  { _id: false },
);

// Where everyone in the room is going: the pin the creator dropped. Set when
// the room is created and never changed. Not `required` in the schema: rooms
// made before pins existed have none, and saving them must still work.
// room:create checks it instead.
const destinationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    lngLat: { type: [Number], required: true }, // [lng, lat]
  },
  { _id: false },
);

// A room, found by its 6-digit code. Anyone with the code can join.
const roomSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    destination: { type: destinationSchema, default: null },
    members: { type: [memberSchema], default: [] },
  },
  { timestamps: true },
);

// Abandoned rooms clean themselves up: MongoDB deletes a room 24 h after its
// last save (join, leave, going offline, Start / Stop / Arrive, reroute).
// Each save pushes the deadline back. The every-2-s positions are in memory
// only, so they don't count. Runs inside MongoDB, even while the server sleeps.
roomSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 });

export const Room = mongoose.model("Room", roomSchema);
