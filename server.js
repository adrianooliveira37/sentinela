const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const admin = require('firebase-admin');

// 1. FIREBASE ADMIN (Configurado para rodar no Render via Variável de Ambiente)
try {
    let serviceAccount;
    // Tenta carregar da variável de ambiente (recomendado para Render/Heroku)
    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } else {
        // Fallback para arquivo local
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

// Rota de saúde para o Render verificar se o servidor está vivo
app.get('/', (req, res) => res.send('Servidor Sentinelas Online'));

app.post('/api/login', async (req, res) => {
    const { username, password, firebaseUid } = req.body;
    console.log(`Tentativa de login: ${username}`);

    // Login super simples para evitar bloqueios no teste
    return res.json({
        ok: true,
        token: "session-" + Math.random(),
        username: username || "Usuário"
    });
});

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
});

const rooms = {};

io.on('connection', (socket) => {
    console.log(`Conectado: ${socket.id}`);

    socket.on('join', (data) => {
        const { room, username } = data;
        socket.join(room);
        socket.username = username;
        socket.room = room;
        if (!rooms[room]) rooms[room] = { users: {} };
        rooms[room].users[socket.id] = { username, isTalking: false };
        socket.emit('join-success', { room });
    });

    socket.on('talking', (data) => socket.to(data.room).emit('talking', data));

    socket.on('location-update', (data) => {
        const { room } = data;
        if (rooms[room]) {
            rooms[room].users[socket.id].lastLocation = { ...data, timestamp: Date.now() };
            const all = Object.values(rooms[room].users).filter(u => u.lastLocation).map(u => u.lastLocation);
            io.to(room).emit('locations-update', { locations: all });
        }
    });

    socket.on('sos-signal', (data) => io.to(data.room).emit('sos-notification', data));

    // WebRTC Signaling
    socket.on('offer', (data) => socket.to(data.to).emit('offer', { from: socket.id, sdp: data.sdp }));
    socket.on('answer', (data) => socket.to(data.to).emit('answer', { from: socket.id, sdp: data.sdp }));
    socket.on('ice-candidate', (data) => socket.to(data.to).emit('ice-candidate', { from: socket.id, candidate: data.candidate }));

    socket.on('disconnect', () => {
        if (socket.room && rooms[socket.room]) delete rooms[socket.room].users[socket.id];
    });
});

// A PORTA DEVE SER process.env.PORT PARA O RENDER FUNCIONAR
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});
