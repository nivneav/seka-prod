console.log("🚀 AION SEKA: CLIENT STARTUP");
// URL-ul tău de backend (Nginx-ul de pe Hetzner)
const BACKEND_URL = "https://socket.playseka.com"; 

const socket = io(BACKEND_URL, { 
    transports: ['websocket', 'polling'], 
    path: '/socket.io' 
});

// --- STATE GLOBAL ---
let appState = {
    myUsername: null, 
    myUserId: null,
    myAvatar: null,
    roomId: null,
    game: { players: [], gameState: 'WAITING', pot: 0, currentTurn: null, dealer: null, winner: null, voteMode: null, canShowdown: false },
    myCards: [], 
    revealedHands: {}, 
    ui: { isAnimatingDeal: false, areMyCardsFlipped: false, selectedRaise: 100 }
};

let lastPlayerState = {}; 
let isFirstStateUpdate = true;

function initSession() {
    let storedUser = sessionStorage.getItem('seka_user');
    let storedRoom = sessionStorage.getItem('current_room_id');

    if (!storedUser || storedUser === "undefined") {
        const guestUser = { id: Math.floor(Math.random()*100000), username: "Guest_" + Math.floor(Math.random()*1000), chips: 10000, avatar: 'G' };
        storedUser = JSON.stringify(guestUser);
        sessionStorage.setItem('seka_user', storedUser);
    }
    if (!storedRoom) {
        storedRoom = "1";
        sessionStorage.setItem('current_room_id', "1");
    }

    try {
        const u = JSON.parse(storedUser);
        appState.myUsername = u.username;
        appState.myUserId = u.id;
        appState.myAvatar = u.avatar || 'U';
        appState.roomId = storedRoom;
        console.log(`✅ Logat ca: ${appState.myUsername}`);
        connectSocket();
    } catch (e) {
        console.error("Session Error", e);
    }
}

const seatsContainer = document.getElementById('seats-container');
seatsContainer.innerHTML = ''; 
for(let i=0; i<7; i++) seatsContainer.insertAdjacentHTML('beforeend', createSeatHTML(i));

function connectSocket() {
    socket.on('connect', () => { 
        console.log("🟢 Socket Connected!");
        socket.emit('join_room', { 
            roomId: appState.roomId, 
            username: appState.myUsername,
            userId: appState.myUserId, 
            avatar: appState.myAvatar,
            chips: 10000 
        }); 
    });
}

// --- EVENT HANDLERS ---

socket.on('game_state', (data) => {
    if (appState.game && appState.game.players) {
        data.players.forEach(p => {
            const idx = getVisualIndex(p.username);
            
            // Detectare Actiuni (Bet/Fold)
            if (!isFirstStateUpdate && lastPlayerState[p.username]) {
                const prev = lastPlayerState[p.username];
                const isBlind = !p.hasSeenCards;
                const prefix = isBlind ? "BLIND " : "";

                if (p.currentBet > prev.currentBet) {
                    const currentMaxBet = Math.max(...data.players.map(pl => pl.currentBet));
                    let actionText = "";
                    let actionType = "call"; // default albastru

                    if (p.currentBet === currentMaxBet && prev.currentBet === 0) {
                        actionText = prefix + "BET " + p.currentBet;
                        actionType = "raise"; // verde
                    } else if (p.currentBet > prev.currentBet && p.currentBet === currentMaxBet) {
                        actionText = prefix + "CALL";
                    } else {
                        actionText = prefix + "RAISE " + p.currentBet;
                        actionType = "raise";
                    }

                    showGameAction(idx, actionText, actionType);
                    animateChip(idx);
                }

                if (p.isFolded && !prev.isFolded) {
                    showGameAction(idx, "FOLD", "fold");
                    muckCardsAnimation(idx);
                }
                
                // Check
                if (prev.isTurn && data.currentTurn !== p.username && p.currentBet === 0 && prev.currentBet === 0 && !p.isFolded) {
                    showGameAction(idx, "CHECK", "call");
                }
            }

            lastPlayerState[p.username] = {
                currentBet: p.currentBet,
                isFolded: p.isFolded,
                isTurn: (data.currentTurn === p.username)
            };
        });
    }

    isFirstStateUpdate = false;

    if (appState.game.gameState !== 'WAITING' && data.gameState === 'WAITING') {
        resetBoardState();
        lastPlayerState = {};
    }

    appState.game = data; 
    renderBoard();     
    updateControls();   
    handleVotingUI();   
});

