/**
 * NeonBeat Rhythm Engine - WebRTC Multiplayer Controller (v2 - Complete Overhaul)
 * SERVERLESS P2P MULTIPLAYER PROTOCOL (PeerJS broker signaling)
 * 
 * Fixes applied:
 * - All DOM IDs now match index.html exactly
 * - window.onlineMode initialized in game.js before this loads
 * - Uses window.getGameState() to access local score/combo/health
 * - Uses window.spawnParticles / window.resizeCanvas (exposed globals)
 * - Opponent hits no longer set note.active=false (which broke local board)
 * - Added Leave Room, Copy Code, game-over sync, back-pressure file transfer
 * - Added connection timeout and reconnection UX
 */

(function () {
    'use strict';

    // Guard: PeerJS must be loaded
    if (typeof Peer === 'undefined') {
        console.error('[NeonBeat MP] PeerJS not loaded! Add the script tag to index.html.');
        return;
    }

    // ===== DOM BINDINGS (matching index.html IDs exactly) =====
    const btnCreateRoom  = document.getElementById('btn-create-room');
    const btnJoinRoom    = document.getElementById('btn-join-room');
    const btnLeaveRoom   = document.getElementById('btn-leave-room');
    const btnCopyCode    = document.getElementById('btn-copy-code');
    const inputJoinCode  = document.getElementById('join-room-code');
    const lobbyStatusText = document.getElementById('lobby-status-text');
    const roomForm       = document.getElementById('room-form');
    const roomInfo       = document.getElementById('room-info');
    const roomInfoLabel  = document.getElementById('room-info-label');
    const roomIdDisplay  = document.getElementById('room-id-display');
    const slotP1         = document.getElementById('slot-p1');
    const slotP2         = document.getElementById('slot-p2');
    const pulseDot       = document.getElementById('pulse-dot');
    const syncContainer  = document.getElementById('sync-progress-container');
    const syncBar        = document.getElementById('sync-progress-bar');
    const syncText       = document.getElementById('sync-progress-text');
    const versusHud      = document.getElementById('versus-hud');
    const dualHud        = document.getElementById('dual-hud');

    let incomingChunks = [];
    let incomingMeta = null;
    let retryCount = 0;
    const MAX_RETRIES = 3;

    // ===== STATUS HELPERS =====
    function setStatus(html) {
        if (lobbyStatusText) lobbyStatusText.innerHTML = html;
    }

    function setStatusOK(text) {
        setStatus(`<span style="color:#10b981;font-weight:800;">✓ ${text}</span>`);
        if (pulseDot) pulseDot.style.backgroundColor = '#10b981';
    }

    function setStatusError(text) {
        setStatus(`<span style="color:#ef4444;font-weight:700;">✗ ${text}</span>`);
        if (pulseDot) pulseDot.style.backgroundColor = '#ef4444';
    }

    function setStatusWaiting(text) {
        setStatus(`<span style="color:#f59e0b;font-weight:600;">⏳ ${text}</span>`);
        if (pulseDot) pulseDot.style.backgroundColor = '#f59e0b';
    }

    function showRoomInfo(code) {
        if (roomForm) roomForm.classList.add('hidden');
        if (roomInfo) roomInfo.classList.remove('hidden');
        if (roomIdDisplay) roomIdDisplay.innerText = code;
        if (btnLeaveRoom) btnLeaveRoom.classList.remove('hidden');
    }

    function hideRoomInfo() {
        if (roomForm) roomForm.classList.remove('hidden');
        if (roomInfo) roomInfo.classList.add('hidden');
        if (btnLeaveRoom) btnLeaveRoom.classList.add('hidden');
    }

    function updateSyncProgress(pct) {
        if (syncBar) syncBar.style.width = pct + '%';
        if (syncText) syncText.innerText = Math.round(pct) + '%';
    }

    // ===== BUTTON HANDLERS =====
    if (btnCreateRoom) {
        btnCreateRoom.addEventListener('click', () => {
            retryCount = 0;
            initHostPeer();
        });
    }

    if (btnJoinRoom) {
        btnJoinRoom.addEventListener('click', () => {
            const code = inputJoinCode ? inputJoinCode.value.trim() : '';
            if (!code || code.length !== 5 || isNaN(code)) {
                setStatusError('Ingresa un código de 5 dígitos válido');
                return;
            }
            initGuestPeer(code);
        });
    }

    if (btnLeaveRoom) {
        btnLeaveRoom.addEventListener('click', () => {
            leaveRoom();
        });
    }

    if (btnCopyCode) {
        btnCopyCode.addEventListener('click', () => {
            const code = roomIdDisplay ? roomIdDisplay.innerText : '';
            if (code && code !== '-----') {
                navigator.clipboard.writeText(code).then(() => {
                    btnCopyCode.innerText = '✓';
                    setTimeout(() => { btnCopyCode.innerText = '📋'; }, 1500);
                }).catch(() => {
                    // Fallback for non-HTTPS
                    const ta = document.createElement('textarea');
                    ta.value = code;
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                    btnCopyCode.innerText = '✓';
                    setTimeout(() => { btnCopyCode.innerText = '📋'; }, 1500);
                });
            }
        });
    }

    // ===== HOST: Create Room =====
    function initHostPeer() {
        setStatusWaiting('Creando sala...');
        btnCreateRoom.disabled = true;

        const roomCode = String(Math.floor(10000 + Math.random() * 90000));
        const fullRoomId = 'NEONBEAT-' + roomCode;

        const peer = new Peer(fullRoomId, {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                ]
            }
        });

        window.onlineMode.peer = peer;

        peer.on('open', (id) => {
            window.onlineMode.roomId = id;
            window.onlineMode.role = 'host';

            // Disable game modes for multiplayer
            if (typeof window.resetGameModes === 'function') window.resetGameModes();
            if (typeof window.toggleModesEnabled === 'function') window.toggleModesEnabled(false);

            showRoomInfo(roomCode);
            if (roomInfoLabel) roomInfoLabel.innerText = 'CÓDIGO DE SALA';
            setStatusWaiting('Sala lista — comparte el código con tu rival');
            
            if (slotP1) { slotP1.innerText = 'Anfitrión (Tú)'; slotP1.className = 'slot connected'; }
            if (slotP2) { slotP2.innerText = 'Esperando rival...'; slotP2.className = 'slot waiting pulsate'; }
            btnCreateRoom.disabled = false;
        });

        peer.on('error', (err) => {
            btnCreateRoom.disabled = false;
            if (err.type === 'unavailable-id') {
                retryCount++;
                if (retryCount < MAX_RETRIES) {
                    console.warn('[MP] Room ID taken, retrying...');
                    initHostPeer();
                } else {
                    setStatusError('No se pudo crear la sala. Intenta de nuevo.');
                }
            } else {
                console.error('[MP] Host error:', err);
                setStatusError('Error de red: ' + (err.message || err.type));
            }
        });

        peer.on('connection', (conn) => {
            window.onlineMode.conn = conn;
            setupConnection(conn);
        });
    }

    // ===== GUEST: Join Room =====
    function initGuestPeer(targetCode) {
        setStatusWaiting('Conectando...');
        if (btnJoinRoom) btnJoinRoom.disabled = true;

        const peer = new Peer(null, {
            debug: 0,
            config: {
                iceServers: [
                    { urls: 'stun:stun.l.google.com:19302' },
                    { urls: 'stun:stun1.l.google.com:19302' },
                    { urls: 'stun:stun2.l.google.com:19302' }
                ]
            }
        });

        window.onlineMode.peer = peer;

        peer.on('open', () => {
            const fullTargetId = 'NEONBEAT-' + targetCode;
            setStatusWaiting(`Buscando sala ${targetCode}...`);

            // Disable game modes for multiplayer
            if (typeof window.resetGameModes === 'function') window.resetGameModes();
            if (typeof window.toggleModesEnabled === 'function') window.toggleModesEnabled(false);

            const conn = peer.connect(fullTargetId, { reliable: true });
            window.onlineMode.conn = conn;
            window.onlineMode.role = 'client';

            // Connection timeout
            const timeout = setTimeout(() => {
                if (!window.onlineMode.active) {
                    setStatusError('No se encontró la sala. Verifica el código.');
                    if (btnJoinRoom) btnJoinRoom.disabled = false;
                    try { peer.destroy(); } catch(e) {}
                }
            }, 10000);

            conn.on('open', () => { clearTimeout(timeout); });
            setupConnection(conn);
        });

        peer.on('error', (err) => {
            if (btnJoinRoom) btnJoinRoom.disabled = false;
            console.error('[MP] Guest error:', err);
            if (err.type === 'peer-unavailable') {
                setStatusError('Sala no encontrada. ¿El código es correcto?');
            } else {
                setStatusError('Error de conexión: ' + (err.message || err.type));
            }
        });
    }

    // ===== COMMON CONNECTION SETUP =====
    function setupConnection(conn) {
        conn.on('open', () => {
            window.onlineMode.active = true;

            setStatusOK('¡CONECTADOS!');
            if (btnJoinRoom) btnJoinRoom.disabled = false;

            if (window.onlineMode.role === 'host') {
                if (slotP2) { slotP2.innerText = 'Rival Conectado ✓'; slotP2.className = 'slot connected'; }

                // Auto-send song if already loaded
                if (window.rawAudioBufferArray && window.audioMap && window.audioMap.length > 0) {
                    setStatusWaiting('Enviando canción al rival...');
                    sendAudioAndMap();
                } else {
                    setStatus('¡Conectado! Sube un MP3 y genera el mapa.');
                }
            } else {
                showRoomInfo(conn.peer.replace('NEONBEAT-', ''));
                if (roomInfoLabel) roomInfoLabel.innerText = 'SALA CONECTADA';
                if (slotP1) { slotP1.innerText = 'Anfitrión ✓'; slotP1.className = 'slot connected'; }
                if (slotP2) { slotP2.innerText = 'Tú (Invitado)'; slotP2.className = 'slot connected'; }
            }

            // Show multiplayer HUD elements
            if (versusHud) versusHud.classList.remove('hidden');
            if (dualHud) dualHud.classList.remove('hidden');

            // Set player labels
            const oppLabel = window.onlineMode.role === 'host' ? 'RIVAL' : 'ANFITRIÓN';
            const p2Label = document.getElementById('versus-name-p2');
            if (p2Label) p2Label.innerText = oppLabel;
            const displayNameP2 = document.getElementById('display-name-p2');
            if (displayNameP2) displayNameP2.innerText = oppLabel;
            window.onlineMode.opponent.name = oppLabel;

            // Add online class to container for splitscreen layout
            const gameContainer = document.getElementById('game-container');
            if (gameContainer) gameContainer.classList.add('online-active');

            // Disable pause button in versus mode
            const pauseBtn = document.getElementById('btn-pause');
            if (pauseBtn) {
                pauseBtn.disabled = true;
                pauseBtn.style.opacity = '0.5';
                pauseBtn.style.cursor = 'not-allowed';
                pauseBtn.innerText = '⏸ Pausa (No disponible en Versus)';
            }

            // Resize to splitscreen
            if (window.resizeCanvas) window.resizeCanvas();
        });

        conn.on('close', () => { handleDisconnection('El rival se desconectó'); });
        conn.on('error', (err) => {
            console.error('[MP] DataChannel error:', err);
            handleDisconnection('Error en la conexión');
        });

        // ===== INCOMING PACKET ROUTER =====
        conn.on('data', (data) => {
            if (!data || typeof data.type !== 'string') return;

            switch (data.type) {
                // --- FILE TRANSFER (Chunked) ---
                case 'file-start':
                    incomingChunks = [];
                    incomingMeta = data;
                    window.currentFileName = data.fileName;
                    window.selectedDifficulty = data.difficulty;
                    window.fallSpeed = data.fallSpeed;
                    window.audioMap = data.map;

                    if (syncContainer) syncContainer.classList.remove('hidden');
                    setStatusWaiting('Recibiendo canción...');
                    updateSyncProgress(0);
                    break;

                case 'file-chunk':
                    if (incomingMeta) {
                        incomingChunks[data.index] = data.data;
                        const received = incomingChunks.filter(Boolean).length;
                        const pct = (received / incomingMeta.totalChunks) * 100;
                        updateSyncProgress(pct);
                        setStatusWaiting(`Descargando: ${Math.round(pct)}%`);
                    }
                    break;

                case 'file-end':
                    if (incomingMeta) {
                        setStatusWaiting('Decodificando audio...');
                        const blob = new Blob(incomingChunks);
                        const fileReader = new FileReader();
                        fileReader.readAsArrayBuffer(blob);
                        fileReader.onload = function() {
                            const arrayBuffer = this.result;
                            window.rawAudioBufferArray = arrayBuffer.slice(0);

                            window.audioContext.decodeAudioData(arrayBuffer, (buffer) => {
                                window.audioBuffer = buffer;
                                setStatusOK('CANCIÓN SINCRONIZADA — Esperando inicio');
                                if (syncContainer) syncContainer.classList.add('hidden');
                                if (typeof window.drawReadyState === 'function') window.drawReadyState();
                                if (typeof window.resetUploaderUI === 'function') window.resetUploaderUI(false);
                            }, (err) => {
                                console.error('[MP] Decode error:', err);
                                setStatusError('Error al decodificar el audio');
                            });
                        };
                    }
                    break;

                // --- GAME START SYNC ---
                case 'song-start':
                    handleSongStartCountdown(data.delayMs);
                    break;

                // --- INPUT SYNC ---
                case 'keydown':
                    window.onlineMode.opponent.heldKeys.add(data.col);
                    break;

                case 'keyup':
                    window.onlineMode.opponent.heldKeys.delete(data.col);
                    break;

                case 'hold-start':
                    if (window.audioMap) {
                        const note = findNoteByTimeAndCol(data.noteTime, data.col);
                        if (note) {
                            note.opponentHoldStarted = true;
                            note.opponentScored = true;
                        }
                    }
                    break;

                // --- HIT / SCORE SYNC ---
                case 'hit':
                    handleOpponentHit(data);
                    break;

                case 'state':
                    window.onlineMode.opponent.score = data.score;
                    window.onlineMode.opponent.combo = data.combo;
                    window.onlineMode.opponent.health = data.health;
                    updateOpponentHUD();
                    break;

                // --- GAME END SYNC ---
                case 'game-over':
                    // Opponent's game ended (they died or song finished)
                    window.onlineMode.opponent.finalScore = data.score;
                    window.onlineMode.opponent.maxCombo = data.maxCombo;
                    break;

                case 'player-death':
                    window.onlineMode.opponentDied = true;
                    if (window.handleOpponentDeath) {
                        window.handleOpponentDeath();
                    }
                    break;

                case 'retry-ready':
                    window.onlineMode.opponentReadyToRetry = data.ready;
                    if (window.updateRetryStatusUI) {
                        window.updateRetryStatusUI();
                    }
                    if (window.checkBothReadyToRetry) {
                        window.checkBothReadyToRetry();
                    }
                    break;
            }
        });
    }

    // ===== SONG START COUNTDOWN (received by guest) =====
    function handleSongStartCountdown(delayMs) {
        // Hide results screen and overlays immediately
        const resultsScreen = document.getElementById('results-screen');
        if (resultsScreen) resultsScreen.classList.add('hidden');
        document.body.classList.remove('extreme-mode', 'flash-miss');

        let countdownVal = 3;
        const statusEl = document.getElementById('status-text');
        const countdownStyle = 'font-size:1.4rem;color:#6366f1;font-weight:900;text-shadow:0 0 10px #6366f1;';
        if (statusEl) statusEl.innerHTML = `<span style="${countdownStyle}">EMPEZANDO EN ${countdownVal}...</span>`;

        const interval = setInterval(() => {
            countdownVal--;
            if (countdownVal > 0) {
                if (statusEl) statusEl.innerHTML = `<span style="${countdownStyle}">EMPEZANDO EN ${countdownVal}...</span>`;
            } else {
                clearInterval(interval);
            }
        }, 500);

        setTimeout(() => {
            if (typeof window.startGameplay === 'function') {
                window.startGameplay(0);
            }
        }, delayMs);
    }

    // ===== OPPONENT HIT HANDLER =====
    function handleOpponentHit(data) {
        const opp = window.onlineMode.opponent;

        // Mark note as scored on the opponent's board only (NOT note.active = false!)
        if (data.noteTime !== -1 && window.audioMap) {
            const note = findNoteByTimeAndCol(data.noteTime, data.col);
            if (note) {
                note.opponentScored = true;
                // DO NOT set note.active = false — that would remove it from local player's board!
            }
        }

        // Update opponent stats
        if (data.tier === 'perfect') {
            opp.countPerfect++;
            opp.combo++;
            spawnOpponentParticles(data.col, 'perfect');
            showOpponentFeedback('PERFECT', 'feedback-perfect');
        } else if (data.tier === 'great') {
            opp.countGreat++;
            opp.combo++;
            spawnOpponentParticles(data.col, 'great');
            showOpponentFeedback('GREAT', 'feedback-good');
        } else if (data.tier === 'ok') {
            opp.countOk++;
            opp.combo++;
            showOpponentFeedback('OK', 'feedback-good');
        } else if (data.tier === 'miss' || data.tier === 'bad') {
            opp.countMiss++;
            opp.combo = 0;
            showOpponentFeedback('MISS', 'feedback-miss');
        }

        if (opp.combo > (opp.maxCombo || 0)) opp.maxCombo = opp.combo;
        updateOpponentHUD();
    }

    // ===== FILE TRANSFER (Host -> Guest) =====
    function sendAudioAndMap() {
        if (!window.rawAudioBufferArray || !window.onlineMode.conn) return;

        const buffer = window.rawAudioBufferArray;
        const chunkSize = 65536; // 64KB
        const totalChunks = Math.ceil(buffer.byteLength / chunkSize);

        if (syncContainer) syncContainer.classList.remove('hidden');
        updateSyncProgress(0);

        // Send metadata + map
        window.onlineMode.conn.send({
            type: 'file-start',
            fileName: window.currentFileName,
            difficulty: window.selectedDifficulty,
            fallSpeed: window.fallSpeed,
            totalChunks: totalChunks,
            byteLength: buffer.byteLength,
            map: window.audioMap
        });

        let currentChunk = 0;

        function sendNextBurst() {
            // Send up to 8 chunks per frame to maximize throughput while avoiding buffer overflow
            const batchSize = 8;
            let sent = 0;

            while (sent < batchSize && currentChunk < totalChunks) {
                if (!window.onlineMode.conn || !window.onlineMode.conn.open) return;

                const startByte = currentChunk * chunkSize;
                const endByte = Math.min(buffer.byteLength, startByte + chunkSize);

                window.onlineMode.conn.send({
                    type: 'file-chunk',
                    index: currentChunk,
                    data: buffer.slice(startByte, endByte)
                });

                currentChunk++;
                sent++;
            }

            const pct = (currentChunk / totalChunks) * 100;
            updateSyncProgress(pct);
            setStatusWaiting(`Subiendo: ${Math.round(pct)}%`);

            if (currentChunk < totalChunks) {
                // Use requestAnimationFrame for smoother UI + back-pressure
                setTimeout(sendNextBurst, 10);
            } else {
                // All chunks sent
                window.onlineMode.conn.send({ type: 'file-end' });
                updateSyncProgress(100);
                setStatusOK('CANCIÓN SINCRONIZADA — Pulsa Jugar');
                if (syncContainer) syncContainer.classList.add('hidden');
            }
        }

        sendNextBurst();
    }

    // ===== AUTO-SYNC ON SONG LOAD (Host only) =====
    window.addEventListener('neonbeat-song-loaded', () => {
        if (window.onlineMode && window.onlineMode.active && window.onlineMode.role === 'host' && window.onlineMode.conn) {
            setStatusWaiting('Enviando canción al rival...');
            sendAudioAndMap();
        }
    });

    // ===== GAME-OVER SYNC =====
    window.addEventListener('neonbeat-game-over', () => {
        if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
            const gs = window.getGameState ? window.getGameState() : {};
            window.onlineMode.conn.send({
                type: 'game-over',
                score: gs.score || 0,
                maxCombo: 0 // Will be set by showResults
            });
        }
    });

    // ===== HELPER: Find note by time + column =====
    function findNoteByTimeAndCol(noteTime, col) {
        if (!window.audioMap) return null;
        return window.audioMap.find(n => Math.abs(n.time - noteTime) < 0.05 && n.col === col) || null;
    }

    // ===== HELPER: Opponent floating feedback =====
    function showOpponentFeedback(text, cssClass) {
        const opp = window.onlineMode.opponent;
        opp.feedbackText = text;
        opp.feedbackClass = cssClass;
        clearTimeout(opp.feedbackTimeout);
        opp.feedbackTimeout = setTimeout(() => { opp.feedbackText = ''; }, 500);
    }

    // ===== HELPER: Spawn particles on opponent mini-track =====
    function spawnOpponentParticles(col, tier) {
        if (typeof window.spawnParticles !== 'function') return;
        if (!window.onlineMode || !window.onlineMode.active) return;

        const gs = window.getGameState ? window.getGameState() : {};
        const gameCanvas = document.getElementById('game-canvas');
        if (!gameCanvas) return;

        const oppStartX = window._oppStartX || gameCanvas.width;
        const oppColW = window._oppColWidth || 0;
        const xCoord = oppStartX + col * oppColW + oppColW / 2;
        const hitY = gs.hitZoneY || (gameCanvas.height - 120);
        const colors = ['#e91e63', '#2196f3', '#4caf50', '#ffeb3b'];
        const style = gs.splashStyle || 'sparks';

        if (tier === 'perfect') {
            window.spawnParticles(xCoord, hitY, colors[col] || '#fff', style);
        } else if (tier === 'great' && (style === 'stars' || style === 'sparks')) {
            window.spawnParticles(xCoord, hitY, colors[col] || '#fff', style);
        }
    }

    // ===== UPDATE OPPONENT HUD =====
    function updateOpponentHUD() {
        const opp = window.onlineMode.opponent;
        const gs = window.getGameState ? window.getGameState() : {};

        // Dual score panels
        const dualScoreP2 = document.getElementById('dual-score-p2');
        const dualComboP2 = document.getElementById('dual-combo-p2');
        const dualScoreP1 = document.getElementById('dual-score-p1');
        const dualComboP1 = document.getElementById('dual-combo-p1');

        if (dualScoreP2) dualScoreP2.innerText = Math.round(opp.score);
        if (dualComboP2) dualComboP2.innerText = opp.combo + 'x';
        if (dualScoreP1) dualScoreP1.innerText = Math.round(gs.score || 0);
        if (dualComboP1) dualComboP1.innerText = (gs.combo || 0) + 'x';

        // Versus balance bar
        const localScore = gs.score || 0;
        const totalScore = localScore + opp.score;
        let p1Pct = 50, p2Pct = 50;
        if (totalScore > 0) {
            p1Pct = (localScore / totalScore) * 100;
            p2Pct = 100 - p1Pct;
        }

        const fillP1 = document.getElementById('versus-fill-p1');
        const fillP2 = document.getElementById('versus-fill-p2');
        if (fillP1) fillP1.style.width = p1Pct + '%';
        if (fillP2) fillP2.style.width = p2Pct + '%';
    }
    window.updateOpponentHUD = updateOpponentHUD;

    // ===== LEAVE ROOM =====
    function leaveRoom() {
        try {
            if (window.onlineMode.conn) {
                window.onlineMode.conn.close();
            }
            if (window.onlineMode.peer) {
                window.onlineMode.peer.destroy();
            }
        } catch (e) { /* ignore */ }

        resetOnlineState();
        setStatus('Has salido de la sala.');
    }

    // ===== DISCONNECTION HANDLER =====
    function handleDisconnection(reason) {
        resetOnlineState();
        setStatusError(reason || 'Conexión perdida');
    }

    function resetOnlineState() {
        window.onlineMode.active = false;
        window.onlineMode.conn = null;
        window.onlineMode.peer = null;
        window.onlineMode.role = null;
        window.onlineMode.roomId = null;
        window.onlineMode.opponentDied = false;
        window.onlineMode.localDied = false;

        // Reset opponent stats
        const opp = window.onlineMode.opponent;
        opp.score = 0; opp.combo = 0; opp.maxCombo = 0; opp.health = 50;
        opp.countPerfect = 0; opp.countGreat = 0; opp.countOk = 0; opp.countMiss = 0;
        opp.heldKeys.clear(); opp.feedbackText = '';

        // Reset UI
        hideRoomInfo();
        if (slotP1) { slotP1.innerText = 'Jugador 1'; slotP1.className = 'slot waiting'; }
        if (slotP2) { slotP2.innerText = 'Jugador 2'; slotP2.className = 'slot waiting'; }
        if (versusHud) versusHud.classList.add('hidden');
        if (dualHud) dualHud.classList.add('hidden');
        if (syncContainer) syncContainer.classList.add('hidden');
        if (btnJoinRoom) btnJoinRoom.disabled = false;
        if (btnCreateRoom) btnCreateRoom.disabled = false;

        // Restore game modes
        if (typeof window.resetGameModes === 'function') window.resetGameModes();
        if (typeof window.toggleModesEnabled === 'function') window.toggleModesEnabled(true);

        // Restore pause button
        const pauseBtn = document.getElementById('btn-pause');
        if (pauseBtn) {
            pauseBtn.disabled = false;
            pauseBtn.style.opacity = '1';
            pauseBtn.style.cursor = 'pointer';
            pauseBtn.innerText = '⏸ Pausa / Reanudar (P)';
        }

        // Restore singleplayer track width
        const gameContainer = document.getElementById('game-container');
        if (gameContainer) gameContainer.classList.remove('online-active');

        if (window.resizeCanvas) window.resizeCanvas();
    }
})();
