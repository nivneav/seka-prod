const db = require('../../config/db');

class VotingManager {
    constructor(room) {
        this.room = room;
        this.voteMode = null; 
        this.eligiblePlayers = []; 
        this.svaraWinners = [];
        this.timer = null;
    }

    startVoting(mode, winners = []) {
        this.voteMode = mode;
        this.svaraWinners = winners;
        
        this.room.pm.activePlayers.forEach(p => p.voteStatus = null);

        if (mode === 'SAMOVAR') {
             this.eligiblePlayers = this.room.pm.activePlayers
                .filter(p => !p.isSpectator && p.chips >= this.room.betting.prevRoundPot / 2)
                .map(p => p.username);
             
             // Initiatorul (câștigătorul) e automat YES
             const initiator = this.room.pm.activePlayers.find(p => p.username === this.room.winnerOfLastRound);
             if(initiator) initiator.voteStatus = 'YES';

        } else if (mode === 'SVARA') {
            this.eligiblePlayers = this.room.pm.activePlayers.filter(p => !p.isSpectator).map(p => p.username);
            
            // Cei din Svara sunt automat YES
            winners.forEach(name => {
               const p = this.room.pm.activePlayers.find(pl => pl.username === name);
               if(p) p.voteStatus = 'YES';
            });
        }

        this.room.broadcastState();
        this.room.io.to(String(this.room.id)).emit('msg_system', `Votare ${mode} (10s)`);
        
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => this.finalizeVoting(), 10000);
        
        this.checkIfAllVoted();
    }

    processVote(player, vote) {
        if (!this.eligiblePlayers.includes(player.username)) return;
        player.voteStatus = vote;
        this.room.broadcastState();
        this.checkIfAllVoted();
    }

    checkIfAllVoted() {
        const eligibleObj = this.room.pm.activePlayers.filter(p => this.eligiblePlayers.includes(p.username));
        const allDone = eligibleObj.every(p => p.voteStatus !== null);
        if (allDone && eligibleObj.length > 0) this.finalizeVoting();
    }

    finalizeVoting() {
        if (this.timer) clearTimeout(this.timer);
        const yesVoters = this.room.pm.activePlayers.filter(p => p.voteStatus === 'YES' && this.eligiblePlayers.includes(p.username));

        // Dacă nu se formează masa
        if (yesVoters.length < 2) {
            if (this.voteMode === 'SVARA' && this.svaraWinners.length > 0) {
                // Split Pot
                const split = Math.floor(this.room.betting.prevRoundPot / this.svaraWinners.length);
                this.room.pm.activePlayers.forEach(p => { 
                    if (this.svaraWinners.includes(p.username)) { 
                        p.chips += split; 
                        db.updateBalance(p.username, p.chips); 
                    }
                });
            } else {
                // Return la câștigător (Samovar picat)
                this.room.betting.distributeWinnings(this.room.winnerOfLastRound);
            }
            this.room.betting.prevRoundPot = 0;
            this.room.startGame('NORMAL');
            return;
        }

        // Colectare taxe intrare
        let potAdded = 0;
        let confirmedPlayers = [];
        
        yesVoters.forEach(p => {
            const isFree = (this.voteMode === 'SVARA' && this.svaraWinners.includes(p.username)) || 
                           (this.voteMode === 'SAMOVAR' && p.username === this.room.winnerOfLastRound);
            
            if (isFree) {
                confirmedPlayers.push(p.username);
            } else {
                let cost = Math.ceil(this.room.betting.prevRoundPot / 2);
                if (p.chips >= cost) {
                    p.chips -= cost;
                    potAdded += cost;
                    confirmedPlayers.push(p.username);
                } else {
                    p.voteStatus = 'NO';
                }
            }
        });

        if (confirmedPlayers.length < 2) {
            this.room.betting.prevRoundPot += potAdded;
            this.room.startGame('NORMAL');
            return;
        }

        this.eligiblePlayers = confirmedPlayers;
        this.room.betting.prevRoundPot += potAdded;
        this.room.betting.pot = 0;
        this.room.startGame(this.voteMode);
    }
}
module.exports = VotingManager;