socket.on('your_cards', (cards) => { 
    appState.myCards = cards || []; 
    if(!appState.ui.isAnimatingDeal) renderBoard(); 
});

socket.on('showdown_reveal', (data) => {
    appState.revealedHands[data.username] = data.hand; 
    renderBoard(); 
});

socket.on('reveal_single_hand', (data) => {
    appState.revealedHands[data.username] = data.hand; 
    renderBoard();
    setTimeout(() => { 
        if(appState.game.gameState === 'ACTIVE') { 
            delete appState.revealedHands[data.username]; 
            renderBoard(); 
        } 
    }, 3000);
});

socket.on('animate_deal', async (data) => {
    appState.ui.isAnimatingDeal = true; 
    resetBoardState();
    await dealSequenceAnimation(data.dealer); 
    appState.ui.isAnimatingDeal = false; 
    renderBoard();
});

socket.on('round_winner', (data) => { 
    const idx = getVisualIndex(data.winner); 
    triggerWinEffects(idx); 
    showGameAction(idx, `WIN ${data.amount}`, 'win'); 
});

// --- HELPER LOGIC ---
function getVisualIndex(uname) {
    if (!uname || !appState.game.players.length) return -1;
    const targetPlayer = appState.game.players.find(p => p.username === uname);
    if (!targetPlayer) return -1;
    const heroPlayer = appState.game.players.find(p => p.username === appState.myUsername);
    const targetSeatIndex = targetPlayer.seatIndex; 
    const heroSeatIndex = heroPlayer ? heroPlayer.seatIndex : 0; 
    return (targetSeatIndex - heroSeatIndex + 7) % 7;
}

// --- RENDER ---
function renderBoard() {
    document.getElementById('pot-amount').innerText = appState.game.pot;
    let statusText = appState.game.gameState;
    if(appState.game.gameState === 'VOTING') statusText = `VOTE: ${appState.game.voteMode}`;
    if(appState.game.gameState === 'SHOWDOWN') statusText = "SHOWDOWN!";
    
    // Safety check for element
    const statusEl = document.getElementById('game-status-text');
    if(statusEl) statusEl.innerText = statusText;

    const activeUsers = appState.game.players.map(p => p.username);
    
    document.querySelectorAll('.seat').forEach(seat => { 
        if (seat.dataset.username && !activeUsers.includes(seat.dataset.username)) {
            resetSeatToEmpty(seat); 
        }
    });

    appState.game.players.forEach(p => {
        const idx = getVisualIndex(p.username);
        const seat = document.querySelector(`.seat[data-pos="${idx}"]`);
        if(seat) updateSeatUI(seat, p);
    });
}

