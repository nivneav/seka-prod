const RoomService = require('../services/RoomService');
const MatchmakingEngine = require('../engines/MatchmakingEngine');
const { joinRoomSchema, actionSchema, chatSchema } = require('../validators/GameValidators');
const Logger = require('../utils/Logger');

class SocketGameController {
    
    // --- 1. LOBBY ACTIONS ---

    static handleGetLobbyData(socket) {
        const data = RoomService.getLobbyData();
        socket.emit('lobby_update', data);
    }

    static async handleCreateTable(socket, io, data) {
        if (!data.tableName || !data.stake) {
            return socket.emit('msg_error', 'Date invalide.');
        }
        const newRoom = await RoomService.createRoom(data.tableName, parseInt(data.stake), data.ownerId);
        if (newRoom) {
            io.emit('table_created', { 
                id: newRoom.id, 
                name: newRoom.name, 
                stake: newRoom.baseStake, 
                players: 0, 
                maxPlayers: 7 
            });
            socket.emit('create_success', { roomId: newRoom.id });
        }
    }

    // --- 2. GAME ACTIONS ---

    static async handleJoin(socket, io, data) {
        const { error, value } = joinRoomSchema.validate(data);
        if (error) return socket.emit('msg_error', "Validare: " + error.message);

        const { roomId, username, userId, avatar, chips } = value;
        const room = RoomService.getRoom(roomId);

        if (!room) return socket.emit('msg_error', 'Masa nu există.');

        socket.join(String(roomId));
        socket.data.roomId = roomId; 

        // Trimitem UserID-ul real către RoomService
        const res = await room.addPlayer({ username, userId, avatar, chips }, socket.id);

        if (res.success) {
            socket.emit('game_state', room.getPublicState());
            if (res.isReconnect && res.player.hand?.length > 0) {
                socket.emit('your_cards', res.player.hand);
            }
            io.emit('lobby_update_count', { roomId, count: room.pm.count });
            Logger.info(`Player ${username} (ID: ${userId}) joined room ${roomId}`);
        } else {
            socket.emit('msg_error', res.msg);
        }
    }

    static handleAction(socket, data) {
        const { error, value } = actionSchema.validate(data);
        if (error) return; 

        const roomId = socket.data.roomId || value.roomId;
        const room = RoomService.getRoom(roomId);

        if (room) {
            let actionName = value.action || data.type; 
            if (actionName) room.handleAction(socket.id, actionName.toUpperCase(), value);
        }
    }

    // --- 3. CHAT SYSTEM ---

    static handleChat(socket, io, data) {
        const { error, value } = chatSchema.validate(data);
        if (error) return;

        const cleanMessage = value.message.trim();
        if (!cleanMessage) return;

        const roomId = value.roomId || socket.data.roomId;
        const room = RoomService.getRoom(roomId);

        if (room) {
            const player = room.pm.activePlayers.find(p => p.socketId === socket.id);
            const senderName = player ? player.username : "Spectator";

            io.to(String(roomId)).emit('receive_chat', {
                username: senderName,
                text: cleanMessage
            });
        }
    }
    
    static handleDisconnect(io, socket) {
        // Implementare simplă, RoomService se ocupă de curățare
    }
}

module.exports = SocketGameController;