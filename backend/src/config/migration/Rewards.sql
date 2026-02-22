-- 1. Istoricul Mâinilor (Pentru Admini / Statistici)
CREATE TABLE IF NOT EXISTS game_history (
    id INT AUTO_INCREMENT PRIMARY KEY,
    room_id VARCHAR(50),
    winner_id INT,
    winner_username VARCHAR(50),
    win_amount INT,
    hand_json JSON, -- Stocăm cărțile ca JSON (ex: [{"rank":"A","suit":"heart"},...])
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Definiția Misiunilor (Configurabile de Admin)
CREATE TABLE IF NOT EXISTS daily_missions_def (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(100),       -- Ex: "Câștigă 3 mâini"
    action_type VARCHAR(50),  -- Ex: 'WIN_HAND', 'PLAY_HAND', 'WIN_BIG_POT'
    target_value INT,         -- Ex: 3 (mâini), 10000 (chips)
    reward_chips INT,         -- Ex: 500
    is_active BOOLEAN DEFAULT TRUE
);

-- 3. Progresul Userilor la Misiuni
CREATE TABLE IF NOT EXISTS user_missions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    mission_id INT,
    current_progress INT DEFAULT 0,
    is_completed BOOLEAN DEFAULT FALSE,
    date_assigned DATE, -- Misiunile se resetează zilnic
    FOREIGN KEY (mission_id) REFERENCES daily_missions_def(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

-- Insert Demo Misiuni
INSERT INTO daily_missions_def (title, action_type, target_value, reward_chips) VALUES 
('Câștigătorul Zilei: Câștigă 5 mâini', 'WIN_HAND', 5, 1000),
('High Roller: Câștigă un pot de 5000+', 'WIN_BIG_POT', 5000, 2500);