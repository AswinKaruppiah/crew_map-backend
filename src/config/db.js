import dns from "node:dns";
import mongoose from "mongoose";

// Node on this machine picks 127.0.0.1 as its DNS server, which refuses the
// SRV lookup that mongodb+srv:// URIs need. Use public resolvers instead.
dns.setServers(["8.8.8.8", "1.1.1.1"]);

export async function connectDB(uri) {
  if (!uri) throw new Error("MONGODB_URI is not set");
  await mongoose.connect(uri);
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}
