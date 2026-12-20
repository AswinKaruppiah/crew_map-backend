import { Router } from "express";
import roomsRouter from "./rooms.js";
import routesRouter from "./routes.js";

// REST routes go here. Rooms run over Socket.IO (see src/sockets/rooms.js);
// only the recent-rooms check is plain HTTP.
const router = Router();

// Road routes through OpenRouteService (the key stays on the server).
router.use("/routes", routesRouter);
// Which recent rooms still exist.
router.use("/rooms", roomsRouter);

export default router;
