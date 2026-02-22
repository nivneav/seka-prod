require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const cors = require('cors');
const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');

const db = require('./config/db');
const Logger = require('./utils/Logger');
const authRoutes = require('./routes/auth');
const socketService = require('./services/SocketService');

const app = express();
const server = http.createServer(app);

// --- 1. Middleware (Securizat pentru Producție) ---
app.use(cors({
    origin: [
        'https://playseka.com', 
        'https://www.playseka.com',
        'http://localhost:3000',
        'http://127.0.0.1:3000'
    ],
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true
}));

app.use(express.json());

// --- 2. Servire Frontend ---
app.use(express.static(path.join(__dirname, '../public')));

// --- 3. Rute API (MODIFICATE AICI - am scos /api) ---
app.use('/auth', authRoutes);

app.get('/status', (req, res) => {
    res.json({ 
        status: 'Online', 
        container: process.env.HOSTNAME
    });
});

// --- 4. Funcția de Pornire (Async pentru Redis) ---
async function startServer() {
    const PORT = process.env.PORT || 3000;
    
    try {
        const redisHost = process.env.REDIS_HOST || 'seka_redis'; 
        
        const pubClient = createClient({ url: `redis://${redisHost}:6379` });
        const subClient = pubClient.duplicate();

        Logger.info(`🔌 Conectare la Redis (${redisHost})...`);
        await Promise.all([pubClient.connect(), subClient.connect()]);
        Logger.info('✅ Redis conectat! Sincronizarea între containere activă.');

        socketService(server, createAdapter(pubClient, subClient));

        server.listen(PORT, async () => {
            Logger.info(`🚀 Server SEKA Online pe portul ${PORT}`);
            try {
                await db.query('SELECT 1');
                Logger.info('✅ Database Connected');
            } catch (e) {
                Logger.error('❌ Database Connection Failed:', e.message);
            }
        });

    } catch (err) {
        Logger.error('❌ Eroare Critică la pornire:', err);
    }
}

startServer();