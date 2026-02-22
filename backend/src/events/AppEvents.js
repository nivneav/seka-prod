const EventEmitter = require('events');

// Singleton: o singură instanță pentru toată aplicația
class AppEventEmitter extends EventEmitter {}
const eventBus = new AppEventEmitter();

// Constante pentru a evita typo-uri ("magic strings")
const EVENTS = {
    GAME: {
        ROUND_ENDED: 'game.round_ended',
        PLAYER_BANKRUPT: 'game.player_bankrupt',
        JACKPOT_HIT: 'game.jackpot_hit'
    },
    USER: {
        LOGIN: 'user.login',
        LOGOUT: 'user.logout'
    }
};

module.exports = { eventBus, EVENTS };