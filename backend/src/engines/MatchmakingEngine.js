const RoomService = require('../services/RoomService');
const Logger = require('../utils/Logger');

class MatchmakingEngine {
    static findBestRoom(stake) {
        const rooms = RoomService.getAllRoomsInternal();
        // Filtrare: același stake, nu e plină, nu e în mentenanță
        let candidates = rooms.filter(r => r.baseStake === stake && r.pm.count < 7);

        if (candidates.length === 0) return null;

        // Preferăm camerele cu oameni
        candidates.sort((a, b) => b.pm.count - a.pm.count);
        Logger.debug('Matchmaking found', { roomId: candidates[0].id });
        return candidates[0];
    }
}
module.exports = MatchmakingEngine;