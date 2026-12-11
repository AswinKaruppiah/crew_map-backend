import mongoose from "mongoose";

// A room, identified by its code. Anyone holding the code can join.
// No expiry yet.
const shareCodeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true },
  },
  { timestamps: true },
);

export const ShareCode = mongoose.model("ShareCode", shareCodeSchema);