function updateSeatUI(seat, p) {
    seat.classList.remove('empty-seat'); 
    seat.dataset.username = p.username;
    
    seat.classList.toggle('hero-seat', p.username === appState.myUsername);
    seat.classList.toggle('folded', p.isFolded);
    seat.classList.toggle('is-dealer', appState.game.dealer === p.username);
    seat.classList.toggle('spectator', p.isSpectator);

    if (appState.game.currentTurn === p.username && appState.game.gameState === 'ACTIVE' && seat.dataset.timerRunning !== 'true') { 
        seat.classList.add('active'); 
        startVisualTimer(seat); 
    } else if (appState.game.currentTurn !== p.username) { 
        seat.classList.remove('active'); 
        stopVisualTimer(seat); 
    }

    seat.querySelector('.p-name').innerText = p.username;
    seat.querySelector('.p-money').innerHTML = `<div class="currency-chip"></div>${p.chips}`;
    
    const img = seat.querySelector('.avatar-img');
    if (!img.src || !img.src.includes(p.username)) { 
        img.src = `https://api.dicebear.com/7.x/adventurer/svg?seed=${p.username}`; 
        img.style.display = 'block'; 
        seat.querySelector('.player-info').style.display = 'flex'; 
    }

    // Bet Pill Logic
    const betPill = seat.querySelector('.bet-pill');
    if (appState.game.gameState === 'VOTING' && p.voteStatus) {
        betPill.style.opacity = '1'; 
        seat.querySelector('.bet-val').innerText = p.voteStatus;
        betPill.style.background = p.voteStatus === 'YES' ? '#10b981' : '#ef4444';
    } else if (p.currentBet > 0) {
        seat.classList.add('has-bet'); 
        seat.querySelector('.bet-val').innerText = p.currentBet;
        betPill.style.opacity = '1'; 
        betPill.style.background = ''; // Default style from CSS
    } else { 
        seat.classList.remove('has-bet'); 
        betPill.style.opacity = '0'; 
    }

    if (p.hasSeenCards) { 
        seat.classList.add('seen-status'); 
        seat.querySelector('.eye-hud').innerHTML = `<svg viewBox="0 0 24 24" style="fill:#3b82f6"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>`; 
    } else { 
        seat.classList.remove('seen-status'); 
        seat.querySelector('.eye-hud').innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.82l2.92 2.92C21.04 15.33 22 13.77 22 12c0-5-7-9-10-9-1.25 0-2.43.25-3.53.7l3.08 3.08C11.17 7.05 11.58 7 12 7zM2 4.27l2.28 2.28.46.46C3.08 8.3 1.65 10.03 1 12c0 5 7 9 10 9 1.55 0 2.98-.36 4.23-.96l.45.45L19.73 22 21 20.73 3.27 3 2 4.27z"/></svg>`; 
    }

    if (appState.game.gameState === 'WINNER_DECISION' && appState.game.winner === p.username) {
        seat.classList.add('winner');
    } else {
        seat.classList.remove('winner');
    }

    if (!appState.ui.isAnimatingDeal) {
        const handDiv = seat.querySelector('.hand-cards');
        const shouldShow = (!p.isFolded && !p.isSpectator && appState.game.gameState !== 'WAITING');

        if (shouldShow) {
            let cardsToRender = [{},{},{}];
            let hasRealData = false;
            
            if (appState.revealedHands[p.username]) { 
                cardsToRender = appState.revealedHands[p.username]; hasRealData = true; 
            } else if (p.username === appState.myUsername && appState.myCards.length > 0) { 
                cardsToRender = appState.myCards; if (cardsToRender[0].rank) hasRealData = true; 
            }

            const isLocalPeek = (p.username === appState.myUsername && appState.ui.areMyCardsFlipped);
            const shouldBeRevealed = hasRealData && (isLocalPeek || appState.revealedHands[p.username]);

            if (handDiv.children.length === 0 || (hasRealData && handDiv.dataset.hasData !== 'true')) {
                handDiv.innerHTML = generateCardsHTML(cardsToRender, p.username);
                handDiv.dataset.hasData = hasRealData ? 'true' : 'false';
                setTimeout(() => Array.from(handDiv.children).forEach(c => c.classList.add('dealt')), 10);
            }

            if (shouldBeRevealed) {
                handDiv.classList.add('revealed');
                Array.from(handDiv.children).forEach(c => c.classList.add('flipped'));
            } else {
                handDiv.classList.remove('revealed');
                Array.from(handDiv.children).forEach(c => c.classList.remove('flipped'));
            }
        } else {
            if(handDiv.children.length > 0) { handDiv.innerHTML = ''; delete handDiv.dataset.hasData; }
        }
    }
}

function generateCardsHTML(cards, ownerName) {
    const suits = {'heart':'♥','diamond':'♦','club':'♣','spade':'♠'};
    return cards.map((c, i) => {
        const rot = i===0 ? -12 : i===1 ? 0 : 12; const y = i===1 ? -6 : 0;
        const rank = c.rank || ''; const suit = suits[c.suit] || ''; const isRed = ['heart','diamond'].includes(c.suit)?'red':'';
        const dRank = c.isJoker ? '7' : rank;
        const isMe = ownerName === appState.myUsername;
        return `<div class="card" onclick="${isMe ? 'handleMyCardClick(this)' : 'handleOpponentCardClick(this)'}" data-base-rot="${rot}" data-base-y="${y}" style="transform: rotate(${rot}deg) translateY(${y}px) rotateY(0deg)">
            <div class="card-face card-back"></div>
            <div class="card-face card-front ${isRed}">${dRank}<span>${suit}</span></div>
        </div>`;
    }).join('');
}

window.handleMyCardClick = (el) => {
    appState.ui.areMyCardsFlipped = !appState.ui.areMyCardsFlipped;
    const me = appState.game.players.find(p => p.username === appState.myUsername);
    if (appState.ui.areMyCardsFlipped && me && !me.hasSeenCards) {
        socket.emit('player_action', { roomId: appState.roomId, action: 'SEE_CARDS' });
    }
    const idx = getVisualIndex(appState.myUsername);
    const seat = document.querySelector(`.seat[data-pos="${idx}"]`);
    if(seat) updateSeatUI(seat, me);
}

