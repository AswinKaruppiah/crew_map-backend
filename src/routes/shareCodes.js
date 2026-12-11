import { Router } from "express";
import { ShareCode } from "../models/ShareCode.js";
import { generateCode } from "../utils/generateCode.js";

const router = Router();
const MAX_ATTEMPTS = 5;

// POST /api/share-codes  ->  201 { code }
router.post("/", async (_req, res, next) => {
  try {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      try {
        const doc = await ShareCode.create({ code: generateCode() });
        return res.status(201).json({ code: doc.code });
      } catch (err) {
        if (err?.code !== 11000) throw err; // retry only on duplicate code
      }
    }
    return res.status(503).json({ error: "Could not generate a unique code" });
  } catch (err) {
    next(err);
  }
});

// GET /api/share-codes/:code  ->  200 { valid: true, code } | 404 { valid: false }
router.get("/:code", async (req, res, next) => {
  try {
    const code = String(req.params.code).trim().toUpperCase();
    const doc = await ShareCode.findOne({ code }).lean();
    if (!doc) return res.status(404).json({ valid: false });
    res.json({ valid: true, code: doc.code });
  } catch (err) {
    next(err);
  }
});

export default router;
