const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const admin = require('firebase-admin');

// 1. FIREBASE ADMIN
try {
    const serviceAccount = require("./serviceAccountKey.json");
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        databaseURL: "https://sentinelas-77014-default-rtdb.firebaseio.com"
    });
    console.log("Firebase Admin SDK inicializado.");
} catch (e) {
    console.log("Aviso: Rodando sem serviceAccountKey.json (Modo limitado)");
}

const db = admin.apps.length ? admin.firestore() : null;
const rtdb = admin.apps.length ? admin.database() : null;

const app = express();
app.use(cors()); // CORS liberado para Express
app.use(express.json());

const server = http.createServer(app);

// Configuração de Socket.io com CORS ultra-permissivo para evitar o erro de WebSocket
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
        credentials: true
    },
    allowEIO3: true // Compatibilidade extra
});

const rooms = {};

io.on('connection', (socket) => {
    console.log(`[CONECTADO] ID: ${socket.id}`);

    socket.on('join', (data) => {
        const { room, username } = data;
        socket.join(room);
        socket.username = username;
        socket.room = room;

        if (!rooms[room]) rooms[room] = { users: {} };
        rooms[room].users[socket.id] = { username, isTalking: false };

        console.log(`[JOIN] Usuário ${username} entrou na sala ${room}`);
        socket.emit('join-success', { room });
    });

    socket.on('talking', (data) => {
        socket.to(data.room).emit('talking', data);
    });

    socket.on('location-update', (data) => {
        const { room, username, latitude, longitude, avatarUrl } = data;
        if (rooms[room]) {
            rooms[room].users[socket.id].lastLocation = { latitude, longitude, username, avatarUrl, timestamp: Date.now() };
            const allLocations = Object.values(rooms[room].users)
                .filter(u => u.lastLocation)
                .map(u => u.lastLocation);
            io.to(room).emit('locations-update', { locations: allLocations });
        }
    });

    socket.on('sos-signal', (data) => {
        console.log(`[SOS] ${data.type} de ${data.from}`);
        io.to(data.room).emit('sos-notification', data);
    });

    // WebRTC Signaling
    socket.on('offer', (data) => socket.to(data.to).emit('offer', { from: socket.id, sdp: data.sdp }));
    socket.on('answer', (data) => socket.to(data.to).emit('answer', { from: socket.id, sdp: data.sdp }));
    socket.on('ice-candidate', (data) => socket.to(data.to).emit('ice-candidate', { from: socket.id, candidate: data.candidate }));

    socket.on('disconnect', (reason) => {
        console.log(`[DESCONECTADO] ${socket.id} - Razão: ${reason}`);
        if (socket.room && rooms[socket.room]) {
            delete rooms[socket.room].users[socket.id];
        }
    });
});

const PORT = 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`>>> SERVIDOR SENTINELAS RODANDO NA PORTA ${PORT} <<<`);
});
