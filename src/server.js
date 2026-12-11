import { createServer } from "node:http";
import { Server } from "socket.io";
import app from "./app.js";
import { connectDB } from "./config/db.js";
import { Room } from "./models/Room.js";
import { registerRoomHandlers } from "./sockets/rooms.js";

const PORT = process.env.PORT || 4000;

// Express and Socket.IO share one server and port.
const server = createServer(app);
const io = new Server(server, {
  cors: { origin: "*" },
  // Ping every 10 s; no answer within 5 s = disconnected. A dead phone is
  // noticed within ~15 s (the defaults take up to 45 s).
  pingInterval: 10_000,
  pingTimeout: 5_000,
});
registerRoomHandlers(io);

// A failed database call inside a socket handler: log it instead of
// crashing the whole server.
process.on("unhandledRejection", (err) => console.error(err));

try {
  await connectDB(process.env.MONGODB_URI);
  // Just started: no phone is connected yet. A crash or restart skips the
  // disconnect handler, so anyone still marked online would be stuck that
  // way ("already in the room"). Open apps reconnect and rejoin by themselves.
  await Room.updateMany({}, { $set: { "members.$[].isActive": false } });
  server.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
  });
} catch (err) {
  console.error("Failed to start:", err.message);
  process.exit(1);
}
