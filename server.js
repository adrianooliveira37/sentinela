const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const admin = require('firebase-admin');

// 1. FIREBASE ADMIN (Configurado para rodar no Render via Variável de Ambiente)
try {
    let serviceAccount;
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } else {
        serviceAccount = require("./serviceAccountKey.json");
    }

    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        databaseURL: "https://sentinelas-77014-default-rtdb.firebaseio.com"
    });
    console.log("Firebase Admin SDK inicializado com sucesso.");
} catch (e) {
    console.log("Aviso: Firebase Admin não inicializado. Verifique as variáveis de ambiente.");
}

const db = admin.apps.length ? admin.firestore() : null;

const app = express();
app.use(cors({ origin: "*" }));
app.use(express.json());

app.get('/', (req, res) => res.send('Servidor Sentinelas Online'));

app.post('/api/login', async (req, res) => {
    const { username, password, firebaseUid } = req.body;
    return res.json({
        ok: true,
        token: "session-" + Math.random(),
        username: username || "Usuário"
    });
});

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    pingTimeout: 60000,
    pingInterval: 25000,
});

const rooms = {};
const usersByName = {}; // username -> socket.id

io.on('connection', (socket) => {
    console.log(`Conectado: ${socket.id}`);

    socket.on('join', (data) => {
        const { room, username } = data;
        if (!room || !username) return;

        socket.join(room);
        socket.username = username;
        socket.room = room;
        usersByName[username] = socket.id; // ✅ Mapeamento Username -> SocketID

        if (!rooms[room]) rooms[room] = { users: {} };
        rooms[room].users[socket.id] = { username, isTalking: false };

        console.log(`[JOIN] ${username} entrou na sala ${room}`);
        socket.emit('join-success', { room });

        // Avisa a sala que alguém entrou (para que os outros saibam que a CENTRAL ou outro AGENTE está online)
        socket.to(room).emit('user-joined', { username, socketId: socket.id });
    });

    socket.on('talking', (data) => socket.to(data.room).emit('talking', data));

    socket.on('location-update', (data) => {
        const { room, username, latitude, longitude } = data;
        if (rooms[room] && rooms[room].users[socket.id]) {
            rooms[room].users[socket.id].lastLocation = {
                username,
                latitude,
                longitude,
                avatarUrl: data.avatarUrl,
                timestamp: Date.now()
            };
            const all = Object.values(rooms[room].users)
                .filter(u => u.lastLocation)
                .map(u => u.lastLocation);
            io.to(room).emit('locations-update', { locations: all });
        }
    });

    socket.on('sos-signal', (data) => io.to(data.room).emit('sos-notification', data));

    // ✅ WebRTC Roteamento por Username ou SocketID
    const resolveTarget = (to) => usersByName[to] || to;

    socket.on('offer', (data) => {
        const targetId = resolveTarget(data.to);
        console.log(`[OFFER] de ${socket.username} para ${data.to} (${targetId})`);
        io.to(targetId).emit('offer', {
            from: socket.username || socket.id,
            sdp: data.sdp
        });
    });

    socket.on('answer', (data) => {
        const targetId = resolveTarget(data.to);
        console.log(`[ANSWER] de ${socket.username} para ${data.to} (${targetId})`);
        io.to(targetId).emit('answer', {
            from: socket.username || socket.id,
            sdp: data.sdp
        });
    });

    socket.on('ice-candidate', (data) => {
        const targetId = resolveTarget(data.to);
        io.to(targetId).emit('ice-candidate', {
            from: socket.username || socket.id,
            candidate: data.candidate
        });
    });

    socket.on('disconnect', (reason) => {
        console.log(`Desconectado: ${socket.id} (${socket.username}) - Razão: ${reason}`);
        if (socket.username) delete usersByName[socket.username];
        if (socket.room && rooms[socket.room]) {
            delete rooms[socket.room].users[socket.id];
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`>>> SERVIDOR SENTINELAS ATIVO NA PORTA ${PORT} <<<`);
});
