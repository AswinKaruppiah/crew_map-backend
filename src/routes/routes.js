import { Router } from "express";
import { fetchRoutes } from "../services/routing.js";

// The travel modes the app offers (ORS profiles). Anything else is refused,
// so the key can't be used for other ORS profiles.
const PROFILES = ["driving-car", "cycling-regular", "foot-walking"];

const isLngLat = (point) =>
  Array.isArray(point) &&
  point.length === 2 &&
  point.every((n) => typeof n === "number" && Number.isFinite(n));

const router = Router();

// POST /api/routes { start, end, profile, course? }
//   start, end  [lng, lat]
//   course      degrees from north, or null (see services/routing.js)
// Replies:
//   200 { routes, bounds }
//   400 { error }  bad request
//   422 { error }  ORS answered but has no route (no road nearby, too far…)
//   502 { error }  ORS couldn't be reached (worth retrying)
router.post("/", async (req, res) => {
  const { start, end, profile, course = null } = req.body ?? {};
  if (!isLngLat(start) || !isLngLat(end) || !PROFILES.includes(profile)) {
    return res.status(400).json({ error: "Invalid route request" });
  }
  if (course != null && !Number.isFinite(course)) {
    return res.status(400).json({ error: "Invalid course" });
  }

  try {
    res.json(await fetchRoutes(start, end, profile, course));
  } catch (error) {
    if (error.isNetworkError) {
      console.error("ORS unreachable:", error.message);
      return res.status(502).json({ error: "Can't reach the routing service" });
    }
    res.status(422).json({ error: error.message });
  }
});

export default router;
