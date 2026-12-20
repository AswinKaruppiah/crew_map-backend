import { Router } from "express";
import { Room } from "../models/Room.js";

// The app keeps up to 10 recent rooms; a little room to spare.
const MAX_CODES = 20;
const isCode = (code) => typeof code === "string" && /^\d{6}$/.test(code);

const router = Router();

// POST /api/rooms/active { codes: ["042040", …] }
//   Which of these rooms still exist. A room is gone after 24 h with no
//   activity (TTL index in models/Room.js).
//   The app sends its recent rooms and drops the ones not in the reply.
// Replies:
//   200 { codes }  the ones that exist, in no particular order
//   400 { error }  bad request
router.post("/active", async (req, res) => {
  const { codes } = req.body ?? {};
  if (
    !Array.isArray(codes) ||
    codes.length > MAX_CODES ||
    !codes.every(isCode)
  ) {
    return res.status(400).json({ error: "Invalid room codes" });
  }
  if (codes.length === 0) return res.json({ codes: [] });

  const rooms = await Room.find(
    { code: { $in: codes } },
    { code: 1, _id: 0 },
  ).lean();
  res.json({ codes: rooms.map((room) => room.code) });
});

export default router;
