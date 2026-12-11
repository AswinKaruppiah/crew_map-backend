import mongoose from "mongoose";

// One person in a room. `phone` identifies them (once per room);
// `isActive` is true while their socket is connected.
const memberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true },
    host: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    joinedAt: { type: Date, default: Date.now },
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
// `trip` is filled in by the host in a later step.
const roomSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true },
    destination: { type: destinationSchema, default: null },
    members: { type: [memberSchema], default: [] },
    trip: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

export const Room = mongoose.model("Room", roomSchema);
