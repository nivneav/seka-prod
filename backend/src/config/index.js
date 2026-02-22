// backend/src/config/index.js

// Încărcăm variabilele din .env (doar pentru testare locală, Docker le injectează automat)
require('dotenv').config();

const config = {
    // 1. Setări Generale Aplicație
    app: {
        env: process.env.NODE_ENV || 'development',
        port: parseInt(process.env.PORT, 10) || 3000,
        assetUrl: process.env.ASSET_URL || 'https://seka-assets.com',
    },

    // 2. Setări Bază de Date (MySQL)
    db: {
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASS || '',
        name: process.env.DB_NAME || 'seka_db',
        port: parseInt(process.env.DB_PORT, 10) || 3306,
    },

    // 3. Setări Redis (Pentru comunicarea între cele 2 replici)
    redis: {
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT, 10) || 6379,
    },

    // 4. Setări Securitate (CORS - Cine are voie să acceseze API-ul)
    cors: {
        // Dacă definim CORS_ORIGINS în .env le luăm de acolo, altfel folosim astea standard:
        origins: process.env.CORS_ORIGINS 
            ? process.env.CORS_ORIGINS.split(',') 
            : [
                'http://localhost:3000',      // Local frontend
                'https://playseka.com',       // Cloudflare Pages frontend
                'https://www.playseka.com'
            ]
    }
};

// Înghețăm obiectul ca să nu poată fi modificat din greșeală în altă parte a codului
module.exports = Object.freeze(config);