# CrewMap Backend 🗺️

The Node.js server for [CrewMap](https://github.com/AswinKaruppiah/crew_map-frontend), a real-time group trip app. It runs the rooms, passes live locations between members over Socket.IO, and fetches road routes from OpenRouteService.

## ✨ What It Does

- 👥 **Rooms**: creates rooms with a 6-digit code and a shared destination
- 📍 **Live location**: passes each member's position to everyone in the room, about once a second
- 💾 **Survives restarts**: keeps the newest positions in memory and saves each member's last position to MongoDB when they stop, arrive or go offline
- 🔌 **Offline vs left**: a member who loses connection is marked offline and keeps their place; only "Leave room" removes them
- 🛣️ **Routing**: fetches routes and an alternative from OpenRouteService, so the API key never ships in the app
- 🧹 **Self-cleaning**: rooms are deleted automatically after 24 hours without activity (MongoDB TTL index)

## 🛠️ Tech Stack

- Node.js 22+
- Express 5
- Socket.IO 4
- MongoDB with Mongoose
- OpenRouteService API

## 🔌 API

### REST

| Method | Endpoint | What it does |
|---|---|---|
| `POST` | `/api/routes` | Routes between two points for a travel mode (car, cycle or walk) |
| `POST` | `/api/rooms/active` | Which of the given room codes still exist |

### Socket.IO events

| App sends | Server sends to the room | When |
|---|---|---|
| `room:create` | `room:members` | A member creates a room |
| `room:join` | `room:members` | A member joins with a code |
| `trip:update` | `trip:updated` | A member starts a trip or is rerouted |
| `location:update` | `location:updated` | About once a second during a trip |
| `status:update` | `status:updated` | A member starts, stops or arrives |
| `room:leave` | `member:left` | A member leaves the room |

## 🚀 Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create a `.env` file:
   ```bash
   PORT=4000
   # Local MongoDB, or a MongoDB Atlas connection string
   MONGODB_URI=mongodb://127.0.0.1:27017/crew_map
   # OpenRouteService API key (free at openrouteservice.org)
   ORS_API_KEY=your_ors_key
   ```
3. Start the server:
   ```bash
   npm run dev
   ```

## 📄 License

Copyright © 2026 Aswinth K. All rights reserved.

This code is shared for viewing only. It may not be copied, modified, distributed or used without written permission from the author.
