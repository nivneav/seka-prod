const mysql = require('mysql2');
const Logger = require('../utils/Logger');

// 1. Configurare Conexiune MySQL
const pool = mysql.createPool({
    host: process.env.DB_HOST || 'mysql',
    user: process.env.DB_USER || 'seka_user',
    password: process.env.DB_PASSWORD || 'seka_pass_secure',
    database: process.env.DB_NAME || 'seka_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// 2. Wrapper Promise (ca să poți folosi 'await')
const promisePool = pool.promise();

// 3. Obiectul DB exportat
const db = {
    // Funcția de bază pentru orice query SQL
    query: (sql, params) => {
        return promisePool.query(sql, params);
    },

    // Funcția pentru actualizarea banilor (folosită la win)
    updateBalance: async (username, amount) => {
        try {
            await promisePool.query(
                "UPDATE users SET chips = ? WHERE username = ?", 
                [amount, username]
            );
            return true;
        } catch (error) {
            console.error('Database Error (Update):', error.message);
            return false;
        }
    },

    // 👇 FUNCȚIA CARE LIPSEA ȘI CRĂPA SERVERUL 👇
    getBalance: async (username) => {
        try {
            const [rows] = await promisePool.query(
                "SELECT chips FROM users WHERE username = ?", 
                [username]
            );
            // Dacă userul există, returnăm chips. Altfel 0.
            return rows.length > 0 ? rows[0].chips : 0;
        } catch (error) {
            console.error('Database Error (GetBalance):', error.message);
            return 0; // Fallback de siguranță ca să nu crape jocul
        }
    },

    // 👇 FUNCȚIE DUMMY PENTRU PERSISTENȚĂ
    // (PlayerManager o apelează la ieșire, trebuie să existe chiar dacă nu face nimic complex)
    persistToDisk: async (username) => {
        return true; 
    }
};

module.exports = db;