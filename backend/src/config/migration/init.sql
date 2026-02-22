-- 1. Inițializare Bază de Date
CREATE DATABASE IF NOT EXISTS seka_db;
USE seka_db;

-- Dezactivăm verificarea cheilor străine temporar pentru a putea șterge tabelele în orice ordine
SET FOREIGN_KEY_CHECKS = 0;

-- Curățăm tabelele vechi (pentru a evita conflicte la rebuild)
DROP TABLE IF EXISTS tournament_payouts;
DROP TABLE IF EXISTS tournament_players;
DROP TABLE IF EXISTS tournaments;
DROP TABLE IF EXISTS user_mission_status;
DROP TABLE IF EXISTS daily_missions;
DROP TABLE IF EXISTS daily_rewards;
DROP TABLE IF EXISTS user_stats;
DROP TABLE IF EXISTS transactions;
DROP TABLE IF EXISTS match_participants;
DROP TABLE IF EXISTS matches;
DROP TABLE IF EXISTS table_players;
DROP TABLE IF EXISTS game_tables;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

/* ============================================================
   2. USERS — Utilizatori
   ============================================================ */
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL, -- Stocăm parola (hash în producție)
    is_admin TINYINT(1) DEFAULT 0,
    
    chips BIGINT DEFAULT 10000,     -- Balanța de start
    avatar VARCHAR(255) DEFAULT NULL,
    
    -- Status: Dacă e null, e în lobby. Dacă are ID, e la o masă.
    current_table_id INT DEFAULT NULL,      
    
    last_daily_claim DATE DEFAULT NULL,
    login_streak INT DEFAULT 0,
    
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_username ON users(username);

/* ============================================================
   3. TOURNAMENTS — Structură Turnee (Pregătire)
   ============================================================ */
CREATE TABLE tournaments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    
    buy_in BIGINT NOT NULL,
    fee BIGINT DEFAULT 0,
    starting_chips INT DEFAULT 5000,
    
    min_players INT DEFAULT 4,
    max_players INT DEFAULT 1000,
    
    start_time TIMESTAMP NOT NULL,
    status ENUM('REGISTERING', 'RUNNING', 'FINISHED', 'CANCELED') DEFAULT 'REGISTERING',
    
    prize_pool BIGINT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tournament_payouts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tournament_id INT NOT NULL,
    rank_start INT NOT NULL,
    rank_end INT NOT NULL,
    percentage FLOAT NOT NULL,
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
);

CREATE TABLE tournament_players (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tournament_id INT NOT NULL,
    user_id INT NOT NULL,
    tournament_chips INT NOT NULL,
    status ENUM('ACTIVE', 'ELIMINATED', 'WINNER') DEFAULT 'ACTIVE',
    final_rank INT DEFAULT NULL,
    prize_won BIGINT DEFAULT 0,
    registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(tournament_id, user_id)
);

/* ============================================================
   4. GAME TABLES — Mesele de Joc (Lobby)
   ============================================================ */
CREATE TABLE game_tables (
    id INT AUTO_INCREMENT PRIMARY KEY,
    table_name VARCHAR(100) NOT NULL,
    owner_id INT DEFAULT NULL,              -- NULL dacă e masă de sistem

    stake INT NOT NULL,                     -- Miza (Blind-ul inițial)
    max_players INT DEFAULT 7,
    
    -- Tip joc: Classic, Turbo, Tournament
    game_mode ENUM('classic', 'turbo', 'tournament') DEFAULT 'classic',

    is_private TINYINT(1) DEFAULT 0,
    password VARCHAR(50) DEFAULT NULL,

    tournament_id INT DEFAULT NULL,         -- Dacă masa aparține unui turneu

    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
);

/* ============================================================
   5. MATCHES — Istoric Runde (Seka Logic)
   ============================================================ */