window.handleOpponentCardClick = (el) => { 
    const seat = el.closest('.seat'); 
    window.handleAvatarClick(seat.dataset.pos); 
}

// --- ANIMATIONS ---

async function dealSequenceAnimation(dealerName) {
    const dealerIdx = getVisualIndex(dealerName); 
    let startX = window.innerWidth/2, startY = window.innerHeight/2;
    const s = document.querySelector(`.seat[data-pos="${dealerIdx}"]`); 
    if(s) { 
        const r = s.querySelector('.avatar-container').getBoundingClientRect(); 
        startX=r.left+r.width/2; startY=r.top+r.height/2; 
    }
    const targets = []; 
    appState.game.players.forEach(p => { 
        if(!p.isSpectator && !p.isFolded) targets.push(getVisualIndex(p.username)); 
    });
    
    for(let r=0; r<3; r++) { 
        for(let t of targets) { 
            createFlyer(startX, startY, t, r); 
            await new Promise(res=>setTimeout(res,80)); 
        } 
    }
    await new Promise(res=>setTimeout(res,600));
}

function createFlyer(sx, sy, tIdx, cIdx) {
    const ts = document.querySelector(`.seat[data-pos="${tIdx}"]`); if(!ts) return;
    const handContainer = ts.querySelector('.hand-cards');
    const tr = handContainer.getBoundingClientRect();
    const dx = tr.left + (tr.width/2) - 20 + (cIdx-1)*15; 
    const dy = tr.top;
    
    const f = document.createElement('div'); 
    f.className = 'thrown-card'; 
    f.style.width = '40px'; f.style.height = '58px';
    f.innerHTML = '<div class="card-face card-back"></div>';
    f.style.left = sx+'px'; f.style.top = sy+'px'; 
    document.body.appendChild(f);
    
    f.animate([
        { transform: 'scale(0.5) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx-sx}px, ${dy-sy}px) rotate(${(cIdx-1)*12}deg) scale(1)`, opacity: 1 }
    ], { duration: 500, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' }).onfinish = () => f.remove();
}

function animateChip(idx) {
    const seat = document.querySelector(`.seat[data-pos="${idx}"]`); if (!seat) return;
    const avatar = seat.querySelector('.avatar-container'); 
    const potElement = document.getElementById('center-pot-area');
    if (!avatar || !potElement) return;

    const startRect = avatar.getBoundingClientRect(); 
    const endRect = potElement.getBoundingClientRect();
    
    const chip = document.createElement('div'); 
    chip.className = 'flying-chip';
    
    const startX = startRect.left + startRect.width/2 - 12;
    const startY = startRect.top + startRect.height/2 - 12;

    chip.style.left = startX + 'px'; chip.style.top = startY + 'px';
    document.body.appendChild(chip);
    
    const rnd = (Math.random()-0.5)*20;
    const deltaX = (endRect.left + endRect.width/2 - 12 + rnd) - startX;
    const deltaY = (endRect.top + endRect.height/2 - 12 + rnd) - startY;
    
    chip.animate([
        { transform: 'translate(0,0) rotate(0deg) scale(1)' }, 
        { transform: `translate(${deltaX}px, ${deltaY}px) rotate(720deg) scale(0.8)` }
    ], { duration: 600, easing: 'cubic-bezier(0.25, 1, 0.5, 1)', fill: 'forwards' }).onfinish = () => chip.remove();
}

function muckCardsAnimation(idx) {
    const seat = document.querySelector(`.seat[data-pos="${idx}"]`); if (!seat) return;
    const rect = seat.getBoundingClientRect();
    for(let i=0; i<3; i++) {
        const c = document.createElement('div'); c.className='thrown-card';
        c.innerHTML='<div class="card-face card-back" style="width:100%;height:100%"></div>';
        c.style.left=(rect.left+30)+'px'; c.style.top=(rect.top+100)+'px';
        document.body.appendChild(c);
        c.animate([{transform:'scale(1)', opacity:1}, {transform:`translate(${Math.random()*100-50}px, -150px) rotate(${Math.random()*360}deg) scale(0.5)`, opacity:0}], {duration:600, fill:'forwards'}).onfinish=()=>c.remove();
    }
}

function triggerWinEffects(idx) { const seat=document.querySelector(`.seat[data-pos="${idx}"]`); if(seat) seat.classList.add('winner'); }

function showGameAction(idx, text, type) { 
    const seat = document.querySelector(`.seat[data-pos="${idx}"]`); 
    if(seat) { 
        const el=document.createElement('div'); 
        el.className=`action-text ${type}`; 
        el.innerText=text; 
        seat.appendChild(el); 
        setTimeout(()=>el.remove(), 2000); 
    } 
}

// --- CONTROLS UPDATE ---
function updateControls() {
    const me = appState.game.players.find(p => p.username === appState.myUsername); 
    if (!me) return;
    const isMyTurn = (appState.game.currentTurn === appState.myUsername && appState.game.gameState === 'ACTIVE');
    const isBlind = !me.hasSeenCards;

    const btns = ['btn-call','btn-raise','btn-showdown'].map(id=>document.getElementById(id));
    btns.forEach(b => b.disabled = !isMyTurn);
    
    // ALLOW FOLD ANYTIME (As requested)
    document.getElementById('btn-fold').disabled = false; 
    document.getElementById('btn-showdown').style.display='none';

    if (appState.game.gameState === 'WINNER_DECISION' && appState.game.winner === appState.myUsername) {
        document.getElementById('btn-fold').style.display='none';
        const bC=document.getElementById('btn-call'); bC.innerHTML="FLEX"; bC.onclick=()=>window.doAction('FLEX'); bC.disabled=false;
        const bR=document.getElementById('btn-raise'); bR.innerHTML="SAMOVAR"; bR.onclick=()=>window.doAction('INIT_SAMOVAR'); bR.disabled=false;
    } else {
        document.getElementById('btn-fold').style.display='flex';
        const bC=document.getElementById('btn-call'); bC.onclick=()=>window.doAction('CALL');
        bC.innerHTML = me.callAmount > 0 ? `<span>${isBlind ? "BLIND CALL" : "CALL"}</span><span style="font-size:10px;">$${me.callAmount}</span>` : `<span>CHECK</span>`;
        
        const bR=document.getElementById('btn-raise'); bR.onclick=()=>window.doAction('RAISE');
        bR.innerHTML = isBlind ? "BLIND RAISE" : "RAISE";

        if (isMyTurn && appState.game.canShowdown) {
            const bS=document.getElementById('btn-showdown'); bS.style.display='flex'; bS.onclick=()=>window.doAction('SHOWDOWN'); bS.disabled=false;
        }
    }
}

// Helpers
function createSeatHTML(pos) { return `<div class="seat empty-seat" data-pos="${pos}"><div class="bet-pill"><div class="bet-chip-icon"></div><div class="bet-text"><span class="bet-val">0</span></div></div><div class="eye-hud"></div><div class="dealer-chip">D</div><div class="avatar-container" onclick="window.handleAvatarClick(${pos})"><svg class="timer-svg" viewBox="0 0 74 74"><circle class="timer-track" cx="37" cy="37" r="35"></circle><circle class="timer-circle" cx="37" cy="37" r="35"></circle></svg><img src="" class="avatar-img" style="display:none"></div><div class="player-info" style="display:none"><span class="p-name"></span><span class="p-money"></span></div><div class="hand-cards"></div></div>`; }
function resetSeatToEmpty(seat) { seat.className=`seat empty-seat`; seat.dataset.username=''; seat.querySelector('.avatar-img').style.display='none'; seat.querySelector('.player-info').style.display='none'; seat.querySelector('.hand-cards').innerHTML=''; seat.querySelector('.bet-pill').style.opacity='0'; stopVisualTimer(seat); }
function resetBoardState() {
    appState.revealedHands = {}; appState.myCards = []; appState.ui.areMyCardsFlipped = false; previousFoldedPlayers = [];
    resetTableEffects();
    document.querySelectorAll('.hand-cards').forEach(el => { el.innerHTML = ''; el.className = 'hand-cards'; delete el.dataset.hasData; delete el.dataset.flipped; });
    document.querySelectorAll('.thrown-card').forEach(el => el.remove());
}
function resetTableEffects() {
    document.querySelectorAll('.seat').forEach(s => { s.classList.remove('winner'); s.classList.remove('active'); });
    document.querySelectorAll('.gold-particle, .thrown-card, .flying-chip').forEach(p => p.remove());
    const slider = document.getElementById('raise-slider-popup'); if(slider) slider.classList.remove('open');
}
function handleVotingUI() {
    const overlay = document.getElementById('voting-overlay');
    const me = appState.game.players.find(p => p.username === appState.myUsername);
    if (appState.game.gameState === 'VOTING' && me && !me.isSpectator && me.voteStatus === null) {
        overlay.style.display = 'flex';
        document.getElementById('vote-title').innerText = appState.game.voteMode;
        startVotingTimer(10);
    } else {
        overlay.style.display = 'none';
    }
}
window.doAction = (type) => {
    const me = appState.game.players.find(p => p.username === appState.myUsername);
    let payload = { roomId: appState.roomId, action: type };
    if (type === 'CALL') { payload.action = 'BET'; payload.amount = me.callAmount || 0; } 
    else if (type === 'RAISE') {
        const slider = document.getElementById('raise-slider-popup');
        if (!slider.classList.contains('open')) { slider.classList.add('open'); return; }
        payload.action = 'BET'; payload.amount = parseInt(appState.ui.selectedRaise); slider.classList.remove('open');
    } else if (type === 'LEAVE') {
        window.location.href = 'lobby.html'; return;
    }
    socket.emit('player_action', payload);
};
window.sendVote = (val) => { socket.emit('player_action', { roomId: appState.roomId, action: 'VOTE', vote: val }); document.getElementById('voting-overlay').style.display = 'none'; };
window.handleAvatarClick = (pos) => {
    const target = document.querySelector(`.seat[data-pos="${pos}"]`).dataset.username;
    if (!target || target === appState.myUsername || appState.game.currentTurn !== appState.myUsername) return;
    const action = appState.game.canShowdown ? 'SHOWDOWN' : 'OPEN_PREVIOUS';
    if(confirm(action==='SHOWDOWN'?`SHOWDOWN cu ${target}?`:`Vezi cărțile lui ${target}?`)) socket.emit('player_action', { roomId: appState.roomId, action });
};
window.updateSliderVal = (v) => { appState.ui.selectedRaise = v; document.getElementById('slider-val-display').innerText = v; document.getElementById('btn-raise').innerHTML = `CONFIRM<br><span style='font-size:10px'>$${v}</span>`; };
function startVisualTimer(seat) { seat.dataset.timerRunning='true'; const c=seat.querySelector('.timer-circle'); if(!c)return; let s=performance.now(); function t(n){ if(seat.dataset.timerRunning!=='true')return; const p=Math.min((n-s)/15000,1); c.style.strokeDashoffset=220*p; c.style.stroke=p>0.6?'#ef4444':'#10b981'; if(p<1)requestAnimationFrame(t);} requestAnimationFrame(t); }
function stopVisualTimer(seat) { seat.dataset.timerRunning='false'; const c=seat.querySelector('.timer-circle'); if(c)c.style.strokeDashoffset=220; }
let voteInt=null; function startVotingTimer(sec) { if(voteInt) clearInterval(voteInt); const el=document.getElementById('vote-timer'); let t=sec; el.innerText=t; voteInt=setInterval(()=>{t--;el.innerText=t;if(t<=0)clearInterval(voteInt);},1000); }
let mutedPlayers = new Set();
window.toggleEmojiPicker = () => document.getElementById('emoji-picker').classList.toggle('open');
window.addEmoji = (e) => { const i=document.getElementById('chat-input'); i.value+=e; i.focus(); document.getElementById('emoji-picker').classList.remove('open'); };
window.sendMessage = () => { const i=document.getElementById('chat-input'); if(i.value.trim()){ socket.emit('send_chat', {roomId: appState.roomId, message: i.value.trim()}); i.value=''; } };
socket.on('msg_error', (msg) => { console.error(msg); addChatMessage("EROARE", msg, true); });
socket.on('msg_system', (msg) => addChatMessage("INFO", msg, true));
socket.on('receive_chat', (d) => addChatMessage(d.username, d.text, false));
function addChatMessage(u, t, sys) { if(mutedPlayers.has(u))return; const b=document.getElementById('chat-box'); let h=''; if(sys) h=`<div class="chat-msg-line"><span class="chat-sys">SYSTEM:</span><span class="chat-text">${t}</span></div>`; else { const c=u===appState.myUsername?'#10b981':'#3b82f6'; h=`<div class="chat-msg-line"><div class="chat-user-wrap"><span class="chat-user" style="color:${c}">${u}</span></div><span class="chat-text">${t}</span></div>`; } b.insertAdjacentHTML('beforeend', h); b.scrollTop=b.scrollHeight; }

initSession();