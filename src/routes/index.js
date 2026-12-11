import { Router } from "express";
import routesRouter from "./routes.js";

// REST routes go here. Rooms run over Socket.IO (see src/sockets/rooms.js).
const router = Router();

// Road routes through OpenRouteService (the key stays on the server).
router.use("/routes", routesRouter);

export default router;
