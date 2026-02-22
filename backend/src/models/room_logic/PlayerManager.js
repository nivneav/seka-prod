const db = require('../../config/db');
const Logger = require('../../utils/Logger');
const redisClient = require('../../config/redisClient'); // Importăm Redis

class PlayerManager {
    constructor(room) {
        this.room = room;
        // Array fix de 7 locuri (index 0-6)
        this.seats = new Array(7).fill(null);
    }

    get activePlayers() {
        return this.seats.filter(p => p !== null);
    }

    get count() {
        return this.activePlayers.length;
    }

    async addPlayer(user, socketId) {
        try {
            // 1. Verificare Reconectare (Rămâne la fel, verificăm doar local)
            const existingIdx = this.seats.findIndex(p => p && p.username === user.username);
            
            if (existingIdx !== -1) {
                const p = this.seats[existingIdx];
                p.socketId = socketId;
                p.isOnline = true;
                this.room.broadcastState();
                
                if (['ACTIVE', 'SHOWDOWN', 'VOTING'].includes(this.room.gameState) && !p.isFolded) {
                    this.room.io.to(socketId).emit('your_cards', p.hand);
                }
                return { success: true, isReconnect: true, player: p };
            }

            // --- 🛑 MODIFICARE MAJORĂ: LOGICA DE LOCURI ---
            
            let seatIdx = -1;

            // Iterăm prin locuri să găsim unul care e liber ȘI în memorie ȘI în Redis
            for (let i = 0; i < 7; i++) {
                if (this.seats[i] === null) {
                    // Încercăm să blocăm locul în Redis (Atomic Lock)
                    // Cheia este unică: room:ID:seat:INDEX
                    const lockKey = `room:${this.room.id}:seat:${i}`;
                    
                    // 'NX': Set only if Not Exists (Dacă nu există, îl scriem noi)
                    // 'EX': Expiră în 3600 secunde (ca să nu rămână blocat la infinit dacă pică serverul)
                    const isLocked = await redisClient.set(lockKey, user.userId.toString(), {
                        NX: true, 
                        EX: 3600 
                    });

                    if (isLocked === 'OK') {
                        // VICTORIE! Redis ne-a dat voie doar nouă.
                        seatIdx = i;
                        break; // Ieșim din buclă, am găsit loc
                    }
                    // Dacă isLocked e null, înseamnă că alt server a luat locul cu 1ms înaintea noastră.
                    // Continuăm bucla la următorul loc.
                }
            }

            if (seatIdx === -1) {
                return { success: false, msg: "Masa este plină (sau locurile sunt blocate)!" };
            }

            // --- DE AICI ÎN JOS E LA FEL ---

            // 3. Verificare Balanță
            let chips = 10000;
            try {
                if(db.getBalance) chips = await db.getBalance(user.username) || 10000;
            } catch(e) { console.warn("DB Balance Error"); }

            // 4. Creare Jucător
            const newPlayer = {
                id: user.userId || 0,
                socketId,
                username: user.username,
                avatar: user.avatar || 'U',
                seatIndex: seatIdx, 
                chips: chips,
                hand: [],
                currentBet: 0,
                isFolded: false,
                hasSeenCards: false,
                hasActed: false,
                isOnline: true,
                isSpectator: (this.room.gameState !== 'WAITING'),
                voteStatus: null,
                serverScore: 0
            };

            // 5. Salvare în array-ul local
            this.seats[seatIdx] = newPlayer;
            
            Logger.info(`Player joined: ${user.username} at seat ${seatIdx} (Redis Locked)`);
            
            this.room.broadcastState();
            this.room.checkStart(); 

            return { success: true, player: newPlayer, isReconnect: false };

        } catch (err) {
            console.error("AddPlayer Error:", err);
            // IMPORTANT: Dacă dăm eroare, ar trebui să eliberăm lock-ul creat (opțional, dar recomandat)
            return { success: false, msg: "Eroare internă la server." };
        }
    }

    async removePlayer(socketId) {
        const seatIdx = this.seats.findIndex(p => p && p.socketId === socketId);
        
        if (seatIdx !== -1) {
            const p = this.seats[seatIdx];
            p.isOnline = false;

            if (this.room.gameState === 'ACTIVE' && !p.isFolded && !p.isSpectator) {
                this.room.betting.handleFold(p, true);
            }

            // Dacă jocul e în așteptare, eliberăm scaunul complet
            if (this.room.gameState === 'WAITING') {
                // 1. Ștergem din memoria locală
                this.seats[seatIdx] = null;

                // 2. 🛑 ELIBERĂM LOCK-UL DIN REDIS
                // Ca să poată intra altcineva pe scaunul ăsta
                try {
                    const lockKey = `room:${this.room.id}:seat:${seatIdx}`;
                    await redisClient.del(lockKey);
                    Logger.info(`Seat ${seatIdx} unlocked in Redis`);
                } catch (e) {
                    Logger.error("Failed to unlock seat in Redis", e);
                }
            }

            this.room.broadcastState();
            Logger.info(`Player removed/offline: ${p.username}`);
        }
    }

    getPreviousActivePlayer(currentPlayer) {
        const active = this.activePlayers;
        if (active.length < 2) return null;
        
        const currentIdx = active.indexOf(currentPlayer);
        let checkIdx = currentIdx;
        let loopCount = 0;
        
        do {
            checkIdx = (checkIdx - 1 + active.length) % active.length;
            const p = active[checkIdx];
            if (!p.isFolded && !p.isSpectator) return p;
            loopCount++;
        } while (loopCount < active.length);
        
        return null;
    }
}

module.exports = PlayerManager;