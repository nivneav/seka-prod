const Deck = require('./Deck');
const SekaRules = require('./SekaRules');
const PlayerManager = require('./room_logic/PlayerManager');
const BettingManager = require('./room_logic/BettingManager');
const VotingManager = require('./room_logic/VotingManager');
const RewardsEngine = require('../engines/RewardsEngine'); 

class Room {
    constructor(id, name, stake, io, isPrivate = false) {
        this.id = id;
        this.name = name;
        this.baseStake = parseInt(stake) || 10;
        this.io = io;
        this.isPrivate = isPrivate;

        // --- MANAGERI ---
        this.pm = new PlayerManager(this);
        this.betting = new BettingManager(this);
        this.voting = new VotingManager(this);

        this.deck = new Deck();
        
        // --- STARE JOC ---
        this.gameState = 'WAITING';
        this.gameType = 'NORMAL'; // NORMAL, SVARA, SAMOVAR
        this.mode = 'classic'; 

        this.currentTurnIndex = 0;
        this.dealerUsername = null;
        this.winnerOfLastRound = null;
        this.currentTurnId = null;

        this.timers = { turn: null, start: null, decision: null };
    }

    // --- 1. PLAYERS (Delegăm către PlayerManager care are fix-ul pt scaune) ---
    async addPlayer(user, socketId) { 
        return await this.pm.addPlayer(user, socketId); 
    }
    
    removePlayer(socketId) { 
        this.pm.removePlayer(socketId); 
    }

    // --- 2. STATE (Trimitem totul la Frontend) ---
    getPublicState() {
        return {
            id: this.id,
            name: this.name,
            stake: this.baseStake,
            isPrivate: this.isPrivate,
            mode: this.mode,
            gameState: this.gameState,
            gameType: this.gameType,
            voteMode: (this.gameState === 'VOTING') ? this.voting.voteMode : null,
            pot: this.betting.pot + (this.betting.prevRoundPot || 0),
            dealer: this.dealerUsername,
            winner: this.winnerOfLastRound,
            // Mapăm jucătorii din manager (care are seatIndex corect)
            players: this.pm.activePlayers.map(p => ({
                username: p.username,
                chips: p.chips,
                seatIndex: p.seatIndex, // CRITIC: Asta vine din PlayerManager
                currentBet: p.currentBet,
                isFolded: p.isFolded,
                isSpectator: p.isSpectator,
                hasSeenCards: p.hasSeenCards,
                isOnline: p.isOnline,
                hasActed: p.hasActed,
                avatar: p.avatar || 'U',
                voteStatus: (this.gameState === 'VOTING') ? p.voteStatus : null,
                callAmount: (this.gameState === 'ACTIVE' && !p.isFolded) ? this.betting.calculateCallAmount(p) : 0
            })),
            currentTurn: (this.gameState === 'ACTIVE') ? this.getCurrentTurnUsername() : null,
            canShowdown: this.pm.activePlayers.filter(p => !p.isFolded && !p.isSpectator).length === 2
        };
    }

    getCurrentTurnUsername() {
        const active = this.pm.activePlayers;
        if (active[this.currentTurnIndex]) return active[this.currentTurnIndex].username;
        return null;
    }

    broadcastState() {
        this.io.to(String(this.id)).emit('game_state', this.getPublicState());
        this.io.emit('lobby_update_count', { roomId: this.id, count: this.pm.count });
    }

    // --- 3. LOGICA DE START ---
    checkStart() {
        if (this.gameState !== 'WAITING') return;
        
        const readyCount = this.pm.activePlayers.filter(p => p.isOnline && p.chips >= this.baseStake).length;
        
        if (readyCount >= 2 && !this.timers.start) {
            this.io.to(String(this.id)).emit('msg_system', 'Jocul începe în 3 secunde...');
            this.timers.start = setTimeout(() => { 
                this.startGame('NORMAL'); 
                this.timers.start = null; 
            }, 3000);
        }
    }

    resetToWaiting() {
        this.gameState = 'WAITING';
        this.betting.pot = 0; 
        this.betting.prevRoundPot = 0;
        this.clearAllTimers();
        this.broadcastState();
    }

