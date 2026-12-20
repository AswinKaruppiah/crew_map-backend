import cors from "cors";
import express from "express";
import mongoose from "mongoose";
import routes from "./routes/index.js";

const app = express();

app.use(cors());
app.use(express.json());

// Render (or any uptime checker) calls this. 503 when the database is down,
// so a broken instance is reported as unhealthy instead of "up".
app.get("/health", (_req, res) => {
  const db = mongoose.connection.readyState === 1 ? "up" : "down";
  res.status(db === "up" ? 200 : 503).json({
    ok: db === "up",
    db,
    uptime: Math.round(process.uptime()),
  });
});
app.use("/api", routes);

app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

export default app;
