const socketIo = require('socket.io');
const RoomService = require('./RoomService'); 
const { joinRoomSchema, actionSchema, chatSchema } = require('../validators/GameValidators');

// MODIFICARE 1: Acceptăm al doilea parametru 'adapter'
module.exports = (server, adapter) => {
    
    // MODIFICARE 2: Configurare Socket.io cu Redis Adapter și CORS extins
    const io = socketIo(server, {
        adapter: adapter, // <--- AICI ESTE MAGICUL: Leagă containerele între ele
        path: '/socket.io', 
        cors: { 
            // Lista domeniilor care au voie să se conecteze
            origin: [
                "https://playseka.com", 
                "https://www.playseka.com", 
                "http://localhost:3000",
                "https://seka-frontend.pages.dev"
            ],
            methods: ["GET", "POST"],
            credentials: true
        },
        transports: ['websocket', 'polling']
    });

    // 2. Inițializare RoomService
    RoomService.init(io);

    // console.log("✅ Socket Service Pornit cu Redis Adapter");

    // 3. EVENT HANDLERS
    io.on('connection', (socket) => {
        
        // --- A. LOBBY: CERE LISTA DE MESE ---
        socket.on('get_lobby_data', () => {
            const data = RoomService.getLobbyData();
            socket.emit('lobby_update', data);
        });

        // --- B. LOBBY: CREARE MASĂ ---
        socket.on('create_table', async (data) => {
            // console.log("🛠️ Cerere creare masă:", data);
            
            if (!data.tableName || !data.stake) return;

            const newTable = await RoomService.createRoom(data.tableName, data.stake, data.ownerId || 1);
            
            if (newTable) {
                // Datorită Redis Adapter, acest io.emit ajunge la TOȚI userii,
                // indiferent pe ce container sunt conectați!
                io.emit('table_created', newTable);
                
                socket.emit('create_success', { roomId: newTable.id });
            }
        });

        // --- C. GAME: JOIN ROOM ---
        socket.on('join_room', async (data) => {
            const { error, value } = joinRoomSchema.validate(data);
            if (error) {
                return socket.emit('msg_error', "Date incorecte: " + error.message);
            }

            const room = RoomService.getRoom(value.roomId);
            if (!room) return socket.emit('msg_error', 'Masa nu există!');

            // Adăugăm jucătorul în camera de Socket.IO
            socket.join(String(value.roomId));
            
            const result = await room.addPlayer(value, socket.id);

            if (result.success) {
                // Trimitem starea jocului doar către acest socket
                socket.emit('game_state', room.getPublicState());
                
                if (result.player.hand && result.player.hand.length > 0) {
                    socket.emit('your_cards', result.player.hand);
                }

                // Update număr jucători (Broadcast global prin Redis)
                io.emit('lobby_update_count', { roomId: value.roomId, count: room.pm.activePlayers.length });
            } else {
                socket.emit('msg_error', result.msg);
            }
        });

        // --- D. GAME: ACTION ---
        socket.on('player_action', (data) => {
            const { error, value } = actionSchema.validate(data);
            if (error) return;

            const room = RoomService.getRoom(value.roomId);
            if (room) {
                room.handleAction(socket.id, value.action, value);
            }
        });

        // --- E. CHAT ---
        socket.on('send_chat', (data) => {
            const { error, value } = chatSchema.validate(data);
            if (error) return;

            const room = RoomService.getRoom(value.roomId);
            if (room) {
                const player = room.pm.activePlayers.find(p => p.socketId === socket.id);
                const senderName = player ? player.username : "Spectator";

                // Mesajul va ajunge și la jucătorii de pe celălalt server
                io.to(String(value.roomId)).emit('receive_chat', {
                    username: senderName,
                    text: value.message
                });
            }
        });

        // --- F. DISCONNECT ---
        socket.on('disconnect', () => {
            RoomService.rooms.forEach(room => {
                const player = room.pm.activePlayers.find(p => p.socketId === socket.id);
                if (player) {
                    room.removePlayer(socket.id);
                    // Broadcast local la cameră (Redis se ocupă să trimită și dincolo)
                    io.to(String(room.id)).emit('game_state', room.getPublicState());
                    io.emit('lobby_update_count', { roomId: room.id, count: room.pm.activePlayers.length });
                }
            });
        });
    });

    return io;
};