const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const server = http.createServer((req, res) => {
  if (req.url === "/") {
    const file = path.join(__dirname, "public", "index.html");
    fs.createReadStream(file).pipe(res);
  } else {
    res.writeHead(404);
    res.end("Not found");
  }
});

const io = new Server(server);
const rooms = new Map();

function makeCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function sendState(room) {
  io.to(room.code).emit("state", {
    status: room.players.length === 2 ? "fighting" : "waiting",
    players: room.players.map(p => ({
      id: p.id,
      slot: p.slot,
      x: p.x,
      hp: p.hp,
      attacking: p.attacking
    })),
    winner: room.winner
  });
}

function createRoom(socket) {
  let code = makeCode();
  while (rooms.has(code)) code = makeCode();

  const room = {
    code,
    players: [],
    winner: null
  };

  rooms.set(code, room);
  joinPlayer(socket, room);
}

function joinPlayer(socket, room) {
  if (room.players.length >= 2) {
    socket.emit("errorMessage", "Room is full!");
    return;
  }

  const player = {
    id: socket.id,
    slot: room.players.length,
    x: room.players.length === 0 ? -2 : 2,
    hp: 100,
    attacking: false,
    block: false,
    move: 0,
    cooldown: 0
  };

  room.players.push(player);
  socket.join(room.code);
  socket.data.room = room.code;

  socket.emit("joined", {
    code: room.code,
    slot: player.slot
  });

  if (room.players.length === 1) {
    socket.emit("notice", "Waiting for opponent...");
  } else {
    io.to(room.code).emit("notice", "FIGHT!");
  }

  sendState(room);
}

io.on("connection", socket => {
  socket.on("createRoom", () => {
    createRoom(socket);
  });

  socket.on("joinRoom", code => {
    const room = rooms.get(String(code || "").toUpperCase().trim());

    if (!room) {
      socket.emit("errorMessage", "Room not found!");
      return;
    }

    joinPlayer(socket, room);
  });

  socket.on("input", data => {
    const room = rooms.get(socket.data.room);
    if (!room || room.players.length !== 2 || room.winner) return;

    const p = room.players.find(x => x.id === socket.id);
    if (!p) return;

    p.move = Math.max(-1, Math.min(1, Number(data.move) || 0));
    p.block = !!data.block;

    if (data.attack && Date.now() > p.cooldown) {
      const damage = {
        punch: 8,
        kick: 13,
        special: 20
      }[data.attack];

      if (damage) {
        p.cooldown = Date.now() + 500;
        p.attacking = true;

        const enemy = room.players.find(x => x.id !== socket.id);

        if (Math.abs(p.x - enemy.x) < 2.5 && !enemy.block) {
          enemy.hp = Math.max(0, enemy.hp - damage);
        } else if (Math.abs(p.x - enemy.x) < 2.5 && enemy.block) {
          enemy.hp = Math.max(0, enemy.hp - Math.ceil(damage * 0.25));
        }

        if (enemy.hp <= 0) room.winner = socket.id;

        setTimeout(() => {
          p.attacking = false;
        }, 300);
      }
    }

    sendState(room);
  });

  socket.on("disconnect", () => {
    const code = socket.data.room;
    const room = rooms.get(code);
    if (!room) return;

    room.players = room.players.filter(p => p.id !== socket.id);

    if (room.players.length === 0) {
      rooms.delete(code);
    } else {
      io.to(code).emit("notice", "Opponent disconnected");
      sendState(room);
    }
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    if (room.players.length !== 2 || room.winner) continue;

    for (const p of room.players) {
      p.x = Math.max(-5, Math.min(5, p.x + p.move * 0.12));
    }

    if (Math.abs(room.players[0].x - room.players[1].x) < 0.8) {
      room.players[0].x -= 0.04;
      room.players[1].x += 0.04;
    }

    sendState(room);
  }
}, 50);

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log("Shadow Arena running on port " + PORT);
});
