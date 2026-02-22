const db = require('../config/db');
const Logger = require('../utils/Logger');

class RewardsEngine {
    
    /**
     * Procesează Bonusul Zilnic la Login
     */
    static async processDailyLogin(user) {
        const today = new Date().toISOString().split('T')[0];
        let lastClaim = null;

        if (user.last_daily_claim) {
            lastClaim = (typeof user.last_daily_claim === 'string') 
                ? user.last_daily_claim.split('T')[0] 
                : user.last_daily_claim.toISOString().split('T')[0];
        }

        if (lastClaim === today) {
            return { awarded: false, amount: 0, message: "Bonus deja revendicat azi." };
        }

        const bonusAmount = 1000; 

        try {
            await db.query(
                'UPDATE users SET chips = chips + ?, last_daily_claim = ? WHERE id = ?', 
                [bonusAmount, today, user.id]
            );
            await db.updateBalance(user.username, parseInt(user.chips) + bonusAmount);
            
            Logger.info(`🎁 Daily Bonus awarded to ${user.username}: ${bonusAmount}`);
            return { awarded: true, amount: bonusAmount, message: "Bonus Zilnic Colectat!" };

        } catch (err) {
            Logger.error(`Failed to award daily bonus to ${user.username}`, err);
            return { awarded: false, amount: 0, message: "Eroare server bonus." };
        }
    }

    /**
     * Salvează Istoricul Mâinii în DB
     */
    static async logHandHistory(roomId, winner, amount) {
        try {
            const handJson = JSON.stringify(winner.hand);
            await db.query(
                "INSERT INTO game_history (room_id, winner_id, winner_username, win_amount, hand_json) VALUES (?, ?, ?, ?, ?)",
                [roomId, winner.id, winner.username, amount, handJson]
            );
        } catch (e) {
            Logger.error("Failed to log hand history", e);
        }
    }

    /**
     * Verifică Progresul Misiunilor
     * actionType: 'WIN_HAND', 'WIN_BIG_POT', etc.
     */
    static async checkMissionProgress(userId, actionType, value = 1) {
        const today = new Date().toISOString().split('T')[0];

        try {
            // A. Asigurăm că userul are misiuni pe azi
            await this.assignDailyMissions(userId, today);

            // B. Căutăm misiuni active pentru această acțiune
            const [missions] = await db.query(`
                SELECT um.id, um.current_progress, um.is_completed, dm.target_value, dm.reward_chips, dm.title
                FROM user_missions um
                JOIN daily_missions_def dm ON um.mission_id = dm.id
                WHERE um.user_id = ? AND um.date_assigned = ? AND um.is_completed = 0 AND dm.action_type = ?
            `, [userId, today, actionType]);

            // C. Actualizăm progresul
            for (let mission of missions) {
                let newProgress = mission.current_progress;

                if (actionType === 'WIN_BIG_POT') {
                    if (value >= mission.target_value) newProgress = mission.target_value; 
                } else {
                    newProgress += value;
                }

                if (newProgress >= mission.target_value && !mission.is_completed) {
                    // 1. Completă! Dăm banii
                    await db.query('UPDATE users SET chips = chips + ? WHERE id = ?', [mission.reward_chips, userId]);
                    
                    // 2. Sync Redis
                    const [u] = await db.query('SELECT username, chips FROM users WHERE id = ?', [userId]);
                    if(u[0]) await db.updateBalance(u[0].username, u[0].chips);

                    // 3. Marcăm complet
                    await db.query('UPDATE user_missions SET current_progress = ?, is_completed = 1 WHERE id = ?', [newProgress, mission.id]);
                    
                    Logger.info(`🎯 Mission Complete for user ${userId}: ${mission.title}`);
                } else {
                    // Update progres parțial
                    await db.query('UPDATE user_missions SET current_progress = ? WHERE id = ?', [newProgress, mission.id]);
                }
            }
        } catch (e) {
            Logger.error(`Mission check failed for user ${userId}`, e);
        }
    }

    static async assignDailyMissions(userId, today) {
        const [exists] = await db.query('SELECT id FROM user_missions WHERE user_id = ? AND date_assigned = ? LIMIT 1', [userId, today]);
        if (exists.length > 0) return;

        const [defs] = await db.query('SELECT id FROM daily_missions_def WHERE is_active = 1');
        for (let def of defs) {
            await db.query(
                'INSERT INTO user_missions (user_id, mission_id, date_assigned) VALUES (?, ?, ?)',
                [userId, def.id, today]
            );
        }
    }
}

module.exports = RewardsEngine;