    startGame(type = 'NORMAL') {
        this.clearAllTimers();
        this.gameState = 'ACTIVE';
        this.gameType = type;
        
        this.deck = new Deck();
        this.deck.shuffle();

        this.betting.resetForNewGame(type);

        const activeParams = this.pm.activePlayers;
        
        // Resetăm jucătorii
        activeParams.forEach(p => {
            p.hand = [];
            p.isFolded = false;
            p.hasSeenCards = false;
            p.hasActed = false;
            p.currentBet = 0;
            p.voteStatus = null;
            p.serverScore = 0;

            // Blind-uri și Spectatori
            if (p.isOnline && p.chips >= this.baseStake) {
                if (type === 'NORMAL') {
                    p.isSpectator = false;
                    this.betting.processBet(p, this.baseStake);
                } else {
                    // La Svara intră doar cei eligibili
                    p.isSpectator = !this.voting.eligiblePlayers.includes(p.username);
                }
            } else {
                p.isSpectator = true;
            }
        });

        const activeInGame = activeParams.filter(p => !p.isSpectator);
        if (activeInGame.length < 2) { this.resetToWaiting(); return; }

        // Dealer Logic
        let dIdx = activeInGame.findIndex(p => p.username === this.dealerUsername);
        if (dIdx === -1) dIdx = 0;
        this.dealerUsername = activeInGame[(dIdx + 1) % activeInGame.length].username;
        
        // Primul la mutare
        const firstTurnPlayer = activeInGame[(dIdx + 2) % activeInGame.length];
        this.currentTurnIndex = activeParams.indexOf(firstTurnPlayer);

        // Împărțire Cărți
        for (let r = 0; r < 3; r++) {
            activeInGame.forEach(p => {
                const cards = this.deck.deal(1);
                if(cards && cards.length > 0) p.hand.push(cards[0]);
            });
        }
        activeInGame.forEach(p => p.serverScore = SekaRules.calculateScore(p.hand));

        // Animație și Start Tură
        this.io.to(String(this.id)).emit('animate_deal', { dealer: this.dealerUsername });
        const delay = 1000 + (activeInGame.length * 600);
        setTimeout(() => { this.startTurnTimer(); this.broadcastState(); }, delay);
    }

    nextTurn() {
        const allPlayers = this.pm.activePlayers;
        let loop = 0;
        do {
            this.currentTurnIndex = (this.currentTurnIndex + 1) % allPlayers.length;
            loop++;
        } while (
            (allPlayers[this.currentTurnIndex].isFolded || 
             allPlayers[this.currentTurnIndex].isSpectator || 
             !allPlayers[this.currentTurnIndex].isOnline) && 
            loop < allPlayers.length
        );
        this.startTurnTimer();
        this.broadcastState();
    }

    // --- 4. ACTION HANDLER (CREIERUL JOCULUI) ---
    handleAction(socketId, action, data) {
        const p = this.pm.activePlayers.find(pl => pl.socketId === socketId);
        if (!p) return;

        // Leave
        if (action === 'LEAVE') { 
            this.removePlayer(socketId); 
            this.io.to(socketId).emit('left_room_success'); 
            return; 
        }

        // See Cards
        if (action === 'SEE_CARDS') {
            if (!p.isFolded && !p.isSpectator && !p.hasSeenCards) {
                p.hasSeenCards = true;
                this.io.to(socketId).emit('your_cards', p.hand);
                this.broadcastState();
            }
            return;
        }

        // Voting (Svara/Samovar)
        if (this.gameState === 'VOTING' && action === 'VOTE') { 
            this.voting.processVote(p, data.vote); 
            return; 
        }

        // Winner Decision (Flex / Init Samovar)
        if (this.gameState === 'WINNER_DECISION' && p.username === this.winnerOfLastRound) {
            if (action === 'FLEX') {
                this.io.to(String(this.id)).emit('showdown_reveal', { username: p.username, hand: p.hand, score: p.serverScore });
                this.clearAllTimers();
                setTimeout(() => this.startGame('NORMAL'), 5000);
            } else if (action === 'INIT_SAMOVAR') {
                this.clearAllTimers();
                this.voting.startVoting('SAMOVAR');
            }
            return;
        }

        // Game Actions (Bet, Fold, Showdown, Open Prev)
        const activeList = this.pm.activePlayers;
        if (this.gameState !== 'ACTIVE' || activeList[this.currentTurnIndex] !== p) return;

        this.clearTurnTimer();

        if (action === 'FOLD') { 
            this.betting.handleFold(p); 
        } 
        else if (action === 'BET') {
            const res = this.betting.processBet(p, parseInt(data.amount) || 0);
            if (res.success) this.nextTurn();
            else { 
                this.io.to(p.socketId).emit('msg_error', res.msg); 
                this.startTurnTimer(); 
            }
        }
        else if (action === 'SHOWDOWN') {
            const cost = this.betting.calculateCallAmount(p);
            if (p.chips < cost) {
                 this.io.to(p.socketId).emit('msg_error', 'Fără bani pt Showdown!'); 
                 this.startTurnTimer(); 
                 return; 
            }
            if (cost > 0) this.betting.processBet(p, cost); 
            this.triggerShowdown();
        }
        else if (action === 'OPEN_PREVIOUS') {
             this.handleOpenPrevious(p);
        }
    }