CREATE TABLE matches (
    id INT AUTO_INCREMENT PRIMARY KEY,
    table_id INT NOT NULL,
    
    winner_id INT DEFAULT NULL,             -- NULL dacă e Svară reportată
    total_pot BIGINT DEFAULT 0,
    
    -- Tipul victoriei: 
    -- NORMAL = Un câștigător
    -- SVARA_SPLIT = S-au împărțit banii
    -- SVARA_CARRY = Potul s-a reportat (nimeni nu a luat banii)
    -- SAMOVAR = Rundă specială Samovar
    win_type ENUM('NORMAL', 'SVARA_SPLIT', 'SVARA_CARRY', 'SAMOVAR') NOT NULL DEFAULT 'NORMAL',
    
    ended_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (table_id) REFERENCES game_tables(id) ON DELETE CASCADE,
    FOREIGN KEY (winner_id) REFERENCES users(id) ON DELETE SET NULL
);

/* ============================================================
   6. MATCH PARTICIPANTS — Detalii Scoruri (Svara)
   ============================================================ */
CREATE TABLE match_participants (
    id INT AUTO_INCREMENT PRIMARY KEY,
    match_id INT NOT NULL,
    user_id INT NOT NULL,
    
    score INT DEFAULT 0,            -- Scorul mâinii (ex: 33)
    is_winner TINYINT(1) DEFAULT 0, -- Dacă a fost unul dintre câștigători
    
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

/* ============================================================
   7. TRANSACTIONS — Balanță și Bani
   ============================================================ */
CREATE TABLE transactions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    table_id INT DEFAULT NULL,
    match_id INT DEFAULT NULL,
    
    amount BIGINT NOT NULL, -- Pozitiv (+) sau Negativ (-)
    
    type ENUM('BET', 'WIN', 'SVARA_SPLIT', 'DEPOSIT', 'WITHDRAW', 'TOURNAMENT_BUYIN', 'TOURNAMENT_PRIZE') NOT NULL,
    
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE SET NULL
);

/* ============================================================
   8. USER STATS — Statistici Profil
   ============================================================ */
CREATE TABLE user_stats (
    user_id INT PRIMARY KEY,
    
    games_played INT DEFAULT 0,
    games_won INT DEFAULT 0,
    svaras_played INT DEFAULT 0,
    
    biggest_pot_won BIGINT DEFAULT 0,
    total_winnings BIGINT DEFAULT 0,
    
    last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

/* ============================================================
   9. DAILY SYSTEM — Recompense
   ============================================================ */
CREATE TABLE daily_rewards (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    last_claim TIMESTAMP NULL,
    streak INT DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE daily_missions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    reward INT NOT NULL,
    is_active TINYINT(1) DEFAULT 1
);

CREATE TABLE user_mission_status (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    mission_id INT NOT NULL,
    progress INT DEFAULT 0,
    completed TINYINT(1) DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (mission_id) REFERENCES daily_missions(id) ON DELETE CASCADE
);

/* ============================================================
   10. SEED DATA — Date Inițiale (Pentru testare)
   ============================================================ */

-- 1. Useri de test (Parola este simplă pentru dev, hash-uită în producție)
INSERT INTO users (username, email, password, chips, avatar) VALUES 
('Admin', 'admin@seka.com', 'admin123', 1000000, 'admin_avatar'),
('PlayerOne', 'p1@test.com', '123456', 5000, 'avatar1'),
('SekaKing', 'king@test.com', '123456', 25000, 'avatar2');

-- 2. Mese Publice (System Tables)
INSERT INTO game_tables (table_name, stake, game_mode, max_players) VALUES 
('Beginners Luck', 100, 'classic', 7),
('Casual Friday', 500, 'classic', 7),
('Turbo High', 1000, 'turbo', 5),
('Shark Tank', 5000, 'classic', 7);

-- 3. Misiuni Zilnice
INSERT INTO daily_missions (name, reward) VALUES 
('Joacă 10 mâini', 500),
('Câștigă o Svară', 1000),
('Fă un Samovar', 2000);