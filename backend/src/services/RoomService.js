const db = require('../config/db');
const Logger = require('../utils/Logger');
const Room = require('../models/Room');

class RoomService {
    constructor() {
        this.rooms = new Map(); // Aici ținem toate camerele active
        this.io = null;
    }

    init(io) {
        this.io = io;
        this.loadActiveTables(); // Încărcăm mesele din SQL la pornire
    }

    async loadActiveTables() {
        try {
            // 1. Luăm mesele din MySQL
            const [rows] = await db.query("SELECT * FROM game_tables");
            
            rows.forEach(row => {
                if (!this.rooms.has(row.id.toString())) {
                    // Creăm obiectul Room
                    const newRoom = new Room(row.id, row.table_name, row.stake, this.io, false);
                    this.rooms.set(row.id.toString(), newRoom);
                }
            });
            console.log(`✅ [RoomService] S-au încărcat ${this.rooms.size} mese din DB.`);
        } catch (error) {
            console.error('❌ Eroare încărcare mese:', error);
        }
    }

    getLobbyData() {
        const lobbyData = [];
        this.rooms.forEach(room => {
            lobbyData.push({
                id: room.id,
                name: room.name,
                stake: room.baseStake,
                players: room.pm ? room.pm.activePlayers.length : 0,
                maxPlayers: 7,
                mode: room.mode || 'classic',
                private: room.isPrivate || false
            });
        });
        return lobbyData;
    }

    getRoom(roomId) {
        return this.rooms.get(roomId.toString());
    }

    async createRoom(name, stake, ownerId) {
        try {
            // 1. Inserăm în DB
            const [res] = await db.query(
                "INSERT INTO game_tables (table_name, stake, owner_id) VALUES (?, ?, ?)", 
                [name, stake, ownerId]
            );
            
            // 2. Creăm în Memorie
            const newRoom = new Room(res.insertId, name, stake, this.io, false);
            this.rooms.set(res.insertId.toString(), newRoom);
            
            return {
                id: newRoom.id,
                name: newRoom.name,
                stake: newRoom.baseStake,
                players: 0,
                maxPlayers: 7,
                mode: 'classic'
            };
        } catch (e) {
            console.error("Eroare creare masă:", e);
            return null;
        }
    }
}

// Exportăm o singură instanță (Singleton)
module.exports = new RoomService();