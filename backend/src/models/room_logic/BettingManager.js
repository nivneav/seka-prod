const db = require('../../config/db');

class BettingManager {
    constructor(room) {
        this.room = room;
        this.pot = 0;
        this.prevRoundPot = 0;
        this.current_bet = 0;
        this.lastBetIsBlind = true;
    }

    resetForNewGame(type) {
        this.pot = (type === 'SVARA' || type === 'SAMOVAR') ? this.prevRoundPot : 0;
        this.prevRoundPot = 0;
        this.current_bet = this.room.baseStake;
        this.lastBetIsBlind = true;
    }

    calculateCallAmount(player) {
        if (!player || player.isFolded || player.isSpectator) return 0;
        
        const activeInRound = this.room.pm.activePlayers.filter(p => !p.isFolded && !p.isSpectator);
        const isFirst = activeInRound.every(p => p.currentBet === 0);
        
        if (isFirst) return this.room.baseStake;

        const last_bet = this.current_bet;
        const prev_blind = this.lastBetIsBlind;
        const me_blind = !player.hasSeenCards;

        if (prev_blind) {
            return me_blind ? last_bet : last_bet * 2;
        } else {
            if (me_blind) {
                let half = Math.ceil(last_bet / 2);
                return Math.max(half, this.room.baseStake);
            } else {
                return last_bet;
            }
        }
    }

    processBet(player, amount) {
        if (player.chips < amount) return { success: false, msg: 'Fonduri insuficiente!' };
        
        player.chips -= amount;
        this.pot += amount;
        this.current_bet = amount;
        this.lastBetIsBlind = !player.hasSeenCards;
        player.currentBet = amount;
        player.hasActed = true;

        const type = amount > this.room.baseStake * 2 ? 'raise' : 'call';
        this.room.io.to(String(this.room.id)).emit('action_anim', { type, username: player.username, amount });
        
        return { success: true };
    }

    handleFold(p, forced = false) {
        p.isFolded = true;
        this.room.io.to(String(this.room.id)).emit('action_anim', { type: 'fold', username: p.username });

        const active = this.room.pm.activePlayers.filter(pl => !pl.isFolded && !pl.isSpectator);
        
        if (active.length === 1) {
            this.room.endRound(active[0]);
        } else if (!forced) {
            this.room.nextTurn();
        } else {
            // Dacă a fost forțat (timeout) și a rămas unul singur, terminăm
            if (active.length === 1) this.room.endRound(active[0]);
            else this.room.nextTurn();
        }
    }
    
    async distributeWinnings(winnerUsername) {
        const winner = this.room.pm.activePlayers.find(p => p.username === winnerUsername);
        if (winner) {
            winner.chips += this.prevRoundPot;
            await db.updateBalance(winner.username, winner.chips);
        }
    }
}
module.exports = BettingManager;