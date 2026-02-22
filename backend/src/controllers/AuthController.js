const bcrypt = require('bcryptjs');
const db = require('../config/db');
const Logger = require('../utils/Logger');
const ApiResponse = require('../utils/ApiResponse');
const AuthValidator = require('../validators/AuthValidators');
const RewardsEngine = require('../engines/RewardsEngine');

class AuthController {

    /**
     * REGISTER
     */
    static async register(req, res) {
        // 1. Validare
        const val = AuthValidator.validate('register', req.body);
        if (!val.valid) {
            return res.status(400).json(ApiResponse.error(val.message, 400));
        }

        const { username, email, password } = val.value;

        try {
            // 2. Verificare duplicate
            const [existing] = await db.query(
                "SELECT id FROM users WHERE username = ? OR email = ?", 
                [username, email]
            );

            if (existing.length > 0) {
                return res.status(409).json(ApiResponse.error("Username-ul sau Email-ul este deja folosit.", 409));
            }

            // 3. Hash Parolă
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);

            // 4. Insert DB (Bonus start: 2000, Data bonus setată azi ca să nu ia dublu)
            const today = new Date().toISOString().split('T')[0];
            
            await db.query(
                "INSERT INTO users (username, email, password, chips, last_daily_claim) VALUES (?, ?, ?, 2000, ?)", 
                [username, email, hashedPassword, today]
            );

            // 5. Inițializare Redis pentru noul user
            await db.updateBalance(username, 2000);

            Logger.info(`New user registered: ${username}`);
            return res.status(201).json(ApiResponse.success(null, "Cont creat cu succes!"));

        } catch (err) {
            Logger.error("Register Error:", err);
            return res.status(500).json(ApiResponse.error("Eroare server la înregistrare."));
        }
    }

    /**
     * LOGIN
     */
    static async login(req, res) {
        // 1. Validare
        const val = AuthValidator.validate('login', req.body);
        if (!val.valid) {
            return res.status(400).json(ApiResponse.error(val.message, 400));
        }

        const { username, password } = val.value;

        try {
            // 2. Căutare User
            const [users] = await db.query("SELECT * FROM users WHERE username = ?", [username]);

            if (users.length === 0) {
                return res.status(401).json(ApiResponse.error("Username sau parolă incorectă.", 401));
            }

            const user = users[0];

            // 3. Verificare Parolă
            const isMatch = await bcrypt.compare(password, user.password);
            if (!isMatch) {
                return res.status(401).json(ApiResponse.error("Username sau parolă incorectă.", 401));
            }

            // 4. Procesare Bonus Zilnic (via Engine)
            const rewardResult = await RewardsEngine.processDailyLogin(user);
            
            // Calculăm chips-urile finale pentru a le trimite la frontend
            const finalChips = parseInt(user.chips) + rewardResult.amount;

            // 5. Construim răspunsul (fără parolă)
            const userData = {
                id: user.id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
                chips: finalChips,
                // Trimitem info despre bonus ca frontend-ul să arate animația
                bonusInfo: {
                    received: rewardResult.awarded,
                    amount: rewardResult.amount,
                    message: rewardResult.message
                }
            };

            Logger.info(`User logged in: ${username}`);
            return res.json(ApiResponse.success({ user: userData }, "Autentificare reușită!"));

        } catch (err) {
            Logger.error("Login Error:", err);
            return res.status(500).json(ApiResponse.error("Eroare server la autentificare."));
        }
    }
}

module.exports = AuthController;