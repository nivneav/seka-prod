class Logger {
    static formatMsg(level, msg, meta = {}) {
        const timestamp = new Date().toISOString();
        const metaStr = Object.keys(meta).length ? ` | Meta: ${JSON.stringify(meta)}` : '';
        return `[${timestamp}] [${level.toUpperCase()}] ${msg}${metaStr}`;
    }

    static info(msg, meta) {
        console.log(this.formatMsg('info', msg, meta));
    }

    static error(msg, error) {
        console.error(this.formatMsg('error', msg), error);
    }

    static warn(msg, meta) {
        console.warn(this.formatMsg('warn', msg, meta));
    }

    static debug(msg, meta) {
        // Logăm debug doar dacă nu suntem în producție
        if (process.env.NODE_ENV !== 'production') {
            console.debug(this.formatMsg('debug', msg, meta));
        }
    }
}

module.exports = Logger;