    // --- 5. LOGICA AVANSATĂ ---

    handleOpenPrevious(c) {
        const p = this.pm.getPreviousActivePlayer(c);
        if (!p || !p.hasSeenCards) { 
            this.io.to(c.socketId).emit('msg_error', 'Nu poți vedea cărțile!'); 
            this.startTurnTimer(); 
            return; 
        }
        const cost = this.betting.calculateCallAmount(c);
        if (c.chips < cost) { 
            this.io.to(c.socketId).emit('msg_error', 'Fonduri insuficiente'); 
            this.startTurnTimer(); 
            return; 
        }

        this.betting.processBet(c, cost);

        this.io.to(c.socketId).emit('reveal_single_hand', { username: p.username, hand: p.hand });
        setTimeout(() => {
            if (this.gameState !== 'ACTIVE') return;
            // Cine are scor mai mic face fold automat
            if (c.serverScore > p.serverScore) this.betting.handleFold(p, true);
            else this.betting.handleFold(c);
        }, 2500);
    }

    triggerShowdown() {
        this.gameState = 'SHOWDOWN';
        this.broadcastState();
        
        // Arătăm cărțile la toată lumea
        const active = this.pm.activePlayers.filter(p => !p.isFolded && !p.isSpectator);
        active.forEach(p => {
             this.io.to(String(this.id)).emit('showdown_reveal', { username: p.username, hand: p.hand, score: p.serverScore });
        });

        // Calcul câștigători
        let max = -1, winners = [];
        active.forEach(p => {
            if (p.serverScore > max) { max = p.serverScore; winners = [p]; }
            else if (p.serverScore === max) winners.push(p);
        });

        setTimeout(() => {
            if (winners.length > 1) {
                // SVARA!
                this.io.to(String(this.id)).emit('msg_system', 'SVARA! Pot-ul se reportează.');
                this.betting.prevRoundPot = this.betting.pot;
                this.betting.pot = 0;
                this.voting.startVoting('SVARA', winners.map(w => w.username));
            } else {
                // Câștigător unic
                this.endRound(winners[0]);
            }
        }, 4000);
    }

    endRound(w) {
        this.winnerOfLastRound = w.username;
        this.dealerUsername = w.username;
        this.gameState = 'WINNER_DECISION';
        
        const totalPot = this.betting.pot + (this.betting.prevRoundPot || 0);
        this.betting.prevRoundPot = totalPot;
        this.betting.pot = 0;

        this.io.to(String(this.id)).emit('round_winner', { winner: w.username, amount: totalPot });
        this.broadcastState();

        // Misiuni & Logging
        RewardsEngine.logHandHistory(this.id, w, totalPot);
        if (w.id) {
             RewardsEngine.checkMissionProgress(w.id, 'WIN_HAND', 1);
             RewardsEngine.checkMissionProgress(w.id, 'WIN_BIG_POT', totalPot);
        }

        // Timer decizie (Flex/Samovar)
        this.timers.decision = setTimeout(() => {
            if (this.gameState === 'WINNER_DECISION') {
                this.betting.distributeWinnings(w.username);
                this.betting.prevRoundPot = 0;
                this.startGame('NORMAL');
            }
        }, 8000);
    }

    // --- TIMERS ---
    startTurnTimer() {
        this.clearTurnTimer();
        const active = this.pm.activePlayers;
        const c = active[this.currentTurnIndex];
        if (!c) return;
        
        const turnId = Date.now();
        this.currentTurnId = turnId;
        this.timers.turn = setTimeout(() => {
            if (this.currentTurnId !== turnId) return;
            this.betting.handleFold(c, true); // Auto-fold la timeout
        }, 15000);
    }

    clearTurnTimer() { if (this.timers.turn) clearTimeout(this.timers.turn); this.currentTurnId = null; }
    
    clearAllTimers() {
        if(this.timers.turn) clearTimeout(this.timers.turn);
        if(this.timers.vote) clearTimeout(this.timers.vote);
        if(this.timers.decision) clearTimeout(this.timers.decision);
        if(this.timers.start) clearTimeout(this.timers.start);
        if(this.voting.timer) clearTimeout(this.voting.timer);
    }
}

module.exports = Room;