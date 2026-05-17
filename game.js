const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// Variables Globales (Asegurar persistencia entre scripts)
window.audioContext = window.audioContext || new (window.AudioContext || window.webkitAudioContext)();
window.audioBuffer = window.audioBuffer || null;
window.audioMap = window.audioMap || [];
window.currentFileName = window.currentFileName || '';
window.currentFileCover = window.currentFileCover || null;
window.savedSongs = window.savedSongs || [];
window.userKeys = window.userKeys || ['KeyD', 'KeyF', 'KeyJ', 'KeyK'];

// Multiplayer Online Mode State (initialized BEFORE multiplayer.js loads)
window.onlineMode = window.onlineMode || {
    active: false,
    peer: null,
    conn: null,
    role: null,      // 'host' or 'client'
    roomId: null,
    localDied: false,
    opponentDied: false,
    localReadyToRetry: false,
    opponentReadyToRetry: false,
    opponent: {
        score: 0,
        combo: 0,
        maxCombo: 0,
        health: 50,
        countPerfect: 0,
        countGreat: 0,
        countOk: 0,
        countMiss: 0,
        heldKeys: new Set(),
        feedbackText: '',
        feedbackClass: '',
        feedbackTimeout: null,
        name: 'RIVAL'
    }
};

// Fallback global robusto para la detección de compases (en caso de que la canción no tenga un mapa analizado aún)
window.getMeasureInfoAtTime = window.getMeasureInfoAtTime || function(t) {
    const fallbackBPM = parseFloat(document.getElementById('bpm-input')?.value) || 120;
    const mainBeatStep = 60 / fallbackBPM;
    const beatInSong = Math.max(0, Math.floor(t / mainBeatStep));
    const beatInMeasure = (beatInSong % 4 + 4) % 4;
    return {
        measureLength: 4,
        beatInMeasure: beatInMeasure,
        isDownbeat: beatInMeasure === 0,
        isStrongBeat: beatInMeasure === 0 || beatInMeasure === 2,
        sectionIntensity: 1,
        accentWeight: beatInMeasure === 0 ? 1.0 : 0.5,
        measureLenTicks: 16
    };
};

// --- UI Elements ---
const btnPlayGame = document.getElementById('btn-play');
const btnPauseGame = document.getElementById('btn-pause');
const scoreDisplay = document.getElementById('score-display');
const comboDisplay = document.getElementById('combo-display');
const hitFeedback = document.getElementById('hit-feedback');
const healthBar = document.getElementById('health-bar');
// statusText is declared in audioAnalyzer.js (shared global scope)

// Settings Elements
const shapeSelect = document.getElementById('shape-select');
const splashSelect = document.getElementById('splash-select');
const sizeRange = document.getElementById('size-range');
const sizeVal = document.getElementById('size-val');
const speedRange = document.getElementById('speed-range');
const speedVal = document.getElementById('speed-val');
const volMusicInput = document.getElementById('vol-music');
const volMusicVal = document.getElementById('vol-music-val');
const volSfxInput = document.getElementById('vol-sfx');
const volSfxVal = document.getElementById('vol-sfx-val');
// bpmInput is declared in audioAnalyzer.js (shared global scope)
const scrollSelector = document.getElementById('scroll-selector');
const visualizerToggle = document.getElementById('visualizer-toggle');
const autoPlayToggle = document.getElementById('autoplay-toggle');
const hitsoundToggle = document.getElementById('hitsound-toggle');

// Panels
const btnTogglePanel = document.getElementById('btn-toggle-panel');
const leftPanel = document.querySelector('.left-panel');
const btnThemeMenu = document.getElementById('btn-theme-menu');
const themeMenu = document.getElementById('theme-menu');
const themeOpts = document.querySelectorAll('.theme-opt');

// Canvas & Visualizer
const previewCanvas = document.getElementById('preview-canvas');
const pCtx = previewCanvas ? previewCanvas.getContext('2d') : null;
const visualizerCanvas = document.getElementById('visualizer-canvas');
const vCtx = visualizerCanvas ? visualizerCanvas.getContext('2d') : null;

// Now Playing Widget Elements
const npWidget = document.getElementById('now-playing-widget');
const npSongName = document.getElementById('np-song-name');
const npTimer = document.getElementById('np-timer');

// Visualizer State
let analyser = null;
let dataArray = null;
let bufferLength = 0;

// State globals
let noteShape = 'circle';
let splashStyle = 'rings';
let noteSize = 45;
let scrollDirection = 'down';
let isHitsoundEnabled = true;

// Game Modes Configuration
const modeIds = [
    'easier', 'nodeath', 'slowdown', 'harder', 'healthdrain',
    'speedup', 'nono', 'untouchable', 'internet', 'double', 'wannacry'
];
let showVisualizer = true; // NEW: Toggle visualizer
window.fallSpeed = 3.0;
window.selectedDifficulty = 'normal';

window.isPlaying = false;
window.isPaused = false;
window.isGameOver = false;
let isAutoPlay = false;
let startTime = 0;
let audioSourceNode = null;
let score = 0;
let combo = 0;
let health = 50;

// Game Modes State
const activeModes = {
    easier: false,
    nodeath: false,
    slowdown: false,
    harder: false,
    healthdrain: false,
    speedup: false,
    nono: false,
    untouchable: false,
    internet: false,
    double: false,
    wannacry: false
};

const btnLibrary = document.getElementById('btn-library');
const modeCheckboxes = document.querySelectorAll('.mode-checkbox input');

// UI Audio Elements
const uiAudioClick = new Audio('https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3');
const uiAudioSuccess = new Audio('https://assets.mixkit.co/active_storage/sfx/1435/1435-preview.mp3');
uiAudioClick.volume = 0.3;
uiAudioSuccess.volume = 0.4;

function playUIClick() {
    uiAudioClick.currentTime = 0;
    uiAudioClick.play().catch(() => { });
}

function playUISuccess() {
    uiAudioSuccess.currentTime = 0;
    uiAudioSuccess.play().catch(() => { });
}

// Add UI click listeners
document.querySelectorAll('button, .mode-btn, .glass-select, input[type="range"], input[type="checkbox"]').forEach(el => {
    el.addEventListener('click', playUIClick);
});
let wannaCryTimer = 0;
let internetLagTimer = 0;
let isInternetLagging = false;
let doubleDoubleProcessed = false;
let lastMeasure = -1;

// Beat Detection for Wannacry
let wannacrySwitchPoints = [];
let wannacryPointIndex = 0;

const modeIcons = {
    easier: { icon: '👼', name: 'Easy' },
    nodeath: { icon: '🛡️', name: 'No Death' },
    slowdown: { icon: '🐢', name: 'Slowdown' },
    harder: { icon: '🔥', name: 'Hard' },
    healthdrain: { icon: '🧛', name: 'Drain' },
    speedup: { icon: '⚡', name: 'Speedup' },
    nono: { icon: '🔒', name: 'NO-NO' },
    untouchable: { icon: '🚫', name: 'UNTOUCHABLE' },
    internet: { icon: '📶', name: 'Bad Horrible Internet Connection' },
    double: { icon: '👥', name: 'Double-Double' },
    wannacry: { icon: '👁️', name: 'WannaCry' }
};

function updateActiveModeIcons() {
    const display = document.getElementById('active-modes-display');
    if (!display) return;

    display.innerHTML = '';

    modeIds.forEach(id => {
        if (activeModes[id]) {
            const mode = modeIcons[id];
            if (!mode) return;
            const badge = document.createElement('div');
            badge.className = 'mode-icon-badge';
            if (id === 'wannacry') badge.classList.add('active-wannacry');
            else badge.classList.add('active-primary');

            badge.innerHTML = `
                <span class="icon">${mode.icon}</span>
                <span class="name">${mode.name}</span>
            `;
            display.appendChild(badge);
        }
    });
}

function playClickSound() {
    if (!window.audioContext || !isHitsoundEnabled) return;
    const osc = window.audioContext.createOscillator();
    const gainNode = window.audioContext.createGain();

    // Un "click" mecánico claro (tono alto que decae rapidísimo)
    osc.type = 'square';
    osc.frequency.setValueAtTime(1200, window.audioContext.currentTime);
    osc.frequency.exponentialRampToValueAtTime(100, window.audioContext.currentTime + 0.03);

    const volSfxInput = document.getElementById('vol-sfx');
    const baseVol = volSfxInput ? parseFloat(volSfxInput.value) : 0.4;
    gainNode.gain.setValueAtTime(baseVol, window.audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, window.audioContext.currentTime + 0.03);

    osc.connect(gainNode);
    gainNode.connect(window.audioContext.destination);

    osc.start();
    osc.stop(window.audioContext.currentTime + 0.04);
}

// Performance Counters
let countPerfect = 0;
let countGreat = 0;
let countOk = 0;
let countMiss = 0;
let maxCombo = 0;

let fallDuration = 1500;
const columns = 4;
const keysList = ['D', 'F', 'J', 'K', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];
const colorMap = ['#e91e63', '#2196f3', '#4caf50', '#ffeb3b'];
let heldKeys = new Set();
let hitZoneY = 0;
let colWidth = 0;
let particles = [];

// -------- Library (Saved Songs) --------
const LIB_STORAGE_KEY = 'neonbeat.library.v1';
localStorage.removeItem(LIB_STORAGE_KEY); // Limpiar datos antiguos para cumplir con la petición de no persistencia

function safeJsonParse(raw, fallback) {
    try { return JSON.parse(raw); } catch { return fallback; }
}

function getLocalStorageSafe() {
    try { return window.localStorage; } catch { return null; }
}

function loadLibraryFromStorage() {
    // Devolvemos siempre vacío para que no persista al reiniciar
    return [];
}

function saveLibraryToStorage(songs) {
    // Ya no guardamos en localStorage por petición del usuario
}

// -------- Settings Persistence --------
const SETTINGS_KEY = 'neonbeat.settings.v1';
let isLoadingSettings = false;

function saveSettings() {
    if (isLoadingSettings) return;
    const activeTheme = Array.from(document.body.classList).find(c => c.startsWith('theme-')) || 'default';
    const settings = {
        theme: activeTheme,
        difficulty: window.selectedDifficulty || 'normal',
        bpm: document.getElementById('bpm-input')?.value || '',
        noteShape: noteShape,
        splashStyle: splashStyle,
        noteSize: noteSize,
        fallSpeed: window.fallSpeed || 3.0,
        musicVol: document.getElementById('vol-music')?.value || 1,
        sfxVol: document.getElementById('vol-sfx')?.value || 0.4,
        scrollDir: scrollDirection,
        showVisualizer: showVisualizer,
        isAutoPlay: isAutoPlay,
        isHitsoundEnabled: isHitsoundEnabled,
        userKeys: window.userKeys
    };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function loadSettings() {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return;
    isLoadingSettings = true;
    try {
        const s = JSON.parse(raw);

        // Apply theme
        if (s.theme && s.theme !== 'default') {
            document.body.classList.remove('theme-heaven', 'theme-cyberpunk', 'theme-sunflower');
            document.body.classList.add(s.theme);
            const themeId = s.theme.replace('theme-', '');
            const opt = document.querySelector(`.theme-opt[data-theme="${themeId}"]`);
            if (opt) {
                document.querySelectorAll('.theme-opt').forEach(o => o.classList.remove('active'));
                opt.classList.add('active');
            }
            updateColorMapFromCSS();
        }

        // Apply difficulty
        if (s.difficulty) setDifficultyUI(s.difficulty);

        // Apply BPM
        if (s.bpm) {
            const bpmInput = document.getElementById('bpm-input');
            if (bpmInput) bpmInput.value = s.bpm;
        }

        // Apply Visual Settings
        if (s.noteShape) {
            noteShape = s.noteShape;
            if (shapeSelect) shapeSelect.value = s.noteShape;
        }
        if (s.splashStyle) {
            splashStyle = s.splashStyle;
            if (splashSelect) splashSelect.value = s.splashStyle;
        }
        if (s.noteSize) {
            noteSize = parseInt(s.noteSize);
            if (sizeRange) sizeRange.value = s.noteSize;
            if (sizeVal) sizeVal.innerText = s.noteSize + 'px';
        }
        if (s.fallSpeed) {
            window.fallSpeed = parseFloat(s.fallSpeed);
            const speedRange = document.getElementById('speed-range');
            const speedVal = document.getElementById('speed-val');
            if (speedRange) speedRange.value = s.fallSpeed;
            if (speedVal) speedVal.innerText = window.fallSpeed.toFixed(1) + 'x';
        }

        // Apply Volume
        if (s.musicVol !== undefined) {
            const volMusic = document.getElementById('vol-music');
            const volMusicVal = document.getElementById('vol-music-val');
            if (volMusic) volMusic.value = s.musicVol;
            if (volMusicVal) volMusicVal.innerText = Math.round(s.musicVol * 100) + '%';
        }
        if (s.sfxVol !== undefined) {
            const volSfx = document.getElementById('vol-sfx');
            const volSfxVal = document.getElementById('vol-sfx-val');
            if (volSfx) volSfx.value = s.sfxVol;
            if (volSfxVal) volSfxVal.innerText = Math.round(s.sfxVol * 100) + '%';
        }

        // Apply Scroll
        if (s.scrollDir) {
            scrollDirection = s.scrollDir;
            const scrollBtns = document.querySelectorAll('#scroll-selector .mode-btn');
            scrollBtns.forEach(b => b.classList.toggle('active', b.dataset.dir === s.scrollDir));
            resizeCanvas();
        }

        // Apply Toggles
        if (s.showVisualizer !== undefined) {
            showVisualizer = s.showVisualizer;
            const vt = document.getElementById('visualizer-toggle');
            if (vt) vt.checked = s.showVisualizer;
        }
        if (s.isAutoPlay !== undefined) {
            isAutoPlay = s.isAutoPlay;
            const at = document.getElementById('autoplay-toggle');
            if (at) at.checked = s.isAutoPlay;
        }
        if (s.isHitsoundEnabled !== undefined) {
            isHitsoundEnabled = s.isHitsoundEnabled;
            const ht = document.getElementById('hitsound-toggle');
            if (ht) ht.checked = s.isHitsoundEnabled;
        }

        // Apply Keys
        if (Array.isArray(s.userKeys)) {
            window.userKeys = s.userKeys;
            const kBtns = document.querySelectorAll('.key-bind-btn');
            kBtns.forEach((btn, idx) => {
                let shortName = window.userKeys[idx].replace('Key', '').replace('Arrow', '');
                btn.innerText = shortName;
            });
        }
    } catch (e) {
        console.warn('Error loading settings:', e);
    } finally {
        isLoadingSettings = false;
    }
}

function cloneMap(map) {
    if (!Array.isArray(map)) return [];
    return map.map(n => ({
        time: n.time,
        endTime: (typeof n.endTime === 'number' && Number.isFinite(n.endTime)) ? n.endTime : null,
        col: n.col,
        type: (n && (n.type === 'hold' || (typeof n.endTime === 'number' && Number.isFinite(n.endTime)))) ? 'hold' : 'tap',
        active: true,
        scored: false,
        holdStarted: false,
        holdJudged: false,
        holdStartDiff: null,
        rawEnergy: n.rawEnergy
    }));
}

function formatCreatedAt(ts) {
    if (!ts) return '';
    try {
        const d = new Date(ts);
        return d.toLocaleString(undefined, { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setDifficultyUI(difficulty) {
    const btns = document.querySelectorAll('.mode-btn[data-diff]');
    btns.forEach(b => b.classList.toggle('active', b.dataset.diff === difficulty));
    window.selectedDifficulty = difficulty;
    saveSettings();
}

function setSpeedUI(speed) {
    const sr = document.getElementById('speed-range');
    if (!sr) return;
    sr.value = String(speed);
    sr.dispatchEvent(new Event('input', { bubbles: true }));
}

function refreshSongUI(song) {
    const fileInfo = document.getElementById('file-info');
    const successLabel = document.getElementById('upload-success-label');
    const status = document.getElementById('status-text');

    if (fileInfo && successLabel) {
        const title = song.title || song.fileName || 'Canción';
        successLabel.innerText = `${title} se ha importado con exito`;
        fileInfo.classList.remove('hidden');
        fileInfo.style.opacity = '1';
    }


    if (status) {
        const playable = !!song.audioBuffer;
        status.innerText = playable
            ? `Mapa cargado desde biblioteca: ${song.title || song.fileName} (${song.noteCount} notas).`
            : 'Mapa cargado (sin audio). Vuelve a cargar el MP3 para poder jugar.';
    }

    const btnProcess = document.getElementById('btn-process');
    if (btnProcess) {
        btnProcess.classList.add('hidden');
        btnProcess.disabled = true;
    }

    if (btnPlayGame) {
        btnPlayGame.classList.remove('hidden');
        btnPlayGame.disabled = !song.audioBuffer;
        btnPlayGame.title = song.audioBuffer ? '' : 'Requiere volver a cargar el audio (MP3).';
    }

    if (typeof window.updateExtremeDiffMsg === 'function') {
        window.updateExtremeDiffMsg(song.noteCount);
    }
}

// Global helper for the extreme difficulty message
window.updateExtremeDiffMsg = function (noteCount) {
    const extremeMsg = document.getElementById('extreme-diff-msg');
    if (!extremeMsg) return;

    if (noteCount > 2100) {
        extremeMsg.classList.remove('hidden');
    } else {
        extremeMsg.classList.add('hidden');
    }
};

window.addSongToLibrary = function (payload) {
    if (!payload || !payload.map) return;

    const now = Date.now();
    const id = `song_${now}_${Math.random().toString(16).slice(2)}`;
    const title = payload.fileName || 'Canción';

    const song = {
        id,
        fileName: payload.fileName || '',
        title,
        createdAt: now,
        difficulty: payload.difficulty || window.selectedDifficulty || 'normal',
        fallSpeed: payload.fallSpeed || window.fallSpeed || 1.5,
        noteCount: Array.isArray(payload.map) ? payload.map.length : 0,
        duration: payload.audioBuffer ? payload.audioBuffer.duration : null,
        audioBuffer: payload.audioBuffer || null, // solo memoria
        map: cloneMap(payload.map)
    };

    const existing = Array.isArray(window.savedSongs) ? window.savedSongs : [];
    window.savedSongs = [song, ...existing];
    saveLibraryToStorage(window.savedSongs);

    if (typeof window.renderLibrary === 'function') window.renderLibrary();
};

// Settings Events
// --- Event Listeners Setup ---
if (shapeSelect) shapeSelect.addEventListener('change', e => { noteShape = e.target.value; saveSettings(); });
if (splashSelect) splashSelect.addEventListener('change', e => { splashStyle = e.target.value; saveSettings(); });
if (sizeRange) {
    sizeRange.addEventListener('input', e => {
        noteSize = parseInt(e.target.value);
        if (sizeVal) sizeVal.innerText = noteSize + 'px';
        saveSettings();
    });
}

if (speedRange) {
    speedRange.addEventListener('input', e => {
        window.fallSpeed = parseFloat(e.target.value);
        if (speedVal) speedVal.innerText = window.fallSpeed.toFixed(1) + 'x';
        saveSettings();
    });
}

if (bpmInput) {
    bpmInput.addEventListener('input', () => {
        saveSettings();
    });
}

if (visualizerToggle) {
    visualizerToggle.addEventListener('change', e => {
        showVisualizer = e.target.checked;
        if (!showVisualizer && vCtx) {
            vCtx.clearRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);
        }
        saveSettings();
    });
}

if (autoPlayToggle) {
    autoPlayToggle.addEventListener('change', e => {
        isAutoPlay = e.target.checked;
        saveSettings();
    });
}

if (hitsoundToggle) {
    hitsoundToggle.addEventListener('change', e => {
        isHitsoundEnabled = e.target.checked;
        saveSettings();
    });
}

document.querySelectorAll('.mode-btn[data-diff]').forEach(btn => {
    btn.addEventListener('click', () => {
        setDifficultyUI(btn.dataset.diff);
    });
});

if (scrollSelector) {
    const scrollBtns = scrollSelector.querySelectorAll('.mode-btn');
    scrollBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            scrollBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            scrollDirection = btn.dataset.dir;
            resizeCanvas();
            if (typeof window.drawReadyState === 'function') window.drawReadyState();
            saveSettings();
        });
    });
}

if (btnTogglePanel && leftPanel) {
    btnTogglePanel.addEventListener('click', () => {
        leftPanel.classList.toggle('collapsed');
    });
}

const keyBindBtns = document.querySelectorAll('.key-bind-btn');
let activeBindCol = -1;

keyBindBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
        keyBindBtns.forEach(b => b.classList.remove('waiting'));
        btn.classList.add('waiting');
        btn.innerText = '?';
        activeBindCol = idx;
    });
});

// Re-vincular teclas cargadas si existen
if (Array.isArray(window.userKeys)) {
    keyBindBtns.forEach((btn, idx) => {
        if (window.userKeys[idx]) {
            let shortName = window.userKeys[idx].replace('Key', '').replace('Arrow', '');
            btn.innerText = shortName;
        }
    });
}

if (volMusicInput && volMusicVal) {
    volMusicInput.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        if (window.musicGainNode) window.musicGainNode.gain.value = v;
        volMusicVal.innerText = Math.round(v * 100) + '%';
        saveSettings();
    });
}

if (volSfxInput && volSfxVal) {
    volSfxInput.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        volSfxVal.innerText = Math.round(v * 100) + '%';
        saveSettings();
    });
}

// GAME MODES LISTENERS

function toggleModesEnabled(enabled) {
    modeIds.forEach(id => {
        const el = document.getElementById('mode-' + id);
        if (el) el.disabled = !enabled;
    });
}

window.resetGameModes = function () {
    modeIds.forEach(id => {
        activeModes[id] = false;
        const el = document.getElementById('mode-' + id);
        if (el) el.checked = false;
    });
    updateActiveModeIcons();
}

modeIds.forEach(id => {
    const el = document.getElementById('mode-' + id);
    if (el) {
        el.addEventListener('change', e => {
            if (window.isPlaying) {
                e.target.checked = activeModes[id];
                return;
            }
            activeModes[id] = e.target.checked;

            // Incompatible modes logic
            if (id === 'speedup' && e.target.checked) {
                const sd = document.getElementById('mode-slowdown');
                if (sd && sd.checked) { sd.checked = false; activeModes.slowdown = false; }
            }
            if (id === 'slowdown' && e.target.checked) {
                const su = document.getElementById('mode-speedup');
                if (su && su.checked) { su.checked = false; activeModes.speedup = false; }
            }

            updateActiveModeIcons();
        });
    }
});

// LIBRARY TOGGLE (Robust Implementation)
function initLibraryToggle() {
    const libraryBtn = document.getElementById('btn-library');
    const libraryBox = document.getElementById('library-content');

    if (libraryBtn && libraryBox) {
        console.log('NeonBeat Library initialized.');

        libraryBtn.onclick = (e) => {
            e.stopPropagation();
            const isHidden = libraryBox.classList.contains('hidden');

            // Cerrar otros dropdowns si los hubiera
            libraryBox.classList.toggle('hidden');
            console.log('Library toggled:', !isHidden);
        };

        document.addEventListener('click', (e) => {
            if (libraryBox && !libraryBox.contains(e.target) && e.target !== libraryBtn) {
                libraryBox.classList.add('hidden');
            }
        });
    } else {
        console.warn('Library elements NOT found in DOM!');
    }
}

// Global Library Refresh Function
window.renderLibrary = function () {
    const libraryCount = document.getElementById('library-count');
    const libraryList = document.getElementById('library-content');

    const songs = Array.isArray(window.savedSongs) ? window.savedSongs : [];
    if (libraryCount) {
        libraryCount.innerText = `(${songs.length})`;
    }

    if (!libraryList) return;

    if (songs.length === 0) {
        libraryList.innerHTML = '<div class="library-empty">AÃºn no has generado canciones</div>';
        return;
    }

    const itemsHtml = songs.map(s => {
        const playable = !!s.audioBuffer;
        const title = escapeHtml(s.title || s.fileName || 'CanciÃ³n');

        const metaParts = [];
        if (s.difficulty) metaParts.push(`Diff: ${escapeHtml(s.difficulty)}`);
        if (typeof s.fallSpeed === 'number') metaParts.push(`Vel: ${s.fallSpeed.toFixed(1)}x`);
        if (typeof s.noteCount === 'number') metaParts.push(`${s.noteCount} notas`);
        if (s.createdAt) metaParts.push(escapeHtml(formatCreatedAt(s.createdAt)));
        const meta = metaParts.join(' â€¢ ');

        const audioTag = playable ? '' : '<span class="lib-badge">sin audio</span>';
        const playDisabled = playable ? '' : 'disabled';
        const songId = escapeHtml(s.id);

        return `
            <div class="library-item" data-song-id="${songId}">
                <div class="library-item-top">
                    <div class="library-item-title" title="${title}">${title}</div>
                    ${audioTag}
                </div>
                <div class="library-item-meta">${meta}</div>
                <div class="library-item-actions">
                    <button class="lib-btn" data-action="load">Cargar</button>
                    <button class="lib-btn lib-btn-primary" data-action="play" ${playDisabled}>Jugar</button>
                    <button class="lib-btn lib-btn-danger" data-action="delete">Borrar</button>
                </div>
            </div>
        `;
    }).join('');

    libraryList.innerHTML = `
        <div class="library-header-row">
            <div class="library-header-title">Tus mapas</div>
            <button class="lib-btn lib-btn-danger" data-action="clear-all">Limpiar</button>
        </div>
        <div class="library-items">${itemsHtml}</div>
        <div class="library-footer-hint">Nota: el audio no se guarda. Si recargas la pÃ¡gina, vuelve a subir el MP3.</div>
    `;

    if (false) {
        libraryList.innerHTML = '<div class="library-empty">Aún no has generado canciones</div>';
    }
};

function ensureLibraryLoaded() {
    const stored = loadLibraryFromStorage();
    if (!Array.isArray(window.savedSongs) || window.savedSongs.length === 0) {
        window.savedSongs = stored;
        return;
    }

    if (stored.length === 0) return;

    const byId = new Map(window.savedSongs.map(s => [s.id, s]));
    for (const s of stored) {
        if (!byId.has(s.id)) byId.set(s.id, s);
    }
    window.savedSongs = Array.from(byId.values());
}

function getSongById(id) {
    if (!id || !Array.isArray(window.savedSongs)) return null;
    return window.savedSongs.find(s => s.id === id) || null;
}

function deleteSongById(id) {
    if (!id || !Array.isArray(window.savedSongs)) return;
    window.savedSongs = window.savedSongs.filter(s => s.id !== id);
    saveLibraryToStorage(window.savedSongs);
    window.renderLibrary();
}

function clearAllSongs() {
    window.savedSongs = [];
    saveLibraryToStorage([]);
    window.renderLibrary();
}

function loadSong(song) {
    if (!song) return;

    if (typeof window.resetGameModes === 'function') window.resetGameModes();
    if (typeof stopPreviousAudio === 'function') stopPreviousAudio();

    window.audioMap = cloneMap(song.map);
    window.audioBuffer = song.audioBuffer || null;
    window.currentFileName = song.fileName || song.title || '';

    refreshSongUI(song);

    if (typeof window.drawReadyState === 'function') window.drawReadyState();
}

function wireLibraryActions() {
    const libraryList = document.getElementById('library-content');
    if (!libraryList) return;

    // Evitar duplicar handlers si se vuelve a llamar
    if (libraryList.dataset.libraryWired === '1') return;
    libraryList.dataset.libraryWired = '1';

    libraryList.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;

        const action = btn.dataset.action;

        if (action === 'clear-all') {
            clearAllSongs();
            return;
        }

        const item = btn.closest('.library-item');
        const songId = item ? item.dataset.songId : null;
        const song = getSongById(songId);
        if (!song) return;

        if (action === 'delete') {
            deleteSongById(songId);
            return;
        }

        if (action === 'load') {
            loadSong(song);
            return;
        }

        if (action === 'play') {
            loadSong(song);
            if (song.audioBuffer) btnPlayGame.click();
            return;
        }
    });
}

// Inicializar cuando el DOM esté listo
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLibraryToggle);
} else {
    initLibraryToggle();
}

ensureLibraryLoaded();
wireLibraryActions();
window.renderLibrary();
loadSettings(); // Al final para sobreescribir defaults con seguridad

// Live Preview Animation Loop
function drawPreviewTick() {
    pCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);

    pCtx.strokeStyle = 'rgba(255,255,255,0.3)';
    pCtx.lineWidth = 4;
    pCtx.beginPath();
    drawNotePath(pCtx, 100, 40, noteSize + 5, noteShape, 1);
    pCtx.closePath();
    pCtx.stroke();

    const time = Date.now() / 300;
    const pulseY = 40 + Math.sin(time) * 10;

    drawNoteShape(pCtx, 100, pulseY, noteSize, colorMap[1], noteShape, 1);

    requestAnimationFrame(drawPreviewTick);
}
requestAnimationFrame(drawPreviewTick);

// Resizing
function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    visualizerCanvas.width = window.innerWidth;
    visualizerCanvas.height = window.innerHeight;

    const isOnline = window.onlineMode && window.onlineMode.active;
    colWidth = isOnline ? (canvas.width / 2) / columns : canvas.width / columns;
    hitZoneY = (scrollDirection === 'down') ? (canvas.height - 120) : 120;

    // Opponent track metrics (right side, 50% of canvas, same size as user)
    window._oppTrackRatio = 0.5;
    window._oppTrackWidth = isOnline ? canvas.width * window._oppTrackRatio : 0;
    window._oppStartX = isOnline ? canvas.width / 2 : canvas.width;
    window._oppColWidth = isOnline ? window._oppTrackWidth / columns : 0;
    window._oppNoteSize = noteSize;

    // Redraw frame if paused or ready
    if (window.isPaused && window.isPlaying) {
        drawGame(performance.now(), true);
    } else if (!window.isPlaying) {
        if (typeof window.drawReadyState === 'function') window.drawReadyState();
    }
}
window.addEventListener('resize', resizeCanvas);
window.resizeCanvas = resizeCanvas;
resizeCanvas();

// Expose game internals for multiplayer.js access
window.getGameState = function() {
    return { score, combo, health, colWidth, hitZoneY, colorMap, splashStyle, noteSize, noteShape };
};
window.spawnParticles = spawnParticles;

function updateHealth(amount) {
    if (window.isGameOver) return;

    // No death mode
    if (activeModes.nodeath && amount < 0) amount = 0;

    // Health drain mode logic (if miss, health halves)
    if (activeModes.healthdrain && amount < 0) {
        if (health <= 55) { // If health was already low, it kills
            health = 0;
        } else {
            health = health / 2;
        }
    } else {
        health = Math.min(100, Math.max(0, health + amount));
    }

    if (healthBar) healthBar.style.width = health + '%';

    if (health > 60) {
        healthBar.style.backgroundColor = 'var(--success)';
        healthBar.style.boxShadow = '0 0 10px var(--success)';
    } else if (health > 30) {
        healthBar.style.backgroundColor = 'var(--color-lane-4)'; // Amarillo
        healthBar.style.boxShadow = '0 0 10px var(--color-lane-4)';
    } else {
        healthBar.style.backgroundColor = 'var(--color-lane-1)'; // Rojo
        healthBar.style.boxShadow = '0 0 10px var(--color-lane-1)';
    }

    if (health <= 0 && !window.isGameOver) gameOver();
}

function gameOver() {
    window.isGameOver = true;
    window.isPlaying = false;
    if (npWidget) npWidget.classList.remove('show');
    stopPreviousAudio();
    document.getElementById('status-text').innerText = '¡HAS FALLADO!';
    btnPlayGame.innerText = 'Reintentar';
    btnPlayGame.classList.remove('hidden');
    btnPauseGame.classList.add('hidden');
    showFeedback('GAME OVER', 'feedback-miss');

    // Notify opponent of local player death in versus mode
    if (window.onlineMode && window.onlineMode.active) {
        window.onlineMode.localDied = true;
        if (window.onlineMode.conn) {
            window.onlineMode.conn.send({
                type: 'player-death',
                score: score,
                maxCombo: maxCombo
            });
        }
    }

    // Efecto oscuro/rojo generalizado para la pantalla de Falla final
    document.body.classList.add('extreme-mode', 'flash-miss');

    setTimeout(() => {
        showResults();
    }, 10);
}

window.handleOpponentDeath = function() {
    window.isGameOver = true;
    window.isPlaying = false;
    if (npWidget) npWidget.classList.remove('show');
    stopPreviousAudio();

    document.getElementById('status-text').innerText = '¡EL RIVAL HA CAÍDO!';
    btnPlayGame.innerText = 'Continuar';
    btnPlayGame.classList.remove('hidden');
    btnPauseGame.classList.add('hidden');

    // Muestra "¡GANASTE!" gigante con el feedback perfecto (Neon e Indigo)
    showFeedback('¡GANASTE!', 'feedback-perfect');

    // Añade el efecto de celebración de victoria en la pantalla
    document.body.classList.add('extreme-mode');

    setTimeout(() => {
        showResults();
    }, 2000);
};

function drawNotePath(tCtx, cx, cy, radius, shape, colIndex = 0) {
    if (shape === 'circle') {
        tCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    } else if (shape === 'diamond') {
        tCtx.moveTo(cx, cy - radius);
        tCtx.lineTo(cx + radius, cy);
        tCtx.lineTo(cx, cy + radius);
        tCtx.lineTo(cx - radius, cy);
    } else if (shape === 'bar') {
        tCtx.rect(cx - radius * 1.2, cy - radius * 0.4, radius * 2.4, radius * 0.8);
    } else if (shape === 'arrow') {
        let angle = 0;
        if (colIndex === 0) angle = -Math.PI / 2;
        if (colIndex === 1) angle = Math.PI;
        if (colIndex === 3) angle = Math.PI / 2;

        tCtx.translate(cx, cy);
        tCtx.rotate(angle);

        tCtx.moveTo(0, -radius);
        tCtx.lineTo(radius, radius * 0.3);
        tCtx.lineTo(radius * 0.4, radius * 0.3);
        tCtx.lineTo(radius * 0.4, radius);
        tCtx.lineTo(-radius * 0.4, radius);
        tCtx.lineTo(-radius * 0.4, radius * 0.3);
        tCtx.lineTo(-radius, radius * 0.3);

        tCtx.rotate(-angle);
        tCtx.translate(-cx, -cy);
    } else if (shape === 'hexagon') {
        const a = Math.PI * 2 / 6;
        tCtx.moveTo(cx + radius * Math.cos(0), cy + radius * Math.sin(0));
        for (let i = 1; i <= 6; i++) {
            tCtx.lineTo(cx + radius * Math.cos(a * i), cy + radius * Math.sin(a * i));
        }
    } else if (shape === 'triangle') {
        const offset = (colIndex % 2 === 0) ? 1 : -1;
        tCtx.moveTo(cx, cy - radius * offset);
        tCtx.lineTo(cx + radius * 0.866, cy + radius * 0.5 * offset);
        tCtx.lineTo(cx - radius * 0.866, cy + radius * 0.5 * offset);
    } else if (shape === 'cross') {
        const w = radius * 0.35;
        tCtx.moveTo(cx - w, cy - radius);
        tCtx.lineTo(cx + w, cy - radius);
        tCtx.lineTo(cx + w, cy - w);
        tCtx.lineTo(cx + radius, cy - w);
        tCtx.lineTo(cx + radius, cy + w);
        tCtx.lineTo(cx + w, cy + w);
        tCtx.lineTo(cx + w, cy + radius);
        tCtx.lineTo(cx - w, cy + radius);
        tCtx.lineTo(cx - w, cy + w);
        tCtx.lineTo(cx - radius, cy + w);
        tCtx.lineTo(cx - radius, cy - w);
        tCtx.lineTo(cx - w, cy - w);
    }
}

// Draw util
function drawNoteShape(tCtx, cx, cy, radius, color, shape, colIndex = 0) {
    // Fast Fake Glow (replaces expensive shadowBlur)
    tCtx.fillStyle = color;
    tCtx.globalAlpha = 0.3;
    tCtx.beginPath();
    drawNotePath(tCtx, cx, cy, radius * 1.35, shape, colIndex);
    tCtx.closePath();
    tCtx.fill();
    tCtx.globalAlpha = 1.0;

    // Core shape
    tCtx.lineWidth = 2;
    tCtx.strokeStyle = '#fff';
    tCtx.beginPath();
    drawNotePath(tCtx, cx, cy, radius, shape, colIndex);
    tCtx.closePath();
    tCtx.fill();
    tCtx.stroke();
}

function isColumnHeld(col) {
    const arrowKeys = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'];
    return heldKeys.has(window.userKeys[col]) || heldKeys.has(arrowKeys[col]);
}

function timeToY(noteTime, currentTime, currentFallSec) {
    const timeUntilHit = noteTime - currentTime;
    const progress = 1 - (timeUntilHit / currentFallSec);
    if (scrollDirection === 'down') {
        return progress * hitZoneY;
    }
    return canvas.height - (progress * (canvas.height - hitZoneY));
}

function drawHoldTail(tCtx, x, yA, yB, col, held) {
    const y1 = Math.min(yA, yB);
    const y2 = Math.max(yA, yB);
    const h = y2 - y1;
    if (h < 2) return;

    const width = Math.max(6, noteSize * 0.55);

    tCtx.save();
    tCtx.lineCap = 'round';
    tCtx.strokeStyle = held ? (colorMap[col] + 'cc') : (colorMap[col] + '66');
    tCtx.lineWidth = width;
    tCtx.beginPath();
    tCtx.moveTo(x, y1);
    tCtx.lineTo(x, y2);
    tCtx.stroke();

    // Borde brillante
    tCtx.strokeStyle = 'rgba(255,255,255,0.55)';
    tCtx.lineWidth = 2;
    tCtx.beginPath();
    tCtx.moveTo(x, y1);
    tCtx.lineTo(x, y2);
    tCtx.stroke();
    tCtx.restore();
}

function spawnParticles(x, y, color, style) {
    if (style === 'rings') {
        particles.push({ type: 'ring', x, y, radius: 10, maxRadius: 70, alpha: 1, color });
    } else if (style === 'sparks') {
        for (let i = 0; i < 12; i++) {
            let angle = Math.random() * Math.PI * 2;
            let speed = 2 + Math.random() * 6;
            particles.push({ type: 'spark', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
        }
    } else if (style === 'stars') {
        for (let i = 0; i < 6; i++) {
            let angle = Math.random() * Math.PI * 2;
            let speed = 1 + Math.random() * 3;
            particles.push({ type: 'star', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, rot: Math.random() * Math.PI, color });
        }
    } else if (style === 'firework') {
        for (let i = 0; i < 25; i++) {
            let angle = Math.random() * Math.PI * 2;
            let speed = 4 + Math.random() * 8;
            particles.push({ type: 'firework', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
        }
    } else if (style === 'shockwave') {
        particles.push({ type: 'shockwave', x, y, radius: 5, alpha: 1, color });
    } else if (style === 'laser') {
        particles.push({ type: 'laser', x, y, h: 0, alpha: 1, color });
    }
}

function updateAndDrawParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
        let p = particles[i];
        ctx.shadowBlur = 10;
        ctx.shadowColor = p.color;

        if (p.type === 'ring') {
            p.radius += 4;
            p.alpha -= 0.05;
            if (p.alpha <= 0) { particles.splice(i, 1); continue; }

            ctx.strokeStyle = p.color;
            ctx.globalAlpha = p.alpha;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;

        } else if (p.type === 'spark') {
            p.x += p.vx;
            p.y += p.vy;
            p.life -= 0.04;
            if (p.life <= 0) { particles.splice(i, 1); continue; }

            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.life;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1, p.life * 5), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;

        } else if (p.type === 'star') {
            p.x += p.vx;
            p.y += p.vy;
            p.rot += 0.1;
            p.life -= 0.02;
            if (p.life <= 0) { particles.splice(i, 1); continue; }

            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = p.life;
            ctx.fillStyle = p.color;

            ctx.beginPath();
            for (let j = 0; j < 5; j++) {
                ctx.lineTo(Math.cos((18 + j * 72) / 180 * Math.PI) * 12, -Math.sin((18 + j * 72) / 180 * Math.PI) * 12);
                ctx.lineTo(Math.cos((54 + j * 72) / 180 * Math.PI) * 5, -Math.sin((54 + j * 72) / 180 * Math.PI) * 5);
            }
            ctx.closePath();
            ctx.fill();
            ctx.restore();

        } else if (p.type === 'firework') {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.3; // Gravity pull
            p.life -= 0.035;
            if (p.life <= 0) { particles.splice(i, 1); continue; }

            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.life;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(1, p.life * 4.5), 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;

        } else if (p.type === 'shockwave') {
            p.radius += 5;
            p.alpha -= 0.04;
            if (p.alpha <= 0) { particles.splice(i, 1); continue; }

            ctx.strokeStyle = p.color;
            ctx.globalAlpha = p.alpha;
            ctx.lineWidth = 6 * p.alpha;

            for (let r = 0; r < 4; r++) {
                let rad = p.radius - r * 15;
                if (rad > 0) {
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
                    ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;

        } else if (p.type === 'laser') {
            p.h += 40; // Laser grows super fast
            p.alpha -= 0.06;
            if (p.alpha <= 0) { particles.splice(i, 1); continue; }

            ctx.fillStyle = p.color;
            ctx.globalAlpha = p.alpha;
            let w = 16 * p.alpha; // Mantiene el as de luz con un borde soft

            // Halo glow for laser
            ctx.shadowBlur = 30;
            ctx.shadowColor = p.color;

            ctx.fillRect(p.x - w / 2, p.y - p.h, w, p.h * 2);
            ctx.globalAlpha = 1;
        }
        ctx.shadowBlur = 0;
    }
}

function switchWannaCryMode() {
    if (!activeModes.wannacry) return;

    const wannaCryPool = ['nono', 'untouchable', 'internet'];
    const randomId = wannaCryPool[Math.floor(Math.random() * wannaCryPool.length)];

    // CLEANUP BEFORE SWITCHING
    if (activeModes.internet && isInternetLagging) {
        window.audioContext.resume();
        isInternetLagging = false;
    }

    modeIds.forEach(id => {
        activeModes[id] = false;
        const el = document.getElementById('mode-' + id);
        if (el) el.checked = false;
    });

    activeModes.wannacry = true;
    activeModes[randomId] = true;

    const el = document.getElementById('mode-' + randomId);
    if (el) el.checked = true;

    // WannaCry Feedback Sequence
    showFeedback('WANNA CRY!', 'feedback-miss'); // Warning color
    setTimeout(() => {
        showFeedback(modeIcons[randomId].name.toUpperCase() + '!', 'feedback-perfect');
    }, 800);

    updateActiveModeIcons();

    // Reset specific mode timers if needed
    if (randomId === 'internet') {
        internetLagTimer = Date.now();
        isInternetLagging = false;
    }
}

// Game Loop
function drawGame(timestamp, forceRedraw = false) {
    if (!window.isPlaying || window.isGameOver) return;
    if (window.isPaused && !forceRedraw) return;

    // Internet Lag Mode
    if (activeModes.internet) {
        if (Date.now() - internetLagTimer > (isInternetLagging ? 500 : 3000 + Math.random() * 5000)) {
            isInternetLagging = !isInternetLagging;
            internetLagTimer = Date.now();
            if (isInternetLagging) {
                window.audioContext.suspend();
            } else {
                window.audioContext.resume();
            }
        }
        if (isInternetLagging) {
            requestAnimationFrame(drawGame);
            return;
        }
    }
    const currentTime = window.audioContext.currentTime - startTime;


    // Update Now Playing Timer (Remaining Time)
    if (npTimer && window.audioBuffer) {
        const remaining = Math.max(0, window.audioBuffer.duration - currentTime);
        const mins = Math.floor(remaining / 60);
        const secs = Math.floor(remaining % 60);
        npTimer.innerText = `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    // WannaCry randomizer: Switch on song drops or breaks
    if (activeModes.wannacry) {
        if (wannacryPointIndex < wannacrySwitchPoints.length) {
            if (currentTime >= wannacrySwitchPoints[wannacryPointIndex]) {
                wannacryPointIndex++;
                switchWannaCryMode();
            }
        }
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Draw columns — local player uses left half (or full if not online)
    const isOnline = window.onlineMode && window.onlineMode.active;
    const currentColWidth = colWidth;

    // Opponent track dimensions
    const oppStartX = window._oppStartX || canvas.width;
    const oppColW = window._oppColWidth || 0;
    const oppNSize = window._oppNoteSize || noteSize;

    // Draw local lanes (left half)
    for (let i = 0; i < columns; i++) {
        let x = i * currentColWidth;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();

        const isHeld = isColumnHeld(i);

        ctx.strokeStyle = isHeld ? colorMap[i] : 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        drawNotePath(ctx, x + currentColWidth / 2, hitZoneY, noteSize + 5, noteShape, i);
        ctx.closePath();
        ctx.stroke();

        if (isHeld) {
            ctx.fillStyle = colorMap[i] + '55';
            ctx.fill();
            
            ctx.strokeStyle = colorMap[i];
            ctx.lineWidth = 10;
            ctx.globalAlpha = 0.4;
            ctx.stroke();
            
            ctx.lineWidth = 4;
            ctx.globalAlpha = 1.0;
            ctx.stroke();
        }
    }

    // Draw opponent track on the right side
    if (isOnline) {
        // Dark background for opponent track
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(oppStartX, 0, canvas.width - oppStartX, canvas.height);

        // Neon divider line down the middle
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.6)';
        ctx.lineWidth = 4;
        ctx.shadowColor = '#6366f1';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(oppStartX, 0);
        ctx.lineTo(oppStartX, canvas.height);
        ctx.stroke();
        ctx.shadowBlur = 0;

        // "RIVAL" label at top
        ctx.save();
        ctx.font = '900 18px Outfit, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.textAlign = 'center';
        ctx.fillText('RIVAL', oppStartX + (canvas.width - oppStartX) / 2, 35);
        ctx.restore();

        // Draw opponent receiver receptors (same size as local)
        for (let i = 0; i < columns; i++) {
            let x = oppStartX + i * oppColW;

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, canvas.height);
            ctx.stroke();

            const isHeld = window.onlineMode.opponent.heldKeys.has(i);

            ctx.strokeStyle = isHeld ? colorMap[i] : 'rgba(255,255,255,0.3)';
            ctx.lineWidth = 4;
            ctx.beginPath();
            drawNotePath(ctx, x + oppColW / 2, hitZoneY, oppNSize + 5, noteShape, i);
            ctx.closePath();
            ctx.stroke();

            if (isHeld) {
                ctx.fillStyle = colorMap[i] + '55';
                ctx.fill();
                
                ctx.strokeStyle = colorMap[i];
                ctx.lineWidth = 10;
                ctx.globalAlpha = 0.4;
                ctx.stroke();
                
                ctx.lineWidth = 4;
                ctx.globalAlpha = 1.0;
                ctx.stroke();
            }
        }
    }

    const currentFallDuration = fallDuration / window.fallSpeed;
    const currentFallSec = currentFallDuration / 1000;

    // Draw lines and checks
    if (window.audioMap) {
        for (let i = 0; i < window.audioMap.length; i++) {
            const note = window.audioMap[i];
            if (!note) continue;

            const isHold = (note.type === 'hold' || (typeof note.endTime === 'number' && Number.isFinite(note.endTime)));
            const timeUntilHit = note.time - currentTime;
            const timeUntilEnd = isHold ? (note.endTime - currentTime) : null;

            // DYNAMIC MODE FILTERING
            if (note.isDoubleClone && !activeModes.double) {
                if (timeUntilHit < -0.3) {
                    note.scored = true;
                    note.opponentScored = true;
                }
                continue;
            }
            if (note.isUntouchable && !activeModes.untouchable) {
                if (timeUntilHit < -0.3) {
                    note.scored = true;
                    note.opponentScored = true;
                }
                continue;
            }

            const isNoteActiveForLocal = note.active && !note.scored;
            const isNoteActiveForOpponent = isOnline && note.active && !note.opponentScored;
            if (!isNoteActiveForLocal && !isNoteActiveForOpponent) continue;

            // --- LOCAL PLAYER NOTE LOGIC & RENDER ---
            if (isNoteActiveForLocal) {
                // --- AUTO-PLAY (BOT MODE) ---
                if (isAutoPlay) {
                    if (isHold) {
                        const keyCode = window.userKeys[note.col];
                        if (!note.holdStarted && !note.scored && Math.abs(timeUntilHit) < 0.02) {
                            if (keyCode) heldKeys.add(keyCode);
                            playClickSound();
                            checkHit(note.col);
                        }
                        if (note.holdStarted && !note.holdJudged) {
                            if (keyCode) heldKeys.add(keyCode);
                        }
                        if (note.holdStarted && note.holdJudged) {
                            if (keyCode) heldKeys.delete(keyCode);
                        }
                    } else if (!note.scored && !note.isUntouchable) {
                        if (Math.abs(timeUntilHit) < 0.02) {
                            playClickSound();
                            checkHit(note.col);
                        }
                    }
                }

                // --- MISSES / RESOLUCIÓN (LOCAL) ---
                if (isHold) {
                    if (!note.scored && timeUntilHit < -0.3) {
                        note.scored = true;
                        note.holdJudged = true;
                        note.active = false;
                        if (isAutoPlay) {
                            const keyCode = window.userKeys[note.col];
                            if (keyCode) heldKeys.delete(keyCode);
                        }
                        combo = 0;
                        comboDisplay.innerText = "0";
                        showFeedback('MISS', 'feedback-miss');
                        updateHealth(-8);

                        if (isOnline && window.onlineMode.conn) {
                            window.onlineMode.conn.send({
                                type: 'hit',
                                col: note.col,
                                diff: 0.3,
                                tier: 'miss',
                                noteTime: note.time
                            });
                            window.onlineMode.conn.send({
                                type: 'state',
                                score: score,
                                combo: combo,
                                health: health
                            });
                        }
                        continue;
                    }

                    if (note.holdStarted && !note.holdJudged) {
                        const releaseGrace = 0.07;
                        const remaining = note.endTime - currentTime;
                        if (remaining > releaseGrace && !isColumnHeld(note.col)) {
                            note.holdJudged = true;
                            note.active = false;
                            if (isAutoPlay) {
                                const keyCode = window.userKeys[note.col];
                                if (keyCode) heldKeys.delete(keyCode);
                            }
                            comboDisplay.innerText = "0";
                            showFeedback('MISS', 'feedback-miss');
                            updateHealth(-10);

                            if (isOnline && window.onlineMode.conn) {
                                window.onlineMode.conn.send({
                                    type: 'hit',
                                    col: note.col,
                                    diff: 0.3,
                                    tier: 'miss',
                                    noteTime: note.time
                                });
                                window.onlineMode.conn.send({
                                    type: 'state',
                                    score: score,
                                    combo: combo,
                                    health: health
                                });
                            }
                            continue;
                        }

                        if (remaining <= 0) {
                            note.holdJudged = true;
                            note.active = false;
                            if (isAutoPlay) {
                                const keyCode = window.userKeys[note.col];
                                if (keyCode) heldKeys.delete(keyCode);
                            }
                            const diff = (typeof note.holdStartDiff === 'number' && Number.isFinite(note.holdStartDiff))
                                ? note.holdStartDiff
                                : 0.25;
                            applyJudgement(diff, note.col, { showText: false, spawnFx: true });
                            continue;
                        }
                    }

                    // Render hold local
                    if (timeUntilEnd !== null && timeUntilEnd > -0.6 && (timeUntilHit <= currentFallSec || note.holdStarted)) {
                        const x = note.col * currentColWidth + currentColWidth / 2;
                        let headY = timeToY(note.time, currentTime, currentFallSec);
                        let tailY = timeToY(note.endTime, currentTime, currentFallSec);

                        if (currentTime >= note.time) headY = hitZoneY;
                        if (currentTime >= note.endTime) tailY = hitZoneY;

                        const clamp = (y) => Math.max(-noteSize, Math.min(canvas.height + noteSize, y));
                        headY = clamp(headY);
                        tailY = clamp(tailY);

                        drawHoldTail(ctx, x, headY, tailY, note.col, isColumnHeld(note.col));
                        drawNoteShape(ctx, x, headY, noteSize, colorMap[note.col], noteShape, note.col);
                    }
                } else {
                    // Tap note local miss & render
                    if (!note.scored && timeUntilHit < -0.3) {
                        note.scored = true;
                        countMiss++;
                        combo = 0;
                        comboDisplay.innerText = "0";
                        showFeedback('MISS', 'feedback-miss');
                        updateHealth(-8);

                        if (isOnline && window.onlineMode.conn) {
                            window.onlineMode.conn.send({
                                type: 'hit',
                                col: note.col,
                                diff: 0.3,
                                tier: 'miss',
                                noteTime: note.time
                            });
                            window.onlineMode.conn.send({
                                type: 'state',
                                score: score,
                                combo: combo,
                                health: health
                            });
                        }
                    }

                    if (timeUntilHit < -0.5) {
                        note.active = false;
                    } else if (timeUntilHit <= currentFallSec && timeUntilHit > -0.5) {
                        const x = note.col * currentColWidth + currentColWidth / 2;
                        let y = timeToY(note.time, currentTime, currentFallSec);

                        if (activeModes.nono) {
                            if (!note.randomSpeed) note.randomSpeed = 0.5 + Math.random() * 0.5;
                            y = timeToY(note.time, currentTime, currentFallSec / note.randomSpeed);
                        }

                        ctx.save();
                        let noteColor = note.isUntouchable ? '#ffffff' : colorMap[note.col];
                        drawNoteShape(ctx, x, y, noteSize, noteColor, noteShape, note.col);
                        if (note.isUntouchable) {
                            ctx.globalAlpha = 0.5;
                            ctx.strokeStyle = '#fff';
                            ctx.lineWidth = 8;
                            ctx.stroke();
                        }
                        ctx.restore();
                    }
                }
            }

            // --- OPPONENT PLAYER NOTE LOGIC & RENDER ---
            if (isNoteActiveForOpponent) {
                if (isHold) {
                    // Miss del oponente si se pasa
                    if (!note.opponentHoldStarted && timeUntilHit < -0.35) {
                        note.opponentScored = true;
                        window.onlineMode.opponent.combo = 0;
                        if (window.updateOpponentHUD) window.updateOpponentHUD();
                        continue;
                    }

                    // Render hold oponente
                    if (timeUntilEnd !== null && timeUntilEnd > -0.6 && (timeUntilHit <= currentFallSec || note.opponentHoldStarted)) {
                        const x = oppStartX + note.col * oppColW + oppColW / 2;
                        let headY = timeToY(note.time, currentTime, currentFallSec);
                        let tailY = timeToY(note.endTime, currentTime, currentFallSec);

                        if (currentTime >= note.time) headY = hitZoneY;
                        if (currentTime >= note.endTime) tailY = hitZoneY;

                        const clamp = (y) => Math.max(-oppNSize, Math.min(canvas.height + oppNSize, y));
                        headY = clamp(headY);
                        tailY = clamp(tailY);

                        drawHoldTail(ctx, x, headY, tailY, note.col, window.onlineMode.opponent.heldKeys.has(note.col));
                        
                        ctx.save();
                        ctx.globalAlpha = 0.95;
                        drawNoteShape(ctx, x, headY, oppNSize, colorMap[note.col], noteShape, note.col);
                        ctx.restore();
                    }
                } else {
                    // Tap note opponent miss & render
                    if (timeUntilHit < -0.35) {
                        note.opponentScored = true;
                        window.onlineMode.opponent.combo = 0;
                        if (window.updateOpponentHUD) window.updateOpponentHUD();
                    } else if (timeUntilHit <= currentFallSec && timeUntilHit > -0.5) {
                        const x = oppStartX + note.col * oppColW + oppColW / 2;
                        let y = timeToY(note.time, currentTime, currentFallSec);

                        if (activeModes.nono) {
                            if (!note.randomSpeed) note.randomSpeed = 0.5 + Math.random() * 0.5;
                            y = timeToY(note.time, currentTime, currentFallSec / note.randomSpeed);
                        }

                        ctx.save();
                        ctx.globalAlpha = 0.95;
                        let noteColor = note.isUntouchable ? '#ffffff' : colorMap[note.col];
                        drawNoteShape(ctx, x, y, oppNSize, noteColor, noteShape, note.col);
                        ctx.restore();
                    }
                }
            }
        }
    }

    // Opponent Floating Canvas Feedback (centered on right half)
    if (isOnline && window.onlineMode.opponent.feedbackText) {
        const feedbackX = oppStartX + (canvas.width - oppStartX) / 2;
        ctx.save();
        ctx.font = '900 32px Outfit, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        ctx.shadowBlur = 15;
        let color = '#ff4444';
        if (window.onlineMode.opponent.feedbackClass === 'feedback-perfect') {
            color = '#6366f1';
        } else if (window.onlineMode.opponent.feedbackClass === 'feedback-good') {
            color = '#10b981';
        }
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        
        ctx.fillText(window.onlineMode.opponent.feedbackText, feedbackX, hitZoneY - 60);
        ctx.restore();
    }

    updateAndDrawParticles();
    requestAnimationFrame(drawGame);
}

window.drawReadyState = function () {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const isOnline = window.onlineMode && window.onlineMode.active;
    const currentColWidth = colWidth;

    // Track metrics
    const oppStartX = window._oppStartX || canvas.width;
    const oppColW = window._oppColWidth || 0;
    const oppNSize = window._oppNoteSize || noteSize;

    // Draw local lanes (left half)
    for (let i = 0; i < columns; i++) {
        let x = i * currentColWidth;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        drawNotePath(ctx, x + currentColWidth / 2, hitZoneY, noteSize + 5, noteShape, i);
        ctx.closePath();
        ctx.stroke();
    }

    // Draw opponent track if online
    if (isOnline) {
        // Dark background
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(oppStartX, 0, canvas.width - oppStartX, canvas.height);

        // Neon divider
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.6)';
        ctx.lineWidth = 4;
        ctx.shadowColor = '#6366f1';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.moveTo(oppStartX, 0);
        ctx.lineTo(oppStartX, canvas.height);
        ctx.stroke();
        ctx.shadowBlur = 0;

        // "RIVAL" label
        ctx.save();
        ctx.font = '900 18px Outfit, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.textAlign = 'center';
        ctx.fillText('RIVAL', oppStartX + (canvas.width - oppStartX) / 2, 35);
        ctx.restore();

        // Opponent receptors (same size as local)
        for (let i = 0; i < columns; i++) {
            let x = oppStartX + i * oppColW;

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, canvas.height);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(255,255,255,0.3)';
            ctx.lineWidth = 4;
            ctx.beginPath();
            drawNotePath(ctx, x + oppColW / 2, hitZoneY, oppNSize + 5, noteShape, i);
            ctx.closePath();
            ctx.stroke();
        }
    }

    // Render the notes corresponding to their initial spawn position before the song starts
    const currentFallSec = (fallDuration / window.fallSpeed) / 1000;
    let simulatedCurrentTime = -currentFallSec;

    if (window.audioMap) {
        for (let i = 0; i < window.audioMap.length; i++) {
            const note = window.audioMap[i];
            if (!note) continue;

            const isHold = (note.type === 'hold' || (typeof note.endTime === 'number' && Number.isFinite(note.endTime)));
            const timeUntilHit = note.time - simulatedCurrentTime;

            if (timeUntilHit > currentFallSec) continue;

            const clamp = (y) => Math.max(-noteSize, Math.min(canvas.height + noteSize, y));

            // Render local notes
            const xLocal = note.col * currentColWidth + currentColWidth / 2;
            if (isHold) {
                const headY = clamp(timeToY(note.time, simulatedCurrentTime, currentFallSec));
                const tailY = clamp(timeToY(note.endTime, simulatedCurrentTime, currentFallSec));
                drawHoldTail(ctx, xLocal, headY, tailY, note.col, false);
                drawNoteShape(ctx, xLocal, headY, noteSize, colorMap[note.col], noteShape, note.col);
            } else {
                const y = clamp(timeToY(note.time, simulatedCurrentTime, currentFallSec));
                drawNoteShape(ctx, xLocal, y, noteSize, colorMap[note.col], noteShape, note.col);
            }

            // Render opponent notes
            if (isOnline) {
                const xOpp = oppStartX + note.col * oppColW + oppColW / 2;
                ctx.save();
                ctx.globalAlpha = 0.95;
                if (isHold) {
                    const headY = clamp(timeToY(note.time, simulatedCurrentTime, currentFallSec));
                    const tailY = clamp(timeToY(note.endTime, simulatedCurrentTime, currentFallSec));
                    drawHoldTail(ctx, xOpp, headY, tailY, note.col, false);
                    drawNoteShape(ctx, xOpp, headY, oppNSize, colorMap[note.col], noteShape, note.col);
                } else {
                    const y = clamp(timeToY(note.time, simulatedCurrentTime, currentFallSec));
                    drawNoteShape(ctx, xOpp, y, oppNSize, colorMap[note.col], noteShape, note.col);
                }
                ctx.restore();
            }
        }
    }
};

function stopPreviousAudio() {
    if (audioSourceNode) {
        audioSourceNode.onended = null; // Importante: evitar que el evento 'onended' dispare lógica de fin de juego al detenerlo manualmente
        try {
            audioSourceNode.stop();
            audioSourceNode.disconnect();
        } catch (e) {
            // Ya estaba detenido o no iniciado
        }
        audioSourceNode = null;
    }

    // Resetear estado de pausa
    window.isPaused = false;
    window.isPauseTransitioning = false;
    const gameContainer = document.getElementById('game-container');
    if (gameContainer) gameContainer.classList.remove('paused');
    btnPauseGame.innerText = '⏸ Pausa / Reanudar (P)';

    // Asegurar que la zona de subida sea visible si queremos cambiar de canción
    if (typeof window.resetUploaderUI === 'function') {
        window.resetUploaderUI(true);
    }

    document.body.classList.remove('extreme-mode', 'flash-miss');
    toggleModesEnabled(true);


}

// Iniciar Partida (Función modular globalizable)
window.startGameplay = async function (customStartTimeDelay = 0) {
    const statusEl = document.getElementById('status-text');

    if (!window.audioBuffer) {
        if (statusEl) statusEl.innerText = 'Error: No hay audio cargado. Por favor, sube un MP3.';
        console.warn('Play attempt without audioBuffer');
        return;
    }

    if (!Array.isArray(window.audioMap) || window.audioMap.length === 0) {
        if (statusEl) statusEl.innerText = 'No hay notas para jugar. Genera el mapa primero.';
        return;
    }

    // Asegurar que el contexto esté activo
    if (!window.audioContext) {
        window.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }

    if (window.audioContext.state === 'suspended') {
        try {
            await window.audioContext.resume();
        } catch (e) {
            console.error('No se pudo reanudar el AudioContext:', e);
        }
    }

    btnPlayGame.classList.add('hidden');
    btnPauseGame.classList.remove('hidden');
    document.getElementById('status-text').innerText = '¡Juego en curso!';

    stopPreviousAudio();

    // Limpiar teclas atascadas del reinicio o pausa anterior
    heldKeys.clear();

    score = 0;
    combo = 0;
    health = 50;

    toggleModesEnabled(false);
    window.isPaused = false;
    window.isGameOver = false;
    particles = [];
    sandParticles = [];
    rainParticles = [];
    shootingStars = [];
    resetSunflowerStorm();
    lastSandComboTrigger = 0;
    scoreDisplay.innerText = score;
    comboDisplay.innerText = combo;
    updateHealth(0); // init ui

    // Reset Opponent Stats if online
    if (window.onlineMode && window.onlineMode.active) {
        window.onlineMode.opponent.score = 0;
        window.onlineMode.opponent.combo = 0;
        window.onlineMode.opponent.health = 50;
        window.onlineMode.opponent.countPerfect = 0;
        window.onlineMode.opponent.countGreat = 0;
        window.onlineMode.opponent.countOk = 0;
        window.onlineMode.opponent.countMiss = 0;
        window.onlineMode.opponent.heldKeys.clear();
        window.onlineMode.opponent.feedbackText = '';
        if (window.updateOpponentHUD) window.updateOpponentHUD();
    }

    // Ocultar mensaje de dificultad al empezar
    const extremeMsg = document.getElementById('extreme-diff-msg');
    if (extremeMsg) extremeMsg.classList.add('hidden');

    // Hard-reset visual
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (window.audioMap) {
        window.audioMap.forEach(n => {
            n.active = true;
            n.scored = false;
            n.opponentScored = false; // Reset multiplayer scored flag
            n.holdStarted = false;
            n.opponentHoldStarted = false;
            n.holdJudged = false;
            n.holdStartDiff = null;
        });
    }

    let fallSpeed = Number(window.fallSpeed);
    if (!Number.isFinite(fallSpeed) || fallSpeed <= 0) fallSpeed = 1.5;
    const leadInTime = (fallDuration / fallSpeed) / 1000;

    audioSourceNode = window.audioContext.createBufferSource();
    audioSourceNode.buffer = window.audioBuffer;

    // Configurar Analizador para Visualizer (con supresión de ruido)
    if (!analyser) {
        analyser = window.audioContext.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.85; // Suavizado para evitar brincos bruscos
        analyser.minDecibels = -85; // Supresión de ruido base (ignora sonidos muy débiles)
        bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);
    }

    audioSourceNode.connect(analyser);

    if (!window.musicGainNode && window.audioContext) {
        window.musicGainNode = window.audioContext.createGain();
        window.musicGainNode.connect(window.audioContext.destination);
    }
    const volMusicInputEl = document.getElementById('vol-music');
    window.musicGainNode.gain.value = volMusicInputEl ? parseFloat(volMusicInputEl.value) : 1.0;

    analyser.connect(window.musicGainNode);

    // Calcular Multiplicador de Score (100,000 pts limit)
    const totalMapNotes = (window.audioMap && window.audioMap.length > 0) ? window.audioMap.length : 1;
    window.pointsPerNote = 100000 / totalMapNotes;

    const redBg = document.getElementById('red-bg-overlay');
    if (redBg) redBg.classList.remove('expand-center');

    const isThemedMode = document.body.classList.contains('theme-heaven') ||
        document.body.classList.contains('theme-cyberpunk') ||
        document.body.classList.contains('theme-sunflower');

    // EXTREME MODE BACKGROUND CHECK (Using baseNoteCount to ignore clones on Retry)
    const baseNoteCount = (window.audioMap && window.audioMap.length > 0) ? 
        window.audioMap.filter(n => !n.isDoubleClone && !n.isUntouchable).length : 0;

    if (baseNoteCount > 2100) {
        document.body.classList.add('extreme-mode');
        window.isExtremeMap = true;
    } else {
        document.body.classList.remove('extreme-mode');
        window.isExtremeMap = false;
    }

    if (window.isExtremeMap) {
        if (!isThemedMode) {
            // Standard theme: show red bg as before
            if (redBg) {
                redBg.offsetWidth;
                redBg.classList.add('expand-center');
            }
        }
        // Set storm rain start time (15s after song begins)
        window.stormRainStartTime = null; // will be set after startTime is known

        const luckMsg = document.getElementById('luck-msg');
        if (luckMsg) {
            luckMsg.classList.add('hidden');
            // Force a clean reflow and animation restart
            requestAnimationFrame(() => {
                luckMsg.classList.remove('hidden');
                luckMsg.style.animation = 'none';
                luckMsg.offsetHeight; 
                luckMsg.style.animation = null;
            });
            setTimeout(() => { luckMsg.classList.add('hidden'); }, 3200);
        }
    }

    // Critical fix: grab exactly one hardware time measurement and base everything off it.
    const startHardwareTime = window.audioContext.currentTime;
    audioSourceNode.start(startHardwareTime + leadInTime + customStartTimeDelay);
    startTime = startHardwareTime + leadInTime + customStartTimeDelay;
    if (window.isExtremeMap) window.stormRainStartTime = startTime + 15;

    window.isPlaying = true;
    window.isGameOver = false;

    // Show Now Playing Widget
    if (npWidget) {
        if (npSongName) {
            let displayName = window.currentFileName || 'Canción';
            // Quitar extensión si existe
            displayName = displayName.replace(/\.(mp3|wav|mpeg)$/i, '');
            npSongName.innerText = displayName;
        }

        // Asegurar que el thumbnail esté actualizado con la carátula o el CD
        const thumbnailEl = document.getElementById('np-thumbnail');
        if (thumbnailEl) {
            if (window.currentFileCover) {
                thumbnailEl.style.backgroundImage = 'none';
                thumbnailEl.innerHTML = `<img src="${window.currentFileCover}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`;
            } else {
                thumbnailEl.style.backgroundImage = 'none';
                thumbnailEl.innerHTML = '<div class="np-cd-icon"><div class="np-cd-inner"></div></div>';
            }
        }

        npWidget.classList.add('show');
    }

    // Reset Counters
    score = 0; combo = 0; health = 50;
    if (window.onlineMode) {
        window.onlineMode.opponentDied = false;
        window.onlineMode.localDied = false;
        window.onlineMode.localReadyToRetry = false;
        window.onlineMode.opponentReadyToRetry = false;
    }
    countPerfect = 0; countGreat = 0; countOk = 0; countMiss = 0; maxCombo = 0;
    scoreDisplay.innerText = Math.round(score);
    comboDisplay.innerText = combo;
    updateHealth(0);
    document.getElementById('results-screen').classList.add('hidden');

    resizeCanvas();
    updateActiveModeIcons();

    // Initialize modes at start
    wannaCryTimer = Date.now();
    internetLagTimer = Date.now();
    isInternetLagging = false;

    // Process Double-Double and Special notes (Always pre-generate for dynamic toggling)
    if (window.audioMap) {
        // Clear previous clones if any to avoid exponential growth on retry
        const baseMap = window.audioMap.filter(n => !n.isDoubleClone && !n.isUntouchable);
        const newMap = [];
        baseMap.forEach(n => {
            newMap.push({ ...n, isBase: true });
            // Clone for Double-Double
            newMap.push({ ...n, col: (n.col + 1) % 4, isDoubleClone: true });
            // Untouchable note (Re-balanced chance: 15% and multi-lane search)
            if (Math.random() < 0.15) {
                const untTime = n.time + 0.25;
                const lanesToTry = [(n.col + 2) % 4, (n.col + 1) % 4, (n.col + 3) % 4];

                for (let untCol of lanesToTry) {
                    let isSafe = true;
                    const checkWindow = 0.18; // 180ms minimum gap
                    const searchStart = Math.max(0, baseMap.indexOf(n) - 5);
                    const searchEnd = Math.min(baseMap.length, baseMap.indexOf(n) + 10);

                    for (let j = searchStart; j < searchEnd; j++) {
                        const other = baseMap[j];
                        if (other.col === untCol && Math.abs(other.time - untTime) < checkWindow) {
                            isSafe = false;
                            break;
                        }
                    }

                    if (isSafe) {
                        newMap.push({ ...n, time: untTime, col: untCol, isUntouchable: true, type: 'tap' });
                        break; // Lane found, stop searching
                    }
                }
            }
        });
        window.audioMap = newMap.sort((a, b) => a.time - b.time);

        // --- Wannacry: Pre-calculate Drop/Break switch points ---
        wannacrySwitchPoints = [];
        wannacryPointIndex = 0;

        if (window.audioMap.length > 10) {
            let avgEnergy = window.audioMap.reduce((sum, n) => sum + (n.rawEnergy || 0), 0) / window.audioMap.length;
            let lastState = 'normal'; // 'quiet', 'normal', 'loud'

            for (let i = 5; i < window.audioMap.length; i++) {
                const energy = window.audioMap[i].rawEnergy || 0;
                let currentState = 'normal';
                if (energy > avgEnergy * 2.0) currentState = 'loud';
                else if (energy < avgEnergy * 0.4) currentState = 'quiet';

                if (currentState !== lastState) {
                    // Significant change detected (Drop or Break)
                    // Ensure at least 3 seconds between switches
                    if (wannacrySwitchPoints.length === 0 || window.audioMap[i].time - wannacrySwitchPoints[wannacrySwitchPoints.length - 1] > 3) {
                        wannacrySwitchPoints.push(window.audioMap[i].time);
                        lastState = currentState;
                    }
                }
            }
        }
    }

    // Set Playback Rate
    let playbackRate = 1.0;
    if (activeModes.slowdown) playbackRate = 0.5;
    if (activeModes.speedup) playbackRate = 1.25;
    audioSourceNode.playbackRate.value = playbackRate;

    requestAnimationFrame(drawGame);
    requestAnimationFrame(drawVisualizer);

    audioSourceNode.onended = () => {
        if (window.isGameOver) return;

        // Forzar resolución de notas pendientes al terminar el audio
        const endTime = window.audioContext.currentTime - startTime;
        if (Array.isArray(window.audioMap)) {
            for (const note of window.audioMap) {
                if (!note || !note.active) continue;

                const isHold = (note.type === 'hold' || (typeof note.endTime === 'number' && Number.isFinite(note.endTime)));

                if (isHold) {
                    if (note.holdStarted && !note.holdJudged) {
                        const remaining = note.endTime - endTime;
                        if (remaining <= 0.15) {
                            note.holdJudged = true;
                            note.active = false;
                            const diff = (typeof note.holdStartDiff === 'number' && Number.isFinite(note.holdStartDiff))
                                ? note.holdStartDiff
                                : 0.15;
                            applyJudgement(diff, note.col, { showText: false, spawnFx: false, applyHealth: false });
                        } else {
                            note.holdJudged = true;
                            note.active = false;
                            countMiss++;
                            combo = 0;
                        }
                    } else if (!note.scored) {
                        note.scored = true;
                        note.holdJudged = true;
                        note.active = false;
                        countMiss++;
                        combo = 0;
                    }
                } else if (!note.scored) {
                    note.scored = true;
                    note.active = false;
                    countMiss++;
                    combo = 0;
                }
            }
            scoreDisplay.innerText = Math.round(score);
            comboDisplay.innerText = combo;
        }

        window.isPlaying = false;
        if (npWidget) npWidget.classList.remove('show');

        // Notify multiplayer controller
        window.dispatchEvent(new CustomEvent('neonbeat-game-over'));

        // Mostrar Pantalla de Resultados
        setTimeout(() => showResults(), 1000);
    };
};

btnPlayGame.addEventListener('click', async () => {
    if (window.onlineMode && window.onlineMode.roomId) {
        if (window.onlineMode.active && window.onlineMode.role === 'host' && window.onlineMode.conn) {
            // Emit start signal with a perfect 1.5s countdown window
            window.onlineMode.conn.send({
                type: 'song-start',
                delayMs: 1500
            });

            // Local Countdown
            let countdownVal = 3;
            const statusEl = document.getElementById('status-text');
            if (statusEl) statusEl.innerHTML = `<span style="font-size: 1.4rem; color: var(--primary); font-weight: 900; text-shadow: 0 0 10px var(--primary);">EMPEZANDO EN ${countdownVal}...</span>`;
            
            const interval = setInterval(() => {
                countdownVal--;
                if (countdownVal > 0) {
                    if (statusEl) statusEl.innerHTML = `<span style="font-size: 1.4rem; color: var(--primary); font-weight: 900; text-shadow: 0 0 10px var(--primary);">EMPEZANDO EN ${countdownVal}...</span>`;
                } else {
                    clearInterval(interval);
                }
            }, 500);

            setTimeout(() => {
                window.startGameplay(0);
            }, 1500);
        } else {
            // Block singleplayer start and show notification
            const statusEl = document.getElementById('status-text');
            if (statusEl) {
                statusEl.innerHTML = `<span style="color:#ef4444; font-weight:800; font-size:1.1rem; text-shadow: 0 0 8px rgba(239, 68, 68, 0.4);">⚠️ DEBES ESPERAR A TU RIVAL PARA EMPEZAR</span>`;
                setTimeout(() => {
                    if (statusEl.innerHTML.includes('DEBES ESPERAR')) {
                        statusEl.innerHTML = '';
                    }
                }, 3000);
            }
        }
    } else {
        window.startGameplay(0);
    }
});

window.isPauseTransitioning = false;
async function togglePause() {
    if (!window.isPlaying || window.isGameOver || window.isPauseTransitioning) return;
    if (window.onlineMode && window.onlineMode.active) return; // Disable pause in multiplayer

    window.isPauseTransitioning = true;
    const gameContainer = document.getElementById('game-container');

    try {
        if (window.isPaused) {
            await window.audioContext.resume();
            btnPauseGame.innerText = '⏸ Pausa / Reanudar (P)';
            window.isPaused = false;
            gameContainer.classList.remove('paused');
            requestAnimationFrame(drawGame);
            requestAnimationFrame(drawVisualizer);
            document.getElementById('status-text').innerText = '¡Juego en curso!';
        } else {
            await window.audioContext.suspend();
            btnPauseGame.innerText = '▶ Reanudar (P)';
            window.isPaused = true;
            gameContainer.classList.add('paused');
            document.getElementById('status-text').innerText = 'JUEGO PAUSADO';
        }
    } catch (e) {
        console.error("Pause failure", e);
    } finally {
        window.isPauseTransitioning = false;
    }
}
btnPauseGame.addEventListener('click', togglePause);

// Tab and window swapping will auto-pause exactly out-of-focus
window.addEventListener('blur', () => {
    if (window.onlineMode && window.onlineMode.active) return; // Prevent auto-pause in multiplayer
    if (window.isPlaying && !window.isPaused && !window.isGameOver && !window.isPauseTransitioning) {
        togglePause();
    }
});

// Manejo de Inputs (Hit Detection y GHOST TAPPING)
window.addEventListener('keydown', e => {
    if (e.repeat) return;

    if (activeBindCol !== -1) {
        e.preventDefault();
        window.userKeys[activeBindCol] = e.code;
        let shortName = e.code.replace('Key', '').replace('Arrow', '');
        if (!shortName || shortName.length > 5) shortName = e.key.toUpperCase().substring(0, 3);
        keyBindBtns[activeBindCol].innerText = shortName;
        keyBindBtns[activeBindCol].classList.remove('waiting');
        activeBindCol = -1;
        return;
    }

    if (!window.isPlaying && !btnPlayGame.classList.contains('hidden') && e.code === 'Space') {
        e.preventDefault();
        btnPlayGame.click();
        return;
    }

    if (window.isPlaying && !window.isGameOver && (e.code === 'Escape' || e.code === 'KeyP' || e.key.toLowerCase() === 'p')) {
        togglePause();
        return;
    }

    if (window.isPaused || !window.isPlaying || window.isGameOver) return;

    let col = window.userKeys.indexOf(e.code);
    if (col === -1) {
        const arrowIdx = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'].indexOf(e.code);
        if (arrowIdx !== -1) col = arrowIdx;
    }
    const keyIndex = e.code;

    if (col !== -1 && !heldKeys.has(keyIndex)) {
        heldKeys.add(keyIndex);
        checkHit(col);

        if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
            window.onlineMode.conn.send({
                type: 'keydown',
                col: col
            });
        }
    }
});

window.addEventListener('keyup', e => {
    const keyIndex = e.code;
    let col = window.userKeys.indexOf(e.code);
    if (col === -1) {
        const arrowIdx = ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'].indexOf(e.code);
        if (arrowIdx !== -1) col = arrowIdx;
    }

    if (heldKeys.has(keyIndex)) {
        heldKeys.delete(keyIndex);

        if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn && col !== -1) {
            window.onlineMode.conn.send({
                type: 'keyup',
                col: col
            });
        }
    }
});


function getTimingFeedback(diff) {
    if (diff <= 0.08) return { css: 'feedback-perfect', tier: 'perfect' };
    if (diff <= 0.14) return { css: 'feedback-good', tier: 'great' };
    if (diff <= 0.20) return { css: 'feedback-good', tier: 'ok' };
    return { css: 'feedback-miss', tier: 'bad' };
}

function applyJudgement(diff, col, options = {}) {
    const showText = options.showText !== false;
    const spawnFx = options.spawnFx !== false;
    const applyHealth = options.applyHealth !== false;

    let pText = '';
    let pClass = '';

    if (diff <= 0.08) {
        score += window.pointsPerNote;
        combo++;
        countPerfect++;
        pText = 'PERFECT'; pClass = 'feedback-perfect';
        if (spawnFx) {
            spawnParticles(col * colWidth + colWidth / 2, hitZoneY, colorMap[col], splashStyle);
            if (!isAutoPlay) playClickSound(); // AutoPlay already plays it on its own logic
        }
        if (applyHealth) updateHealth(2);
    } else if (diff <= 0.14) {
        score += window.pointsPerNote * 0.8;
        combo++;
        countGreat++;
        pText = 'GREAT'; pClass = 'feedback-good';
        if (spawnFx) {
            if (splashStyle === 'stars' || splashStyle === 'sparks') spawnParticles(col * colWidth + colWidth / 2, hitZoneY, colorMap[col], splashStyle);
            if (!isAutoPlay) playClickSound();
        }
        if (applyHealth) updateHealth(1);
    } else if (diff <= 0.20) {
        score += window.pointsPerNote * 0.5;
        combo++;
        countOk++;
        pText = 'OK'; pClass = 'feedback-good';
        if (spawnFx && !isAutoPlay) playClickSound();
        if (applyHealth) updateHealth(0.5);
    } else {
        countMiss++;
        combo = 0;
        pText = 'BAD'; pClass = 'feedback-miss';
        if (applyHealth) {
            let penalty = -5;
            if (activeModes.untouchable && options.isUntouchable) penalty = -15; // Triple penalty
            updateHealth(penalty);
        }
    }

    if (combo > maxCombo) maxCombo = combo;

    scoreDisplay.innerText = Math.round(score);
    comboDisplay.innerText = combo;
    if (showText) showFeedback(pText, pClass);

    // Shooting star effect for Sand Night mode
    if (diff <= 0.20 && spawnFx) {
        const isSandNight = document.body.classList.contains('theme-cyberpunk') && window.isPlaying && !window.isGameOver && !!window.isExtremeMap;
        if (isSandNight) spawnShootingStar();
    }

    return { text: pText, css: pClass };
}

function checkHit(columnClicked) {
    if (!window.isPlaying || window.isGameOver) return;

    const currentTime = window.audioContext.currentTime - startTime;
    let hitWindow = 0.25;

    // Easier / Harder Hitbox
    if (activeModes.easier) hitWindow = 0.35;
    if (activeModes.harder) hitWindow = 0.15;

    let closestNote = null;
    let closestDiff = Infinity;

    for (let i = 0; i < window.audioMap.length; i++) {
        let note = window.audioMap[i];

        // DYNAMIC MODE FILTERING
        if (note.isDoubleClone && !activeModes.double) continue;
        if (note.isUntouchable && !activeModes.untouchable) continue;

        // Nota viva en esa columna, que no haya marcado
        if (note.active && !note.scored && note.col === columnClicked) {
            let diff = Math.abs(note.time - currentTime);
            if (diff < closestDiff && (note.time - currentTime > -hitWindow)) {
                closestDiff = diff;
                closestNote = note;
            }
        }
    }

    if (closestNote && closestDiff <= hitWindow) {
        const isHold = (closestNote.type === 'hold' || (typeof closestNote.endTime === 'number' && Number.isFinite(closestNote.endTime)));

        if (isHold) {
            closestNote.scored = true;
            closestNote.holdStarted = true;
            closestNote.holdJudged = false;
            closestNote.holdStartDiff = closestDiff;

            const timing = getTimingFeedback(closestDiff);
            showFeedback('HOLD', timing.css);
            if (timing.tier === 'perfect' || timing.tier === 'great') {
                spawnParticles(closestNote.col * colWidth + colWidth / 2, hitZoneY, colorMap[closestNote.col], splashStyle);
            }

            if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
                window.onlineMode.conn.send({
                    type: 'hold-start',
                    col: closestNote.col,
                    noteTime: closestNote.time
                });
                window.onlineMode.conn.send({
                    type: 'state',
                    score: score,
                    combo: combo,
                    health: health
                });
            }
            return;
        }

        closestNote.active = false;
        closestNote.scored = true;

        // If it was untouchable, it's a massive fail
        if (closestNote.isUntouchable) {
            countMiss++;
            combo = 0;
            showFeedback('UNTOUCHABLE!', 'feedback-miss');
            updateHealth(-25); // Triple fail penalty (roughly)

            if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
                window.onlineMode.conn.send({
                    type: 'hit',
                    col: closestNote.col,
                    diff: closestDiff,
                    tier: 'miss',
                    noteTime: closestNote.time
                });
                window.onlineMode.conn.send({
                    type: 'state',
                    score: score,
                    combo: combo,
                    health: health
                });
            }
            return;
        }

        const jud = applyJudgement(closestDiff, closestNote.col, {
            showText: true,
            spawnFx: true,
            isUntouchable: closestNote.isUntouchable
        });

        if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
            window.onlineMode.conn.send({
                type: 'hit',
                col: closestNote.col,
                diff: closestDiff,
                tier: jud.text.toLowerCase(),
                noteTime: closestNote.time
            });
            window.onlineMode.conn.send({
                type: 'state',
                score: score,
                combo: combo,
                health: health
            });
        }

    } else {
        // GHOST TAPPING
        countMiss++;
        combo = 0;
        comboDisplay.innerText = combo;
        showFeedback('MISS', 'feedback-miss');
        updateHealth(-10);

        if (window.onlineMode && window.onlineMode.active && window.onlineMode.conn) {
            window.onlineMode.conn.send({
                type: 'hit',
                col: columnClicked,
                diff: 0.3,
                tier: 'miss',
                noteTime: -1
            });
            window.onlineMode.conn.send({
                type: 'state',
                score: score,
                combo: combo,
                health: health
            });
        }
    }
}

let feedbackTimeout;
function showFeedback(text, cssClass) {
    if (!hitFeedback) return;

    hitFeedback.innerText = text;
    hitFeedback.className = 'feedback-text ' + cssClass;
    void hitFeedback.offsetWidth;
    hitFeedback.classList.add('show');

    clearTimeout(feedbackTimeout);
    feedbackTimeout = setTimeout(() => {
        hitFeedback.classList.remove('show');
    }, 500);
}

window.updateRetryStatusUI = function() {
    const statusEl = document.getElementById('mp-retry-status');
    if (!statusEl) return;

    if (window.onlineMode && window.onlineMode.active) {
        const localReady = window.onlineMode.localReadyToRetry;
        const oppReady = window.onlineMode.opponentReadyToRetry;

        if (localReady && oppReady) {
            statusEl.innerText = '¡AMBOS LISTOS! INICIANDO... (2/2)';
            statusEl.style.color = '#34d399';
            statusEl.style.textShadow = '0 0 10px rgba(52, 211, 153, 0.6)';
        } else if (localReady) {
            statusEl.innerText = 'ESPERANDO AL RIVAL... (1/2)';
            statusEl.style.color = '#fbbf24';
            statusEl.style.textShadow = '0 0 10px rgba(251, 191, 36, 0.6)';
        } else if (oppReady) {
            const oppName = window.onlineMode.opponent.name || 'EL RIVAL';
            statusEl.innerText = `¡${oppName.toUpperCase()} QUIERE REINTENTAR! (1/2)`;
            statusEl.style.color = '#60a5fa';
            statusEl.style.textShadow = '0 0 10px rgba(96, 165, 250, 0.6)';
        } else {
            statusEl.innerText = '';
        }
    } else {
        statusEl.innerText = '';
    }
};

window.checkBothReadyToRetry = function() {
    if (window.onlineMode && window.onlineMode.active) {
        if (window.onlineMode.localReadyToRetry && window.onlineMode.opponentReadyToRetry) {
            // Both ready! Hide results and start countdown!
            setTimeout(() => {
                const resultsScreen = document.getElementById('results-screen');
                if (resultsScreen) resultsScreen.classList.add('hidden');
                document.body.classList.remove('extreme-mode', 'flash-miss');

                if (window.onlineMode.role === 'host') {
                    const playBtn = document.getElementById('btn-play');
                    if (playBtn) playBtn.click();
                }
            }, 1000); // 1s delay to let the user see the (2/2) status
        }
    }
};

window.handleLocalRetryClick = function() {
    if (window.onlineMode && window.onlineMode.active) {
        window.onlineMode.localReadyToRetry = true;

        // Visual update on retry buttons
        const rBtn = document.getElementById('btn-results-retry');
        if (rBtn) {
            rBtn.disabled = true;
            rBtn.style.opacity = '0.6';
            rBtn.style.cursor = 'not-allowed';
            rBtn.innerText = 'Listo ✔';
        }

        // Send ready state to opponent
        if (window.onlineMode.conn) {
            window.onlineMode.conn.send({
                type: 'retry-ready',
                ready: true
            });
        }

        if (window.updateRetryStatusUI) window.updateRetryStatusUI();
        if (window.checkBothReadyToRetry) window.checkBothReadyToRetry();
    } else {
        // Singleplayer: restart instantly
        document.getElementById('results-screen').classList.add('hidden');
        btnPlayGame.click();
    }
};

// RESULTADOS FINALES Y RANGOS
function showResults() {
    const totalNotes = window.audioMap.length;

    // Accuracy based on judged notes
    const totalJudged = countPerfect + countGreat + countOk + countMiss;
    const accuracy = totalJudged > 0
        ? ((countPerfect * 1.0 + countGreat * 0.8 + countOk * 0.5) / totalJudged) * 100
        : 0;

    let rank = 'D';
    let rankClass = 'rank-D';

    // Rango P (Full Perfect)
    if (totalNotes > 0 && countPerfect === totalNotes) {
        rank = 'P'; rankClass = 'rank-P';
    } else if (accuracy >= 98) {
        rank = 'SS'; rankClass = 'rank-SS';
    } else if (accuracy >= 90) {
        rank = 'S'; rankClass = 'rank-S';
    } else if (accuracy >= 80) {
        rank = 'A'; rankClass = 'rank-A';
    } else if (accuracy >= 70) {
        rank = 'B'; rankClass = 'rank-B';
    } else if (accuracy >= 50) {
        rank = 'C'; rankClass = 'rank-C';
    }

    // Default Singleplayer Results Content
    const resultsContentEl = document.querySelector('.results-content');
    if (resultsContentEl) {
        resultsContentEl.innerHTML = `
            <h2 class="results-title">RESULTADOS</h2>
            <div class="results-main">
                <div id="result-rank" class="result-rank ${rankClass}">${rank}</div>
                <div class="results-stats">
                    <div class="stat-row"><span class="stat-label">PERFECT</span><span id="res-perfect" class="stat-value color-perfect">${countPerfect}</span></div>
                    <div class="stat-row"><span class="stat-label">GREAT</span><span id="res-great" class="stat-value color-great">${countGreat}</span></div>
                    <div class="stat-row"><span class="stat-label">OK</span><span id="res-ok" class="stat-value color-ok">${countOk}</span></div>
                    <div class="stat-row"><span class="stat-label">MISS</span><span id="res-miss" class="stat-value color-miss">${countMiss}</span></div>
                </div>
            </div>
            <div class="results-footer">
                <div class="footer-item">
                    <span class="footer-label">COMBO MÁXIMO</span>
                    <span id="res-max-combo" class="footer-value">${maxCombo}</span>
                </div>
                <div class="footer-item">
                    <span class="footer-label">PUNTUACIÓN TOTAL</span>
                    <span id="res-score" class="footer-value">${Math.round(score)}</span>
                </div>
            </div>
            <div class="results-actions">
                <button id="btn-results-retry" class="btn-success">REINTENTAR</button>
                <button id="btn-results-close" class="btn-primary">CONTINUAR</button>
            </div>
        `;
    }

    // Dynamic Multiplayer head-to-head injection
    if (window.onlineMode && window.onlineMode.active) {
        const opp = window.onlineMode.opponent;
        
        // Calculate opponent accuracy
        const totalOppJudged = opp.countPerfect + opp.countGreat + opp.countOk + opp.countMiss;
        const oppAccuracy = totalOppJudged > 0
            ? ((opp.countPerfect * 1.0 + opp.countGreat * 0.8 + opp.countOk * 0.5) / totalOppJudged) * 100
            : 0;
            
        let oppRank = 'D';
        let oppRankClass = 'rank-D';
        if (oppAccuracy >= 98) { oppRank = 'SS'; oppRankClass = 'rank-SS'; }
        else if (oppAccuracy >= 90) { oppRank = 'S'; oppRankClass = 'rank-S'; }
        else if (oppAccuracy >= 80) { oppRank = 'A'; oppRankClass = 'rank-A'; }
        else if (oppAccuracy >= 70) { oppRank = 'B'; oppRankClass = 'rank-B'; }
        else if (oppAccuracy >= 50) { oppRank = 'C'; oppRankClass = 'rank-C'; }
        
        let isWinner = score >= opp.score;
        if (window.onlineMode && window.onlineMode.opponentDied) {
            isWinner = true;
        } else if (window.onlineMode && window.onlineMode.localDied) {
            isWinner = false;
        }
        const resultBannerText = isWinner ? "¡VICTORIA!" : "¡DERROTA!";
        const resultBannerClass = isWinner ? "winner-banner" : "loser-banner";
        
        if (resultsContentEl) {
            resultsContentEl.innerHTML = `
                <div class="mp-results-header ${resultBannerClass}">${resultBannerText}</div>
                <div class="mp-results-versus-layout">
                    <!-- Player 1 (You) -->
                    <div class="mp-results-column left ${isWinner ? 'winner-card' : ''}">
                        <h3 class="mp-col-title">TÚ</h3>
                        <div class="mp-col-rank ${rankClass}">${rank}</div>
                        <div class="mp-col-accuracy">${accuracy.toFixed(1)}% ACC</div>
                        <div class="mp-stats-list">
                            <div class="mp-stat-item"><span class="mp-label">Puntos:</span> <span class="mp-val">${Math.round(score)}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Max Combo:</span> <span class="mp-val">${maxCombo}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Perfects:</span> <span class="mp-val color-perfect">${countPerfect}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Greats:</span> <span class="mp-val color-great">${countGreat}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Oks:</span> <span class="mp-val color-ok">${countOk}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Misses:</span> <span class="mp-val color-miss">${countMiss}</span></div>
                        </div>
                    </div>
                    
                    <!-- Versus Separator -->
                    <div class="mp-results-vs">VS</div>
                    
                    <!-- Player 2 (Opponent) -->
                    <div class="mp-results-column right ${!isWinner ? 'winner-card' : ''}">
                        <h3 class="mp-col-title">${opp.name || 'RIVAL'}</h3>
                        <div class="mp-col-rank ${oppRankClass}">${oppRank}</div>
                        <div class="mp-col-accuracy">${oppAccuracy.toFixed(1)}% ACC</div>
                        <div class="mp-stats-list">
                            <div class="mp-stat-item"><span class="mp-label">Puntos:</span> <span class="mp-val">${Math.round(opp.score)}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Max Combo:</span> <span class="mp-val">${opp.maxCombo || opp.combo}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Perfects:</span> <span class="mp-val color-perfect">${opp.countPerfect}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Greats:</span> <span class="mp-val color-great">${opp.countGreat}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Oks:</span> <span class="mp-val color-ok">${opp.countOk}</span></div>
                            <div class="mp-stat-item"><span class="mp-label">Misses:</span> <span class="mp-val color-miss">${opp.countMiss}</span></div>
                        </div>
                    </div>
                </div>
                
                <div id="mp-retry-status" class="mp-retry-status"></div>
                <div class="results-actions" style="margin-top: 1.5rem;">
                    <button id="btn-results-retry" class="btn-success">REINTENTAR</button>
                    <button id="btn-results-close" class="btn-primary">CONTINUAR</button>
                </div>
            `;
        }
    }

    // Re-bind listeners for button actions (since innerHTML replacement erases original listeners)
    const btnRetry = document.getElementById('btn-results-retry');
    const btnClose = document.getElementById('btn-results-close');
    
    if (btnRetry) {
        btnRetry.addEventListener('click', () => {
            if (typeof window.handleLocalRetryClick === 'function') {
                window.handleLocalRetryClick();
            }
        });
    }

    if (btnClose) {
        btnClose.addEventListener('click', () => {
            document.getElementById('results-screen').classList.add('hidden');
            document.body.classList.remove('extreme-mode', 'flash-miss');
            if (typeof window.resetUploaderUI === 'function') {
                window.resetUploaderUI(true);
            }
        });
    }

    if (window.updateRetryStatusUI) window.updateRetryStatusUI();
    document.getElementById('results-screen').classList.remove('hidden');

    // Al finalizar, permitir volver a jugar o subir otra
    btnPlayGame.innerText = 'Rejugar';
    btnPlayGame.classList.remove('hidden');
    btnPauseGame.classList.add('hidden');

    toggleModesEnabled(true);
}

// Botones de Resultados
document.getElementById('btn-results-retry').addEventListener('click', () => {
    if (typeof window.handleLocalRetryClick === 'function') {
        window.handleLocalRetryClick();
    }
});

document.getElementById('btn-results-close').addEventListener('click', () => {
    document.getElementById('results-screen').classList.add('hidden');
    document.body.classList.remove('extreme-mode', 'flash-miss'); // Restaurar azul al cerrar resultados
    // Mostrar la zona de subida de nuevo al cerrar resultados
    if (typeof window.resetUploaderUI === 'function') {
        window.resetUploaderUI(true);
    }
});


// BARRAS DE FONDO SIMÉTRICAS (TOTAL BACKGROUND VISUALIZER)
function drawVisualizer() {
    if (!showVisualizer || !window.isPlaying || window.isPaused || window.isGameOver) return;

    requestAnimationFrame(drawVisualizer);
    analyser.getByteFrequencyData(dataArray);

    vCtx.clearRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);

    // Dibujo Simétrico: Barras desde el centro hacia afuera
    const halfWidth = visualizerCanvas.width / 2;
    const barWidth = halfWidth / (bufferLength * 0.8); // Ajustar para cubrir mejor
    let barHeight;

    for (let i = 0; i < bufferLength; i++) {
        // --- SUPRESIÓN DE RUIDO MANUAL ---
        // Si el valor es muy bajo (ruido de fondo), lo forzamos a 0
        let val = dataArray[i];
        if (val < 15) val = 0;
        else val = (val - 15) * 1.1; // Re-escalar para mantener la fuerza

        barHeight = (val / 255) * visualizerCanvas.height * 0.45;

        const primaryColor = getComputedStyle(document.body).getPropertyValue('--primary').trim() || '#6366f1';
        const gradient = vCtx.createLinearGradient(0, visualizerCanvas.height, 0, visualizerCanvas.height - barHeight);
        gradient.addColorStop(0, `${primaryColor}0D`); // 0.05 alpha
        gradient.addColorStop(0.5, `${primaryColor}33`); // 0.2 alpha
        gradient.addColorStop(1, `${primaryColor}80`); // 0.5 alpha
        vCtx.fillStyle = gradient;

        // Derecha
        vCtx.fillRect(halfWidth + (i * barWidth), visualizerCanvas.height - barHeight, barWidth - 1, barHeight);
        // Izquierda (Espejo)
        vCtx.fillRect(halfWidth - (i * barWidth) - barWidth, visualizerCanvas.height - barHeight, barWidth - 1, barHeight);
    }
}

// THEME SYSTEM LOGIC
if (btnThemeMenu) {
    btnThemeMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        if (themeMenu) themeMenu.classList.toggle('collapsed');
    });
}

// Remove the global document click listener as the sidebar is now persistent

themeOpts.forEach(opt => {
    opt.addEventListener('click', () => {
        const theme = opt.dataset.theme;

        // Remove current themes
        document.body.classList.remove('theme-heaven', 'theme-cyberpunk', 'theme-sunflower');
        themeOpts.forEach(o => o.classList.remove('active'));

        // Apply new theme
        if (theme !== 'default') {
            document.body.classList.add(`theme-${theme}`);
        }
        opt.classList.add('active');

        // Reset all theme particle systems
        sandParticles = [];
        rainParticles = [];
        shootingStars = [];
        resetSunflowerStorm();
        roadCars = [];
        lastSandComboTrigger = 0;
        
        // Re-init background arrays depending on selected theme
        if (theme === 'heaven') initClouds();
        if (theme === 'cyberpunk') { initPyramids(); initDunes(); }
        if (theme === 'sunflower') initSunflowers(true);

        // Update colorMap based on new CSS variables
        updateColorMapFromCSS();
        saveSettings();
    });
});

function updateColorMapFromCSS() {
    const style = getComputedStyle(document.body);
    window.colorMap = [
        style.getPropertyValue('--color-lane-1').trim(),
        style.getPropertyValue('--color-lane-2').trim(),
        style.getPropertyValue('--color-lane-3').trim(),
        style.getPropertyValue('--color-lane-4').trim()
    ];
}

// Initial sync
updateColorMapFromCSS();

// ============================================================
// THEME BACKGROUND ENGINE — v2 (Realistic Parallax Clouds)
// ============================================================
const themeCanvas = document.getElementById('theme-canvas');
const tCtxBg = themeCanvas ? themeCanvas.getContext('2d') : null;

// --- Sand Particle System (Shifting Sand) ---
let sandParticles = [];
let lastSandComboTrigger = 0;

function spawnSandStorm() {
    for (let i = 0; i < 350; i++) {
        sandParticles.push({
            x: -20 + Math.random() * (window.innerWidth + 40),
            y: Math.random() * window.innerHeight,
            vx: 1.8 + Math.random() * 4,
            vy: -0.2 + Math.random() * 1.0,
            size: 0.8 + Math.random() * 2.8,
            alpha: 0.35 + Math.random() * 0.55,
            life: 1.0,
            decay: 0.001 + Math.random() * 0.0025
        });
    }
}

// --- Cloud Layers for Parallax ---
// Layer 0 = far (slow, small, faint)   speedMult 0.12
// Layer 1 = mid (medium)               speedMult 0.40
// Layer 2 = near (fast, large, vivid)  speedMult 1.00
const LAYER_CFG = [
    { count: 18, minW: 90, maxW: 160, minA: 0.20, maxA: 0.38, speedMult: 0.12 },
    { count: 14, minW: 150, maxW: 270, minA: 0.45, maxA: 0.62, speedMult: 0.40 },
    { count: 10, minW: 230, maxW: 400, minA: 0.65, maxA: 0.85, speedMult: 1.00 }
];

let cloudLayers = [[], [], []];

// --- Pyramid Parallax (Shifting Sand) ---
let pyramidLayers = [[], [], [], []];
const PYRAMID_LAYER_CFG = [
    { count: 4, size: 150, speed: 0.05, light: '#b8a478', shadow: '#8a7850', mid: '#a08b60' }, // Very distant
    { count: 3, size: 280, speed: 0.12, light: '#c5b085', shadow: '#9a855a', mid: '#b09b70' }, // Distant
    { count: 2, size: 450, speed: 0.25, light: '#dcc69a', shadow: '#b29d71', mid: '#c7b185' }, // Mid-range
    { count: 1, size: 700, speed: 0.45, light: '#e8d4a9', shadow: '#bcab7d', mid: '#d2bf93' }  // "Hero" pyramid
];

let duneLayers = [];
function initDunes() {
    const W = window.innerWidth;
    duneLayers = [
        { y: 0.74, speed: 0.08, color: '#3d2b1a', ripples: [], amp: 14, freq: 0.0042, phase: Math.random() * Math.PI * 2, scroll: 0 }, // Far dunes
        { y: 0.82, speed: 0.25, color: '#5c432d', ripples: [], amp: 26, freq: 0.0034, phase: Math.random() * Math.PI * 2, scroll: 0 }, // Mid dunes
        { y: 0.90, speed: 0.60, color: '#7a5c3e', ripples: [], amp: 38, freq: 0.0027, phase: Math.random() * Math.PI * 2, scroll: 0 }, // Near dunes
        { y: 0.97, speed: 1.10, color: '#96744a', ripples: [], amp: 22, freq: 0.0032, phase: Math.random() * Math.PI * 2, scroll: 0 }  // Foreground floor
    ];
    duneLayers.forEach((d, di) => {
        const rippleCount = 10 + di * 10;
        for (let i = 0; i < rippleCount; i++) {
            d.ripples.push({
                x: Math.random() * W,
                yOff: 10 + Math.random() * 80,
                w: 80 + Math.random() * 250,
                h: 1.5 + Math.random() * 4,
                alpha: 0.03 + Math.random() * 0.08
            });
        }
    });
}

function initPyramids() {
    const W = window.innerWidth;
    pyramidLayers = [[], [], [], []];
    PYRAMID_LAYER_CFG.forEach((cfg, li) => {
        for (let i = 0; i < cfg.count; i++) {
            pyramidLayers[li].push({
                x: Math.random() * W * 1.5,
                size: cfg.size * (0.9 + Math.random() * 0.4),
                speed: cfg.speed,
                offset: Math.random() * 0.3 // Randomize peak shift
            });
        }
    });
}

let sunflowerCanvases = [];
let sunflowerForeground = [];
let sunflowerPatterns = [];
let sunflowerPatternMeta = [];
let sunflowerScrollX = [];
let sunflowerPatternKey = '';
let roadCars = [];
let sunflowerCloudPattern = null;
let sunflowerCloudMeta = null;
let sunflowerCloudScrollX = 0;
let sunflowerCloudKey = '';
let sunflowerPoles = [];
let sunflowerPolesKey = '';
let sunflowerRainParticles = [];
let sunflowerGlowParticles = [];
let sunflowerLightningBolts = [];
let sunflowerNextLightningTime = 0;
let sunflowerLightningFlash = 0;
let sunflowerSkyGrad = null;
let sunflowerSunGrad = null;
let sunflowerGradKey = '';

const SUNFLOWER_SPRITE_W = 180;
const SUNFLOWER_SPRITE_H = 270;

const SUNFLOWER_CLOUD_CFG = {
    tileHFrac: 0.20,
    yTopFrac: 0.30,
    speed: 0.22,
    alpha: 0.95
};

const SUNFLOWER_POLE_CFG = {
    count: 3,
    baseY: 0.63,
    minHFrac: 0.20,
    maxHFrac: 0.30,
    speed: 0.10
};

const SUNFLOWER_LAYER_CFG = [
    { count: 70, speed: 0.35, scaleMin: 0.18, scaleMax: 0.28, baseY: 0.66 }, // Back layer (pattern)
    { count: 56, speed: 0.65, scaleMin: 0.30, scaleMax: 0.42, baseY: 0.72 }, // Mid-back (pattern)
    { count: 40, speed: 1.05, scaleMin: 0.46, scaleMax: 0.60, baseY: 0.80 }, // Mid (pattern)
    { count: 26, speed: 1.55, scaleMin: 0.72, scaleMax: 0.90, baseY: 0.87 }, // Near (pattern)
    { count: 0, speed: 2.20, isRoad: true, baseY: 0.88 }, // Road layer
    { count: 9, speed: 3.40, scaleMin: 1.35, scaleMax: 1.85, baseY: 1.15, isForeground: true } // Foreground overlapping
];

function mulberry32(seed) {
    let a = seed >>> 0;
    return function rand() {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function generateSunflowerCanvas(seed = 1) {
    const w = SUNFLOWER_SPRITE_W;
    const h = SUNFLOWER_SPRITE_H;
    const oc = document.createElement('canvas');
    oc.width = w;
    oc.height = h;
    const ctx = oc.getContext('2d');

    const rand = mulberry32(seed);
    const cx = w * 0.5;
    const headY = h * 0.34;
    const headR = w * 0.18;

    // --- Stem (slightly curved) ---
    const stemGrad = ctx.createLinearGradient(cx, headY, cx, h);
    stemGrad.addColorStop(0, '#2f7a33');
    stemGrad.addColorStop(1, '#1f4d21');
    ctx.strokeStyle = stemGrad;
    ctx.lineWidth = Math.max(4, Math.round(w * 0.06));
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + w * 0.02, headY + headR * 0.7);
    ctx.bezierCurveTo(cx + w * 0.10, headY + h * 0.35, cx - w * 0.05, h * 0.80, cx + w * 0.01, h);
    ctx.stroke();

    // --- Leaves (two bezier teardrops) ---
    function drawLeaf(side = -1) {
        const leafW = w * (0.20 + rand() * 0.05);
        const leafH = h * (0.10 + rand() * 0.04);
        const lx = cx + side * w * (0.12 + rand() * 0.03);
        const ly = headY + h * (0.34 + rand() * 0.08);

        const leafGrad = ctx.createLinearGradient(lx, ly - leafH, lx + side * leafW, ly + leafH);
        leafGrad.addColorStop(0, '#3aa33f');
        leafGrad.addColorStop(1, '#1b5e20');

        ctx.fillStyle = leafGrad;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.quadraticCurveTo(lx + side * leafW * 0.9, ly - leafH * 0.9, lx + side * leafW, ly);
        ctx.quadraticCurveTo(lx + side * leafW * 0.7, ly + leafH * 0.9, lx, ly);
        ctx.fill();

        // Midrib
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.quadraticCurveTo(lx + side * leafW * 0.55, ly, lx + side * leafW * 0.95, ly);
        ctx.stroke();
    }
    drawLeaf(-1);
    drawLeaf(1);

    // --- Petals (gradient per petal for volume) ---
    const petals = 18 + Math.floor(rand() * 3);
    for (let i = 0; i < petals; i++) {
        const angle = (Math.PI * 2 * i) / petals + (rand() - 0.5) * 0.08;
        const petalLen = w * (0.34 + rand() * 0.08);
        const petalW = w * (0.10 + rand() * 0.03);

        ctx.save();
        ctx.translate(cx, headY);
        ctx.rotate(angle);
        ctx.translate(0, headR * 0.25);

        const g = ctx.createLinearGradient(0, 0, 0, petalLen);
        g.addColorStop(0, '#b45309'); // darker base
        g.addColorStop(0.4, '#f59e0b');
        g.addColorStop(1, '#fde047'); // bright tip
        ctx.fillStyle = g;

        ctx.beginPath();
        ctx.ellipse(0, petalLen * 0.55, petalW * 0.55, petalLen * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();

        // Subtle edge highlight
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
    }

    // --- Center disc (radial gradient + seed texture) ---
    const diskGrad = ctx.createRadialGradient(cx, headY, headR * 0.15, cx, headY, headR * 1.15);
    diskGrad.addColorStop(0, '#7c2d12');
    diskGrad.addColorStop(0.7, '#431407');
    diskGrad.addColorStop(1, '#2a0a04');
    ctx.fillStyle = diskGrad;
    ctx.beginPath();
    ctx.arc(cx, headY, headR * 1.05, 0, Math.PI * 2);
    ctx.fill();

    // Seeds (Vogel model / Fermat spiral feel)
    const seedCount = 110;
    const golden = Math.PI * (3 - Math.sqrt(5)); // golden angle
    ctx.fillStyle = 'rgba(254, 240, 138, 0.14)';
    for (let n = 0; n < seedCount; n++) {
        const r = Math.sqrt(n / seedCount) * (headR * 0.95);
        const a = n * golden;
        const sx = cx + r * Math.cos(a);
        const sy = headY + r * Math.sin(a);
        const s = 0.9 + rand() * 0.8;
        ctx.beginPath();
        ctx.arc(sx, sy, s, 0, Math.PI * 2);
        ctx.fill();
    }

    // Outer ring shadow for depth
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, headY, headR * 1.05, 0, Math.PI * 2);
    ctx.stroke();

    return oc;
}

function buildSunflowerPatterns(tileW, tileH, variants, layerCfg, seed) {
    if (!tCtxBg) return { pattern: null, tile: null };

    const oc = document.createElement('canvas');
    oc.width = tileW;
    oc.height = tileH;
    const ctx = oc.getContext('2d');

    // Keep background transparent; only sunflowers are drawn
    const rand = mulberry32(seed);
    const count = layerCfg.count;
    for (let i = 0; i < count && sunflowerRainParticles.length < 900; i++) {
        const scale = layerCfg.scaleMin + rand() * (layerCfg.scaleMax - layerCfg.scaleMin);
        const sprite = variants[Math.floor(rand() * variants.length)] || variants[0];
        const sw = SUNFLOWER_SPRITE_W * scale;
        const sh = SUNFLOWER_SPRITE_H * scale;

        const x = Math.floor(rand() * (tileW + sw)) - Math.floor(sw);
        const jitter = (rand() - 0.5) * Math.min(70, tileH * 0.22);
        const y = Math.floor(tileH - sh + jitter);

        ctx.drawImage(sprite, x, y, Math.max(1, Math.floor(sw)), Math.max(1, Math.floor(sh)));
    }

    const pattern = tCtxBg.createPattern(oc, 'repeat-x');
    return { pattern, tile: oc };
}

function buildSunsetCloudPattern(tileW, tileH, seed = 777) {
    if (!tCtxBg) return { pattern: null, tile: null };

    const oc = document.createElement('canvas');
    oc.width = tileW;
    oc.height = tileH;
    const ctx = oc.getContext('2d');

    const rand = mulberry32(seed);
    ctx.clearRect(0, 0, tileW, tileH);

    const canFilter = typeof ctx.filter === 'string';

    // Base fluffy bank (soft, large blobs)
    if (canFilter) ctx.filter = 'blur(14px)';
    for (let i = 0; i < 34; i++) {
        const x = rand() * tileW;
        const y = tileH * (0.52 + rand() * 0.30);
        const r = tileH * (0.14 + rand() * 0.34);
        const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(0.45, 'rgba(255,241,226,0.55)');
        g.addColorStop(1, 'rgba(255,241,226,0)');
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    // Highlights (less blur, warmer edges)
    if (canFilter) ctx.filter = 'blur(6px)';
    for (let i = 0; i < 14; i++) {
        const x = rand() * tileW;
        const y = tileH * (0.50 + rand() * 0.25);
        const r = tileH * (0.08 + rand() * 0.22);
        const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.55, 'rgba(255,220,200,0.35)');
        g.addColorStop(1, 'rgba(255,220,200,0)');
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    if (canFilter) ctx.filter = 'none';
    ctx.globalAlpha = 1;

    // Feather edges so it blends into the sky
    ctx.globalCompositeOperation = 'destination-in';
    const fade = ctx.createLinearGradient(0, 0, 0, tileH);
    fade.addColorStop(0, 'rgba(255,255,255,0)');
    fade.addColorStop(0.18, 'rgba(255,255,255,0.85)');
    fade.addColorStop(0.82, 'rgba(255,255,255,0.92)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, tileW, tileH);
    ctx.globalCompositeOperation = 'source-over';

    const pattern = tCtxBg.createPattern(oc, 'repeat-x');
    return { pattern, tile: oc };
}

function resetSunflowerStorm() {
    sunflowerRainParticles = [];
    sunflowerGlowParticles = [];
    sunflowerLightningBolts = [];
    sunflowerNextLightningTime = 0;
    sunflowerLightningFlash = 0;
}

function spawnSunflowerStormRain(count, glowCount) {
    const W = window.innerWidth;
    const H = window.innerHeight;

    for (let i = 0; i < count; i++) {
        sunflowerRainParticles.push({
            x: Math.random() * (W + 260) - 130,
            y: -80 - Math.random() * H * 0.25,
            len: 25 + Math.random() * 40,
            speed: 20 + Math.random() * 22,
            wind: -7 - Math.random() * 6,
            alpha: 0.15 + Math.random() * 0.25,
            width: 1 + Math.random() * 1.4
        });
    }

    for (let i = 0; i < glowCount && sunflowerGlowParticles.length < 80; i++) {
        sunflowerGlowParticles.push({
            x: Math.random() * W,
            y: -60 - Math.random() * H * 0.15,
            size: 38 + Math.random() * 95,
            vx: -1.6 - Math.random() * 2.4,
            vy: 3.2 + Math.random() * 7.5,
            alpha: 0.035 + Math.random() * 0.08,
            life: 0.7 + Math.random() * 0.4,
            decay: 0.006 + Math.random() * 0.006
        });
    }
}

function spawnSunflowerLightning(W, H) {
    const startX = W * (0.18 + Math.random() * 0.64);
    const endY = H * (0.46 + Math.random() * 0.20);
    const segments = 8 + Math.floor(Math.random() * 5);
    const points = [{ x: startX, y: -20 }];

    for (let i = 1; i <= segments; i++) {
        const t = i / segments;
        points.push({
            x: startX + (Math.random() - 0.5) * W * 0.12 * t,
            y: -20 + endY * t
        });
    }

    const branches = [];
    for (let i = 2; i < points.length - 2; i += 2) {
        if (Math.random() < 0.62) {
            const base = points[i];
            const dir = Math.random() > 0.5 ? 1 : -1;
            branches.push([
                base,
                { x: base.x + dir * (28 + Math.random() * 70), y: base.y + 24 + Math.random() * 45 },
                { x: base.x + dir * (55 + Math.random() * 110), y: base.y + 54 + Math.random() * 70 }
            ]);
        }
    }

    sunflowerLightningBolts.push({
        points,
        branches,
        life: 1,
        decay: 0.055 + Math.random() * 0.02
    });
    sunflowerLightningFlash = 1;
}

function initSunflowers(forceRebuild = false) {
    if (!tCtxBg) return;

    // Sprites (a few variants to reduce obvious repetition)
    if (sunflowerCanvases.length === 0) {
        sunflowerCanvases.push(generateSunflowerCanvas(1));
        sunflowerCanvases.push(generateSunflowerCanvas(2));
        sunflowerCanvases.push(generateSunflowerCanvas(3));

        // Pre-render a blurred variant for foreground overlap
        const blurred = document.createElement('canvas');
        blurred.width = SUNFLOWER_SPRITE_W;
        blurred.height = SUNFLOWER_SPRITE_H;
        const bCtx = blurred.getContext('2d');
        bCtx.filter = 'blur(4px)';
        bCtx.drawImage(sunflowerCanvases[0], 0, 0);
        bCtx.filter = 'none';
        sunflowerCanvases.push(blurred);
    }

    const W = window.innerWidth;
    const H = window.innerHeight;
    const key = `${W}x${H}`;
    const expectedCloudKey = `cloud:${W}x${H}`;
    const expectedPolesKey = `poles:${W}x${H}`;
    if (!forceRebuild &&
        sunflowerPatternKey === key &&
        sunflowerPatterns.length > 0 &&
        sunflowerCloudPattern && sunflowerCloudMeta && sunflowerCloudKey === expectedCloudKey &&
        sunflowerPoles && sunflowerPoles.length > 0 && sunflowerPolesKey === expectedPolesKey) {
        return;
    }

    sunflowerPatternKey = key;
    sunflowerPatterns = [];
    sunflowerPatternMeta = [];
    sunflowerScrollX = [];
    sunflowerForeground = [];
    roadCars = [];
    sunflowerCloudPattern = null;
    sunflowerCloudMeta = null;
    sunflowerCloudScrollX = 0;
    sunflowerCloudKey = '';
    sunflowerPoles = [];
    sunflowerPolesKey = '';
    sunflowerSkyGrad = null;
    sunflowerSunGrad = null;
    sunflowerGradKey = '';

    const baseTileW = Math.min(2048, Math.max(768, Math.ceil(W * 1.15)));

    // Build patterns for layers 0-3, keep road dynamic, foreground as a small sprite set
    SUNFLOWER_LAYER_CFG.forEach((cfg, li) => {
        if (cfg.isRoad || cfg.isForeground) return;

        const tileH = Math.ceil(SUNFLOWER_SPRITE_H * cfg.scaleMax + Math.min(90, H * 0.10));
        const baseY = Math.floor(H * cfg.baseY);
        const yTop = Math.floor(baseY - tileH);

        const variants = sunflowerCanvases.slice(0, 3);
        const built = buildSunflowerPatterns(baseTileW, tileH, variants, cfg, 1000 + li * 777);

        sunflowerPatterns[li] = built.pattern;
        sunflowerPatternMeta[li] = { tileW: baseTileW, tileH, yTop, baseY };
        sunflowerScrollX[li] = Math.floor(Math.random() * baseTileW);
    });

    // Foreground sparse sprites (still cheap: 9 drawImage per frame max)
    const fgIdx = SUNFLOWER_LAYER_CFG.findIndex(c => c.isForeground);
    if (fgIdx >= 0) {
        const cfg = SUNFLOWER_LAYER_CFG[fgIdx];
        for (let i = 0; i < cfg.count; i++) {
            sunflowerForeground.push({
                x: Math.random() * W * 1.4,
                scale: cfg.scaleMin + Math.random() * (cfg.scaleMax - cfg.scaleMin),
                yOff: (Math.random() - 0.5) * H * 0.06,
                speed: cfg.speed * (0.9 + Math.random() * 0.2)
            });
        }
    }

    // Horizon cloud band pattern (pre-rendered, repeat-x)
    const cloudKey = `cloud:${W}x${H}`;
    if (forceRebuild || sunflowerCloudKey !== cloudKey || !sunflowerCloudPattern) {
        sunflowerCloudKey = cloudKey;
        const tileW = Math.min(2048, Math.max(1024, Math.ceil(W * 1.15)));
        const tileH = Math.max(140, Math.floor(H * SUNFLOWER_CLOUD_CFG.tileHFrac));
        const built = buildSunsetCloudPattern(tileW, tileH, 424242 + Math.floor(W * 3 + H * 7));
        sunflowerCloudPattern = built.pattern;
        sunflowerCloudMeta = { tileW, tileH, yTop: Math.floor(H * SUNFLOWER_CLOUD_CFG.yTopFrac) };
        sunflowerCloudScrollX = Math.floor(Math.random() * tileW);
    }

    // Power poles (sparse, far distance)
    const polesKey = `poles:${W}x${H}`;
    if (forceRebuild || sunflowerPolesKey !== polesKey) {
        sunflowerPolesKey = polesKey;
        sunflowerPoles = [];
        const rand = mulberry32(101010 + Math.floor(W * 13 + H * 17));
        const count = SUNFLOWER_POLE_CFG.count;
        for (let i = 0; i < count; i++) {
            const x = rand() * (W * 1.2);
            const hFrac = SUNFLOWER_POLE_CFG.minHFrac + rand() * (SUNFLOWER_POLE_CFG.maxHFrac - SUNFLOWER_POLE_CFG.minHFrac);
            sunflowerPoles.push({
                x,
                yBase: H * SUNFLOWER_POLE_CFG.baseY + (rand() - 0.5) * H * 0.02,
                h: H * hFrac,
                w: 5 + rand() * 4,
                cross: 55 + rand() * 40,
                lean: (rand() - 0.5) * Math.min(22, H * 0.02)
            });
        }
    }
}

function initThemeAssets() {
    // Initialize lightweight defaults; heavier assets are initialized when the theme is selected.
    initClouds();
    initPyramids();
    if (document.body.classList.contains('theme-cyberpunk')) initDunes();
    if (document.body.classList.contains('theme-sunflower')) initSunflowers(false);
}

// Pre-render a single cloud to an offscreen canvas for performance
function prerenderCloud(baseW, alpha) {
    const pad = 120;                        // generous padding so nothing gets clipped
    const cw = Math.ceil(baseW * 3.2 + pad * 2);
    const ch = Math.ceil(baseW * 1.3 + pad * 2);

    const oc = document.createElement('canvas');
    oc.width = cw;
    oc.height = ch;
    const ox = oc.getContext('2d');

    const cx = cw / 2;
    const cy = ch * 0.62; // anchor point: flat bottom sits here

    // ---- Build puff catalogue ----
    const puffs = [];

    // 1) WISPY TENDRILS — very faint, scattered far out
    const wispN = 18 + Math.floor(Math.random() * 10);
    for (let i = 0; i < wispN; i++) {
        puffs.push({
            x: (Math.random() - 0.5) * baseW * 2.4,
            y: (Math.random() - 0.4) * baseW * 0.9,
            rx: baseW * (0.04 + Math.random() * 0.14),
            ry: baseW * (0.03 + Math.random() * 0.09),
            t: 'wisp'
        });
    }

    // 2) WIDE BODY ELLIPSES — flat, overlapping base
    for (let b = 0; b < 4; b++) {
        puffs.push({
            x: (Math.random() - 0.5) * baseW * 0.35,
            y: baseW * 0.04 * b,
            rx: baseW * (0.55 + Math.random() * 0.20),
            ry: baseW * (0.26 + Math.random() * 0.09),
            t: 'body'
        });
    }

    // 3) SECONDARY FILL PUFFS — medium bumps bridging towers
    const secN = 10 + Math.floor(Math.random() * 7);
    for (let i = 0; i < secN; i++) {
        puffs.push({
            x: (Math.random() - 0.5) * baseW * 1.6,
            y: -(baseW * (0.04 + Math.random() * 0.32)),
            rx: baseW * (0.07 + Math.random() * 0.20),
            ry: baseW * (0.06 + Math.random() * 0.16),
            t: 'secondary'
        });
    }

    // 4) CUMULUS TOWERS — tallest puffs, height follows an arch across the cloud
    const towerN = 7 + Math.floor(Math.random() * 5);
    for (let i = 0; i < towerN; i++) {
        const frac = (i / (towerN - 1)) - 0.5;          // −0.5 … +0.5
        const hf = 1 - Math.abs(frac) * 0.75;          // taller in center
        const xOff = frac * baseW * 1.45 + (Math.random() - 0.5) * baseW * 0.12;
        const yOff = -(baseW * (0.22 + Math.random() * 0.50) * hf);
        const r = baseW * (0.20 + Math.random() * 0.28) * (0.55 + hf * 0.45);
        puffs.push({ x: xOff, y: yOff, rx: r, ry: r * (0.78 + Math.random() * 0.22), t: 'tower' });
    }

    // 5) FINE DETAIL PUFFS — tiny, high on top for texture
    const detN = 12 + Math.floor(Math.random() * 8);
    for (let i = 0; i < detN; i++) {
        puffs.push({
            x: (Math.random() - 0.5) * baseW * 1.3,
            y: -(baseW * (0.30 + Math.random() * 0.40)),
            rx: baseW * (0.03 + Math.random() * 0.10),
            ry: baseW * (0.025 + Math.random() * 0.08),
            t: 'detail'
        });
    }

    // Draw order: wisps → body → secondary → towers → detail
    const Z = { wisp: 0, body: 1, secondary: 2, tower: 3, detail: 4 };
    puffs.sort((a, b) => Z[a.t] - Z[b.t]);

    // ---- Underside shadow ----
    const shadowGrad = ox.createLinearGradient(0, cy - baseW * 0.12, 0, cy + baseW * 0.38);
    shadowGrad.addColorStop(0.0, 'rgba(140,162,200, 0)');
    shadowGrad.addColorStop(0.4, 'rgba(115,138,180, 0.32)');
    shadowGrad.addColorStop(0.8, 'rgba( 95,120,165, 0.14)');
    shadowGrad.addColorStop(1.0, 'rgba( 85,110,155, 0)');
    ox.fillStyle = shadowGrad;
    ox.fillRect(0, cy - baseW * 0.12, cw, baseW * 0.55);

    // ---- Draw puffs ----
    puffs.forEach(p => {
        const gx = cx + p.x;
        const gy = cy + p.y;
        const gr = Math.max(p.rx, p.ry) * 1.18;

        let stops;
        switch (p.t) {
            case 'wisp':
                stops = [[0, 'rgba(255,255,255,0.55)'], [0.45, 'rgba(240,248,255,0.25)'],
                [0.75, 'rgba(220,238,255,0.08)'], [1, 'rgba(200,225,245,0)']];
                break;
            case 'body':
                stops = [[0, 'rgba(255,255,255,0.95)'], [0.28, 'rgba(252,254,255,0.88)'],
                [0.55, 'rgba(238,248,255,0.62)'], [0.78, 'rgba(218,236,252,0.28)'],
                [1, 'rgba(200,225,245,0)']];
                break;
            default: // secondary, tower, detail
                stops = [[0, 'rgba(255,255,255,0.97)'], [0.22, 'rgba(253,255,255,0.90)'],
                [0.48, 'rgba(242,251,255,0.68)'], [0.72, 'rgba(224,240,255,0.32)'],
                [0.90, 'rgba(208,230,250,0.10)'], [1, 'rgba(200,225,245,0)']];
        }

        // Offset inner focal point slightly upward for volumetric illusion
        const grad = ox.createRadialGradient(gx, gy - gr * 0.14, gr * 0.04, gx, gy, gr);
        stops.forEach(([s, c]) => grad.addColorStop(s, c));
        ox.fillStyle = grad;
        ox.beginPath();
        ox.ellipse(gx, gy, p.rx, p.ry, 0, 0, Math.PI * 2);
        ox.fill();
    });

    // ---- Sun highlight (top-right) ----
    const hl = ox.createRadialGradient(
        cx + baseW * 0.12, cy - baseW * 0.38, 0,
        cx, cy - baseW * 0.18, baseW * 0.60
    );
    hl.addColorStop(0, 'rgba(255,255,255, 0.48)');
    hl.addColorStop(0.4, 'rgba(255,255,255, 0.18)');
    hl.addColorStop(1, 'rgba(255,255,255, 0)');
    ox.fillStyle = hl;
    ox.beginPath();
    ox.ellipse(cx + baseW * 0.07, cy - baseW * 0.28, baseW * 0.56, baseW * 0.34, 0, 0, Math.PI * 2);
    ox.fill();

    // ---- Inner volumetric glow ----
    const ig = ox.createRadialGradient(cx, cy - baseW * 0.08, 0, cx, cy, baseW * 0.48);
    ig.addColorStop(0, 'rgba(255,255,255, 0.14)');
    ig.addColorStop(1, 'rgba(255,255,255, 0)');
    ox.fillStyle = ig;
    ox.fillRect(0, 0, cw, ch);

    return { canvas: oc, w: cw, h: ch, alpha };
}

function makeCloud(layerIdx, startAtTop = false) {
    const cfg = LAYER_CFG[layerIdx];
    const baseW = cfg.minW + Math.random() * (cfg.maxW - cfg.minW);
    const alpha = cfg.minA + Math.random() * (cfg.maxA - cfg.minA);
    const pre = prerenderCloud(baseW, alpha);
    const maxY = window.innerHeight * 0.88;

    return {
        x: Math.random() * (window.innerWidth + pre.w) - pre.w * 0.5,
        y: startAtTop ? -(pre.h + Math.random() * 300) : Math.random() * maxY,
        pre,
        baseSpeed: 0.18 + Math.random() * 0.20,
        speedMult: cfg.speedMult
    };
}

function initClouds() {
    cloudLayers = [[], [], []];
    LAYER_CFG.forEach((cfg, li) => {
        for (let i = 0; i < cfg.count; i++) {
            cloudLayers[li].push(makeCloud(li, false));
        }
    });
}

// --- Rain Particles (Heaven Storm) ---
let rainParticles = [];

function spawnRainBurst(count) {
    for (let i = 0; i < count; i++) {
        rainParticles.push({
            x: Math.random() * (window.innerWidth + 200) - 100,
            y: -20 - Math.random() * window.innerHeight * 0.3,
            len: 18 + Math.random() * 28,
            speed: 14 + Math.random() * 10,
            alpha: 0.25 + Math.random() * 0.45,
            wind: 1.5 + Math.random() * 2  // slight horizontal drift
        });
    }
}

let starCanvas = null;
let shootingStars = [];

function spawnShootingStar() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const fromTop = Math.random() > 0.5;
    shootingStars.push({
        x: fromTop ? Math.random() * W : W + Math.random() * 200,
        y: fromTop ? -Math.random() * 100 : Math.random() * H * 0.4,
        vx: -15 - Math.random() * 15, // Fast left
        vy: 8 + Math.random() * 8,    // Fast down
        life: 1.0,
        decay: 0.02 + Math.random() * 0.03,
        size: 1 + Math.random() * 1.5
    });
}

function generateStarfield(w, h) {
    const oc = document.createElement('canvas');
    oc.width = w;
    oc.height = h;
    const ctx = oc.getContext('2d');

    // Milky Way Base (subtle blueish/purple dust)
    ctx.globalCompositeOperation = 'source-over';
    const dustColors = ['rgba(30, 60, 150, 0.08)', 'rgba(60, 20, 100, 0.05)', 'rgba(20, 80, 120, 0.06)'];
    for(let i=0; i<6; i++) {
        const cx = w * 0.2 + Math.random() * w * 0.6;
        const cy = h * 0.1 + Math.random() * h * 0.4;
        const r = 300 + Math.random() * 500;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, dustColors[i % dustColors.length]);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
    }

    // Stars
    for (let i = 0; i < 400; i++) {
        const sx = Math.random() * w;
        const sy = Math.random() * h * 0.76; // Above horizon
        const sSize = Math.random() * 1.5 + 0.5;
        const opacity = Math.random() * 0.8 + 0.2;
        
        ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`;
        if (Math.random() > 0.8) {
            ctx.fillStyle = `rgba(180, 210, 255, ${opacity})`; // blueish star
        } else if (Math.random() > 0.8) {
            ctx.fillStyle = `rgba(255, 210, 180, ${opacity})`; // reddish star
        }
        
        // Add glow for larger stars
        if (sSize > 1.2) {
            ctx.shadowBlur = 4;
            ctx.shadowColor = '#fff';
        } else {
            ctx.shadowBlur = 0;
        }

        ctx.beginPath();
        ctx.arc(sx, sy, sSize, 0, Math.PI * 2);
        ctx.fill();
    }
    
    ctx.shadowBlur = 0;
    return oc;
}

// --- Main Theme Background Loop ---
function drawThemeBackground() {
    if (!tCtxBg || !themeCanvas) { requestAnimationFrame(drawThemeBackground); return; }

    const W = window.innerWidth;
    const H = window.innerHeight;
    if (themeCanvas.width !== W) themeCanvas.width = W;
    if (themeCanvas.height !== H) themeCanvas.height = H;
    tCtxBg.clearRect(0, 0, W, H);

    const isHeavenly = document.body.classList.contains('theme-heaven');
    const isSand = document.body.classList.contains('theme-cyberpunk');
    const isSunflower = document.body.classList.contains('theme-sunflower');
    const playing = window.isPlaying && !window.isPaused && !window.isGameOver;
    const isExtreme = !!window.isExtremeMap;

    // Storm progression (0 = clear, 1 = full storm)
    let stormT = 0;
    const rainActive = isExtreme && window.stormRainStartTime != null &&
        window.audioContext && window.audioContext.currentTime >= window.stormRainStartTime;
    if (rainActive) {
        const elapsed = window.audioContext.currentTime - window.stormRainStartTime;
        stormT = Math.min(1, elapsed / 6); // 6s fade-in to full storm
    }

    if (isHeavenly) {
        // Sky: interpolate from clear blue → dark stormy grey
        const r1 = Math.round(10 + stormT * (50 - 10));
        const g1 = Math.round(130 + stormT * (55 - 130));
        const b1 = Math.round(210 + stormT * (65 - 210));
        const r2 = Math.round(56 + stormT * (40 - 56));
        const g2 = Math.round(172 + stormT * (45 - 172));
        const b2 = Math.round(236 + stormT * (50 - 236));

        const skyGrad = tCtxBg.createLinearGradient(0, 0, 0, H);
        skyGrad.addColorStop(0, `rgba(${r1},${g1},${b1}, 0.80)`);
        skyGrad.addColorStop(0.6, `rgba(${r2},${g2},${b2}, 0.55)`);
        skyGrad.addColorStop(1, `rgba(186, 230, 253, ${0.28 - stormT * 0.22})`);
        tCtxBg.fillStyle = skyGrad;
        tCtxBg.fillRect(0, 0, W, H);

        // Parallax clouds
        const fallMult = playing ? (window.fallSpeed || 3.0) / 3.0 : 0;
        cloudLayers.forEach((layer, li) => {
            for (let i = layer.length - 1; i >= 0; i--) {
                const c = layer[i];
                c.y += c.baseSpeed * c.speedMult * fallMult * 1.6;
                if (c.y > H + c.pre.h + 20) {
                    layer.splice(i, 1);
                    layer.push(makeCloud(li, true));
                    continue;
                }
                tCtxBg.globalAlpha = c.pre.alpha;
                tCtxBg.drawImage(c.pre.canvas, c.x - c.pre.w / 2, c.y);
            }
        });
        tCtxBg.globalAlpha = 1;

        // Storm grey tint over clouds
        if (stormT > 0) {
            tCtxBg.globalAlpha = stormT * 0.55;
            tCtxBg.fillStyle = 'rgba(40, 42, 55, 1)';
            tCtxBg.fillRect(0, 0, W, H);
            tCtxBg.globalAlpha = 1;
        }

        // Rain
        if (rainActive && playing) spawnRainBurst(Math.round(6 + stormT * 14));

        tCtxBg.save();
        tCtxBg.strokeStyle = `rgba(180, 210, 240, ${0.35 + stormT * 0.3})`;
        tCtxBg.lineWidth = 1;
        for (let i = rainParticles.length - 1; i >= 0; i--) {
            const p = rainParticles[i];
            if (!playing) { rainParticles.splice(i, 1); continue; }
            p.x += p.wind;
            p.y += p.speed;
            if (p.y > H + 30) { rainParticles.splice(i, 1); continue; }
            tCtxBg.globalAlpha = p.alpha * stormT;
            tCtxBg.beginPath();
            tCtxBg.moveTo(p.x, p.y);
            tCtxBg.lineTo(p.x + p.wind * (p.len / p.speed), p.y + p.len);
            tCtxBg.stroke();
        }
        tCtxBg.globalAlpha = 1;
        tCtxBg.restore();

    } else if (isSand) {
        // Night should persist if playing, even while paused, until Game Over or stopped
        const isNight = window.isPlaying && !window.isGameOver && isExtreme;

        const sunX = W * 0.2;
        const sunY = H * 0.45; 
        const sunR = 180;

        if (isNight) {
            // 1. Dark Sky Haze
            const skyHaze = tCtxBg.createLinearGradient(0, 0, 0, H);
            skyHaze.addColorStop(0, '#050a14'); 
            skyHaze.addColorStop(0.5, '#0b132b');
            skyHaze.addColorStop(1, '#1c2541');
            tCtxBg.fillStyle = skyHaze;
            tCtxBg.fillRect(0, 0, W, H);

            // 2. Starfield & Milky Way
            if (!starCanvas || starCanvas.width !== W || starCanvas.height !== H) {
                starCanvas = generateStarfield(W, H);
            }
            tCtxBg.globalCompositeOperation = 'screen';
            tCtxBg.drawImage(starCanvas, 0, 0);

            // 2.5 Shooting Stars (Player Feedback)
            tCtxBg.lineCap = 'round';
            for (let i = shootingStars.length - 1; i >= 0; i--) {
                const ss = shootingStars[i];
                ss.x += ss.vx;
                ss.y += ss.vy;
                ss.life -= ss.decay;
                
                if (ss.life <= 0) {
                    shootingStars.splice(i, 1);
                    continue;
                }

                tCtxBg.globalAlpha = ss.life;
                tCtxBg.strokeStyle = `rgba(255, 255, 255, ${ss.life})`;
                tCtxBg.lineWidth = ss.size;
                tCtxBg.beginPath();
                tCtxBg.moveTo(ss.x, ss.y);
                tCtxBg.lineTo(ss.x - ss.vx * 4, ss.y - ss.vy * 4); // Stretch tail for speed illusion
                tCtxBg.stroke();
            }
            tCtxBg.globalAlpha = 1.0;
            tCtxBg.globalCompositeOperation = 'source-over';

            // 3. Moon & Moon Glow
            const sunGlow = tCtxBg.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 10);
            sunGlow.addColorStop(0, 'rgba(150, 180, 255, 0.3)');
            sunGlow.addColorStop(0.3, 'rgba(50, 80, 200, 0.1)');
            sunGlow.addColorStop(1, 'rgba(10, 15, 30, 0)');
            tCtxBg.fillStyle = sunGlow;
            tCtxBg.fillRect(0, 0, W, H);

            tCtxBg.fillStyle = '#e0e5ff';
            tCtxBg.shadowColor = '#a0b0ff';
            tCtxBg.shadowBlur = 150;
            tCtxBg.beginPath();
            tCtxBg.arc(sunX, sunY, sunR * 0.4, 0, Math.PI * 2);
            tCtxBg.fill();
            tCtxBg.shadowBlur = 0;
            
        } else {
            // DAY MODE (Original Order)
            // 1. Sun & Sun Glow
            const sunGlow = tCtxBg.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 10);
            sunGlow.addColorStop(0, 'rgba(255, 230, 150, 0.5)');
            sunGlow.addColorStop(0.3, 'rgba(255, 150, 50, 0.15)');
            sunGlow.addColorStop(1, 'rgba(50, 20, 5, 0)');
            tCtxBg.fillStyle = sunGlow;
            tCtxBg.fillRect(0, 0, W, H);

            tCtxBg.fillStyle = '#fff9d6';
            tCtxBg.shadowColor = '#fff';
            tCtxBg.shadowBlur = 150;
            tCtxBg.beginPath();
            tCtxBg.arc(sunX, sunY, sunR * 0.4, 0, Math.PI * 2);
            tCtxBg.fill();
            tCtxBg.shadowBlur = 0;

            // 2. Bright Sky Haze
            const skyHaze = tCtxBg.createLinearGradient(0, 0, 0, H);
            skyHaze.addColorStop(0, '#f2e8c4'); 
            skyHaze.addColorStop(0.5, '#d9c58d');
            skyHaze.addColorStop(1, '#8b7355');
            tCtxBg.globalCompositeOperation = 'overlay';
            tCtxBg.fillStyle = skyHaze;
            tCtxBg.globalAlpha = 0.4;
            tCtxBg.fillRect(0, 0, W, H);
            tCtxBg.globalAlpha = 1.0;
            tCtxBg.globalCompositeOperation = 'source-over';
        }

        // --- DISTANT PYRAMIDS ---
        const fallMult = playing ? (window.fallSpeed || 3.0) / 3.0 : 0.05;
        pyramidLayers.forEach((layer, li) => {
            const cfg = PYRAMID_LAYER_CFG[li];
            layer.forEach(p => {
                p.x -= p.speed * fallMult * 2.0;
                if (p.x < -p.size) p.x = W + Math.random() * 500;

                const peakX = p.x + p.size * (0.4 + (p.offset || 0));
                const horizonY = H * 0.76; 
                const peakY = horizonY - p.size * 0.85;
                const baseMidX = p.x + p.size * 0.7;

                const lightColor = isNight ? '#2d3748' : cfg.light;
                const shadowColor = isNight ? '#1a202c' : cfg.shadow;

                tCtxBg.fillStyle = lightColor;
                tCtxBg.beginPath();
                tCtxBg.moveTo(p.x, horizonY);
                tCtxBg.lineTo(peakX, peakY);
                tCtxBg.lineTo(baseMidX, horizonY);
                tCtxBg.fill();

                tCtxBg.fillStyle = shadowColor;
                tCtxBg.beginPath();
                tCtxBg.moveTo(peakX, peakY);
                tCtxBg.lineTo(p.x + p.size, horizonY);
                tCtxBg.lineTo(baseMidX, horizonY);
                tCtxBg.fill();

                tCtxBg.strokeStyle = isNight ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
                tCtxBg.lineWidth = 1;
                const steps = Math.floor(p.size / 30);
                for (let s = 1; s < steps; s++) {
                    const ratio = s / steps;
                    const y = peakY + (horizonY - peakY) * ratio;
                    const xL = p.x + (peakX - p.x) * (1 - ratio);
                    const xR = (p.x + p.size) - ((p.x + p.size) - peakX) * (1 - ratio);
                    tCtxBg.beginPath(); tCtxBg.moveTo(xL, y); tCtxBg.lineTo(xR, y); tCtxBg.stroke();
                }
            });
        });

        // --- MINIMALIST FLAT SAND FLOOR ---
        const groundY = H * 0.72; 
        tCtxBg.fillStyle = isNight ? '#2d3748' : '#e5d5a1'; 
        tCtxBg.fillRect(0, groundY, W, H - groundY);

        // --- PARALLAX DUNES (was initialized but never drawn) ---
        if (duneLayers.length === 0) initDunes();
        const duneFallMult = playing ? (window.fallSpeed || 3.0) / 3.0 : 0.05;
        duneLayers.forEach((d, di) => {
            d.scroll = (d.scroll || 0) + d.speed * duneFallMult * 22;
            const baseY = H * d.y;
            const amp = (d.amp || 30) * (isNight ? 0.85 : 1.0);
            const freq = d.freq || 0.0032;
            const step = Math.max(90, 150 - di * 18);

            tCtxBg.fillStyle = d.color;
            tCtxBg.beginPath();
            tCtxBg.moveTo(0, H);
            tCtxBg.lineTo(0, baseY);
            for (let x = 0; x <= W + step; x += step) {
                const y = baseY + Math.sin((x * freq) + (d.phase || 0) + d.scroll * 0.02) * amp;
                tCtxBg.lineTo(x, y);
            }
            tCtxBg.lineTo(W, H);
            tCtxBg.closePath();
            tCtxBg.fill();

            // subtle ripples / highlights
            tCtxBg.globalAlpha = Math.min(0.18, isNight ? 0.06 : 0.10);
            tCtxBg.fillStyle = '#ffffff';
            (d.ripples || []).forEach(r => {
                r.x -= d.speed * duneFallMult * 40;
                if (r.x < -r.w) r.x = W + Math.random() * 180;
                tCtxBg.fillRect(Math.floor(r.x), Math.floor(baseY + r.yOff), Math.floor(r.w), Math.floor(r.h));
            });
            tCtxBg.globalAlpha = 1;
        });

        // COMBO-BASED BLOWING SAND ONLY (Persistent sand removed)
        tCtxBg.shadowBlur = 0;
        for (let i = sandParticles.length - 1; i >= 0; i--) {
            const p = sandParticles[i];
            p.x += p.vx * (isNight ? 1.8 : 1.1);
            p.y += p.vy;
            p.life -= p.decay;
            if (p.life <= 0 || p.x > W + 50) { sandParticles.splice(i, 1); continue; }
            tCtxBg.globalAlpha = p.alpha * p.life;
            tCtxBg.fillStyle = isNight ? '#a0b0ff' : '#fceabb'; 
            tCtxBg.beginPath();
            tCtxBg.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            tCtxBg.fill();
        }
        tCtxBg.globalAlpha = 1;
    } else if (isSunflower) {
        // Ensure sunflower assets are ready (patterns + sparse foreground sprites)
        initSunflowers(false);

        const sunflowerStormActive = isExtreme && window.stormRainStartTime != null &&
            window.audioContext && window.audioContext.currentTime >= window.stormRainStartTime;
        const sunflowerStormT = sunflowerStormActive
            ? Math.min(1, (window.audioContext.currentTime - window.stormRainStartTime) / 5)
            : 0;

        // Sunset sky background (cached gradients)
        const gradKey = `${W}x${H}`;
        const skyH = Math.max(1, H * 0.6);
        if (sunflowerGradKey !== gradKey || !sunflowerSkyGrad || !sunflowerSunGrad) {
            sunflowerGradKey = gradKey;

            const skyG = tCtxBg.createLinearGradient(0, 0, 0, skyH);
            skyG.addColorStop(0, '#f472b6'); // Pinkish top
            skyG.addColorStop(0.4, '#fb923c'); // Vivid orange
            skyG.addColorStop(1, '#fef08a'); // Bright yellow horizon
            sunflowerSkyGrad = skyG;

            const sunX = W * 0.7;
            const sunY = H * 0.5;
            const sunR = Math.max(1, H * 0.4);
            const sunG = tCtxBg.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
            sunG.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
            sunG.addColorStop(0.2, 'rgba(253, 224, 71, 0.4)');
            sunG.addColorStop(1, 'rgba(253, 224, 71, 0)');
            sunflowerSunGrad = sunG;
        }

        tCtxBg.fillStyle = sunflowerSkyGrad;
        tCtxBg.fillRect(0, 0, W, skyH);

        // Horizon haze band (helps match warm, hazy sunset depth)
        const hazeY = Math.floor(H * 0.52);
        const hazeH = Math.max(1, Math.floor(H * 0.18));
        const hazeG = tCtxBg.createLinearGradient(0, hazeY, 0, hazeY + hazeH);
        hazeG.addColorStop(0, 'rgba(255, 255, 255, 0)');
        hazeG.addColorStop(0.35, 'rgba(255, 210, 175, 0.18)');
        hazeG.addColorStop(1, 'rgba(255, 180, 140, 0)');
        tCtxBg.fillStyle = hazeG;
        tCtxBg.fillRect(0, hazeY, W, hazeH);

        // Haze flash
        if (sunflowerLightningFlash > 0) {
            tCtxBg.save();
            tCtxBg.globalAlpha = Math.min(0.8, sunflowerLightningFlash * 1.8);
            tCtxBg.fillStyle = '#ffffff';
            tCtxBg.fillRect(0, hazeY, W, hazeH);
            tCtxBg.restore();
        }

        // Horizon clouds (pre-rendered pattern)
        if (sunflowerCloudPattern && sunflowerCloudMeta) {
            const fallMultCloud = playing ? (window.fallSpeed || 3.0) / 1.5 : 0.02;
            sunflowerCloudScrollX = (sunflowerCloudScrollX + SUNFLOWER_CLOUD_CFG.speed * fallMultCloud * 2.6) % sunflowerCloudMeta.tileW;

            tCtxBg.save();
            tCtxBg.globalAlpha = SUNFLOWER_CLOUD_CFG.alpha;
            const pat = sunflowerCloudPattern;
            const yTop = sunflowerCloudMeta.yTop;
            if (typeof pat.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
                const m = new DOMMatrix();
                m.translateSelf(-sunflowerCloudScrollX, yTop);
                pat.setTransform(m);
                tCtxBg.fillStyle = pat;
                tCtxBg.fillRect(0, yTop, W, sunflowerCloudMeta.tileH);
            } else {
                tCtxBg.translate(-sunflowerCloudScrollX, yTop);
                tCtxBg.fillStyle = pat;
                tCtxBg.fillRect(0, 0, W + sunflowerCloudMeta.tileW, sunflowerCloudMeta.tileH);
            }
            tCtxBg.restore();
        }

        if (sunflowerStormT > 0) {
            const stormSky = tCtxBg.createLinearGradient(0, 0, 0, H * 0.68);
            stormSky.addColorStop(0, 'rgba(12, 25, 30, 0.96)');
            stormSky.addColorStop(0.48, 'rgba(25, 42, 48, 0.88)');
            stormSky.addColorStop(1, 'rgba(40, 45, 42, 0.74)');
            tCtxBg.globalAlpha = sunflowerStormT;
            tCtxBg.fillStyle = stormSky;
            tCtxBg.fillRect(0, 0, W, H * 0.68);
            tCtxBg.globalAlpha = 1;
        }

        // (Sky flash moved below sun glow)

        // Ground field (Darkened during lightning)
        tCtxBg.fillStyle = '#3f6212';
        tCtxBg.fillRect(0, H * 0.6, W, H * 0.4);
        if (sunflowerLightningFlash > 0) {
            tCtxBg.save();
            tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
            tCtxBg.fillStyle = '#000000';
            tCtxBg.fillRect(0, H * 0.6, W, H * 0.4);
            tCtxBg.restore();
        }

        // Diffuse Sun Glow
        tCtxBg.save();
        tCtxBg.globalAlpha = 1 - sunflowerStormT * 0.86;
        tCtxBg.fillStyle = sunflowerSunGrad;
        tCtxBg.fillRect(0, 0, W, H);
        tCtxBg.restore();

        // --- FLASH CIELO REALISTA ---
        // Se dibuja después del sol para taparlo durante el rayo
        if (sunflowerLightningFlash > 0) {
            tCtxBg.save();
            tCtxBg.globalAlpha = Math.min(1, sunflowerLightningFlash * 2.2);
            tCtxBg.fillStyle = '#ffffff';
            tCtxBg.fillRect(0, 0, W, H * 0.68);
            tCtxBg.restore();
        }

        const fallMult = playing ? (window.fallSpeed || 3.0) / 1.5 : 0.05;
        const fieldScrollMult = 1.9; // global pacing for sunflower parallax

        // Sun shafts / bloom (subtle, additive)
        tCtxBg.save();
        tCtxBg.globalCompositeOperation = 'screen';
        tCtxBg.globalAlpha = 0.16 * (1 - sunflowerStormT);
        const sunX = W * 0.7;
        const sunY = H * 0.5;
        const rays = 8;
        for (let i = 0; i < rays; i++) {
            // Avoid perfectly vertical beams (they read as a "white bar")
            const baseA = -0.52 + i * (1.04 / (rays - 1));
            const a = baseA + 0.03 * Math.sin((Date.now() * 0.001) + i);
            const len = Math.max(W, H) * 1.2;
            const halfW = 14 + i * 4;
            tCtxBg.save();
            tCtxBg.translate(sunX, sunY);
            tCtxBg.rotate(a);
            const g = tCtxBg.createLinearGradient(0, 0, len, 0);
            g.addColorStop(0, 'rgba(255,255,255,0.16)');
            g.addColorStop(0.25, 'rgba(255,210,160,0.08)');
            g.addColorStop(1, 'rgba(255,210,160,0)');
            tCtxBg.fillStyle = g;
            tCtxBg.beginPath();
            tCtxBg.moveTo(0, 0);
            tCtxBg.lineTo(len, -halfW);
            tCtxBg.lineTo(len, halfW);
            tCtxBg.closePath();
            tCtxBg.fill();
            tCtxBg.restore();
        }
        tCtxBg.restore();

        // Poles + wires: push them to the very back (draw before any sunflower layers)
        if (sunflowerPoles && sunflowerPoles.length > 0) {
            const poleFallMult = playing ? (window.fallSpeed || 3.0) / 1.5 : 0.02;
            const poleSpeedPx = SUNFLOWER_POLE_CFG.speed * poleFallMult * fieldScrollMult * 1.0;
            const poleClipY = Math.floor(H * (SUNFLOWER_POLE_CFG.baseY + 0.04));

            // Move / recycle poles
            for (let i = 0; i < sunflowerPoles.length; i++) sunflowerPoles[i].x -= poleSpeedPx;
            for (let i = 0; i < sunflowerPoles.length; i++) {
                const p = sunflowerPoles[i];
                if (p.x < -260) {
                    p.x = W + Math.random() * 520;
                    p.yBase = H * SUNFLOWER_POLE_CFG.baseY + (Math.random() - 0.5) * H * 0.012;
                    p.h = H * (SUNFLOWER_POLE_CFG.minHFrac + Math.random() * (SUNFLOWER_POLE_CFG.maxHFrac - SUNFLOWER_POLE_CFG.minHFrac));
                    p.w = 5 + Math.random() * 4;
                    p.cross = 55 + Math.random() * 40;
                    p.lean = (Math.random() - 0.5) * Math.min(22, H * 0.02);
                }
            }

            // Draw in sky band only
            tCtxBg.save();
            tCtxBg.beginPath();
            tCtxBg.rect(0, 0, W, poleClipY);
            tCtxBg.clip();

            // Wires
            const sorted = sunflowerPoles.slice().sort((a, b) => a.x - b.x);
            const wireCount = 3;
            tCtxBg.save();
            tCtxBg.strokeStyle = 'rgba(60, 45, 40, 0.28)';
            tCtxBg.lineWidth = 1;
            tCtxBg.globalAlpha = 0.75;
            for (let w = 0; w < wireCount; w++) {
                tCtxBg.beginPath();
                for (let i = 0; i < sorted.length - 1; i++) {
                    const p1 = sorted[i];
                    const p2 = sorted[i + 1];
                    const y1 = (p1.yBase - p1.h) + 16 + w * 6;
                    const y2 = (p2.yBase - p2.h) + 16 + w * 6;
                    const x1 = (p1.x + (p1.lean || 0)) + p1.cross * 0.5;
                    const x2 = (p2.x + (p2.lean || 0)) + p2.cross * 0.5;
                    const cx = (x1 + x2) * 0.5;
                    const sag = 11 + w * 2;
                    const cy = (y1 + y2) * 0.5 + sag;
                    if (i === 0) tCtxBg.moveTo(x1, y1);
                    tCtxBg.quadraticCurveTo(cx, cy, x2, y2);
                }
                tCtxBg.stroke();
            }
            tCtxBg.restore();

            // Poles
            tCtxBg.save();
            tCtxBg.globalAlpha = 0.58;
            sunflowerPoles.forEach(p => {
                const topY = p.yBase - p.h;
                const x = p.x;
                const w = p.w;
                const lean = p.lean || 0;

                tCtxBg.fillStyle = 'rgba(55, 36, 28, 0.85)';
                tCtxBg.beginPath();
                tCtxBg.moveTo(x, p.yBase);
                tCtxBg.lineTo(x + w, p.yBase);
                tCtxBg.lineTo(x + w + lean, topY);
                tCtxBg.lineTo(x + lean, topY);
                tCtxBg.closePath();
                tCtxBg.fill();

                if (sunflowerLightningFlash > 0) {
                    tCtxBg.save();
                    tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                    tCtxBg.fillStyle = '#000000';
                    tCtxBg.fill();
                    tCtxBg.restore();
                }

                tCtxBg.fillStyle = 'rgba(75, 50, 38, 0.75)';
                const crossY = topY + 20;
                tCtxBg.fillRect((x + lean) - p.cross * 0.5, crossY, p.cross, 5);

                if (sunflowerLightningFlash > 0) {
                    tCtxBg.save();
                    tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                    tCtxBg.fillStyle = '#000000';
                    tCtxBg.fillRect((x + lean) - p.cross * 0.5, crossY, p.cross, 5);
                    tCtxBg.restore();
                }

                // Light rim (very subtle because it's far)
                tCtxBg.globalCompositeOperation = 'screen';
                tCtxBg.globalAlpha = 0.12;
                tCtxBg.fillStyle = 'rgba(255, 210, 160, 1)';
                tCtxBg.fillRect((x + lean) + w * 0.7, topY, Math.max(1, w * 0.5), p.h);
                tCtxBg.globalCompositeOperation = 'source-over';
                tCtxBg.globalAlpha = 0.58;
            });
            tCtxBg.restore();

            tCtxBg.restore();
        }

        // Draw Layers
        SUNFLOWER_LAYER_CFG.forEach((cfg, li) => {

            if (cfg.isRoad) {
                // Draw Road
                const roadY = H * cfg.baseY;
                const roadH = H * 0.12;
                tCtxBg.fillStyle = '#292524'; // Dark asphalt
                tCtxBg.fillRect(0, roadY, W, roadH);
                
                if (sunflowerLightningFlash > 0) {
                    tCtxBg.save();
                    tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                    tCtxBg.fillStyle = '#000000';
                    tCtxBg.fillRect(0, roadY, W, roadH);
                    tCtxBg.restore();
                }
                
                // Road lines
                tCtxBg.fillStyle = '#facc15';
                const lineW = 60;
                const lineGap = 40;
                const roadSpeed = cfg.speed * fallMult * 7.2;
                const totalW = lineW + lineGap;
                const offset = (Date.now() * roadSpeed * 0.02) % totalW;
                
                for(let lx = -offset; lx < W; lx += totalW) {
                    tCtxBg.fillRect(lx, roadY + roadH/2 - 2, lineW, 4);
                }

                // Guardrails
                tCtxBg.fillStyle = '#a8a29e';
                tCtxBg.fillRect(0, roadY - 5, W, 5); // top rail

                // Spawn Cars
                if (playing && Math.random() < 0.005) {
                    const toRight = Math.random() > 0.5;
                    const carW = 175 + Math.random() * 70;
                    const carH = 42 + Math.random() * 20;
                    roadCars.push({
                        x: toRight ? -260 : W + 260,
                        y: roadY + (toRight ? roadH * 0.12 : roadH * 0.48),
                        w: carW,
                        h: carH,
                        speed: (toRight ? 1 : -1) * (58 + Math.random() * 30),
                        color: ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#f9fafb'][Math.floor(Math.random()*5)]
                    });
                }

                // Draw Cars
                for(let i=roadCars.length-1; i>=0; i--) {
                    const c = roadCars[i];
                    // Move car. Road moves left by roadSpeed, car moves by its speed
                    c.x += c.speed - roadSpeed;
                    if (c.x < -400 || c.x > W + 400) {
                        roadCars.splice(i, 1);
                        continue;
                    }
                    
                    tCtxBg.fillStyle = c.color;
                    tCtxBg.fillRect(c.x, c.y, c.w, c.h);

                    if (sunflowerLightningFlash > 0) {
                        tCtxBg.save();
                        tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                        tCtxBg.fillStyle = '#000000';
                        tCtxBg.fillRect(c.x, c.y, c.w, c.h);
                        tCtxBg.restore();
                    }
                    // Cabin
                    tCtxBg.fillStyle = '#0ea5e9'; // window
                    tCtxBg.fillRect(c.x + c.w*0.2, c.y - c.h*0.4, c.w*0.5, c.h*0.4);
                    // Wheels
                    tCtxBg.fillStyle = '#1c1917';
                    tCtxBg.beginPath();
                    tCtxBg.arc(c.x + c.w*0.2, c.y + c.h, c.h*0.4, 0, Math.PI*2);
                    tCtxBg.arc(c.x + c.w*0.8, c.y + c.h, c.h*0.4, 0, Math.PI*2);
                    tCtxBg.fill();
                    // Headlight
                    const dir = c.speed > 0 ? 1 : -1;
                    tCtxBg.fillStyle = 'rgba(255,255,200,0.5)';
                    tCtxBg.beginPath();
                    const hx = dir > 0 ? c.x + c.w : c.x;
                    tCtxBg.moveTo(hx, c.y + c.h/2);
                    tCtxBg.lineTo(hx + dir*150, c.y - 20);
                    tCtxBg.lineTo(hx + dir*150, c.y + c.h + 20);
                    tCtxBg.fill();
                }

            } else {
                if (cfg.isForeground) {
                    // Sparse foreground overlap (kept as sprites; very low draw-call count)
                    const sCanvas = sunflowerCanvases.length >= 4 ? sunflowerCanvases[3] : sunflowerCanvases[0];
                    sunflowerForeground.forEach(p => {
                        p.x -= p.speed * fallMult * fieldScrollMult;
                        const actualW = SUNFLOWER_SPRITE_W * p.scale;
                        if (p.x < -actualW * 2) p.x = W + Math.random() * 250;

                        const py = H * cfg.baseY + p.yOff - (SUNFLOWER_SPRITE_H * p.scale);
                        tCtxBg.drawImage(
                            sCanvas,
                            Math.floor(p.x),
                            Math.floor(py),
                            Math.max(1, Math.floor(SUNFLOWER_SPRITE_W * p.scale)),
                            Math.max(1, Math.floor(SUNFLOWER_SPRITE_H * p.scale))
                        );
                        if (sunflowerLightningFlash > 0) {
                            tCtxBg.save();
                            tCtxBg.globalCompositeOperation = 'source-atop';
                            tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                            tCtxBg.fillStyle = '#000000';
                            tCtxBg.fillRect(Math.floor(p.x), Math.floor(py), Math.floor(SUNFLOWER_SPRITE_W * p.scale), Math.floor(SUNFLOWER_SPRITE_H * p.scale));
                            tCtxBg.restore();
                        }
                    });
                } else {
                    // Pattern-based layers (massively reduces per-frame draw calls)
                    const pat = sunflowerPatterns[li];
                    const meta = sunflowerPatternMeta[li];
                    if (!pat || !meta) return;

                    sunflowerScrollX[li] = (sunflowerScrollX[li] + cfg.speed * fallMult * fieldScrollMult) % meta.tileW;
                    const scrollX = sunflowerScrollX[li];

                    if (typeof pat.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
                        const m = new DOMMatrix();
                        m.translateSelf(-scrollX, meta.yTop);
                        pat.setTransform(m);
                        tCtxBg.fillStyle = pat;
                        tCtxBg.fillRect(0, meta.yTop, W, meta.tileH);

                        if (sunflowerLightningFlash > 0) {
                            tCtxBg.save();
                            tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                            tCtxBg.fillStyle = '#000000';
                            tCtxBg.fillRect(0, meta.yTop, W, meta.tileH);
                            tCtxBg.restore();
                        }
                    } else {
                        tCtxBg.save();
                        tCtxBg.translate(-scrollX, meta.yTop);
                        tCtxBg.fillStyle = pat;
                        tCtxBg.fillRect(0, 0, W + meta.tileW, meta.tileH);

                        if (sunflowerLightningFlash > 0) {
                            tCtxBg.save();
                            tCtxBg.globalAlpha = Math.min(0.75, sunflowerLightningFlash * 1.5);
                            tCtxBg.fillStyle = '#000000';
                            tCtxBg.fillRect(0, 0, W + meta.tileW, meta.tileH);
                            tCtxBg.restore();
                        }
                        tCtxBg.restore();
                    }
                }
            }
        });

        if (sunflowerStormT > 0) {
            // Darken the complete scene once the extreme "Buena suerte" storm starts.
            tCtxBg.save();
            tCtxBg.globalAlpha = 0.18 + sunflowerStormT * 0.50;
            tCtxBg.fillStyle = 'rgba(8, 18, 20, 1)';
            tCtxBg.fillRect(0, 0, W, H);
            tCtxBg.restore();

            if (sunflowerStormActive && playing) {
                spawnSunflowerStormRain(
                    Math.round(6 + sunflowerStormT * 14),
                    Math.round(0.5 + sunflowerStormT * 1.5)
                );

                const now = window.audioContext.currentTime;
                if (!sunflowerNextLightningTime) sunflowerNextLightningTime = now + 5 + Math.random() * 2;
                if (now >= sunflowerNextLightningTime) {
                    spawnSunflowerLightning(W, H);
                    sunflowerNextLightningTime = now + 5 + Math.random() * 2;
                }
            }

            // Large graphite-white glow particles
            tCtxBg.save();
            tCtxBg.globalCompositeOperation = 'screen';
            for (let i = sunflowerGlowParticles.length - 1; i >= 0; i--) {
                const p = sunflowerGlowParticles[i];
                if (!playing) { sunflowerGlowParticles.splice(i, 1); continue; }
                p.x += p.vx;
                p.y += p.vy;
                p.life -= p.decay;
                if (p.life <= 0 || p.y > H + p.size) {
                    sunflowerGlowParticles.splice(i, 1);
                    continue;
                }

                const glow = tCtxBg.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
                glow.addColorStop(0, `rgba(245, 248, 248, ${p.alpha * p.life * sunflowerStormT})`);
                glow.addColorStop(0.45, `rgba(175, 188, 188, ${p.alpha * 0.45 * p.life * sunflowerStormT})`);
                glow.addColorStop(1, 'rgba(80, 90, 90, 0)');
                tCtxBg.fillStyle = glow;
                tCtxBg.beginPath();
                tCtxBg.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                tCtxBg.fill();
            }
            tCtxBg.restore();

            // Heavy rain lines
            tCtxBg.save();
            tCtxBg.lineCap = 'round';
            for (let i = sunflowerRainParticles.length - 1; i >= 0; i--) {
                const p = sunflowerRainParticles[i];
                if (!playing) { sunflowerRainParticles.splice(i, 1); continue; }
                p.x += p.wind;
                p.y += p.speed;
                if (p.y > H + 80 || p.x < -220) {
                    sunflowerRainParticles.splice(i, 1);
                    continue;
                }

                tCtxBg.globalAlpha = p.alpha * sunflowerStormT;
                tCtxBg.strokeStyle = 'rgba(215, 230, 235, 0.85)';
                tCtxBg.lineWidth = p.width;
                tCtxBg.beginPath();
                tCtxBg.moveTo(p.x, p.y);
                tCtxBg.lineTo(p.x + p.wind * 1.6, p.y + p.len);
                tCtxBg.stroke();
            }
            tCtxBg.globalAlpha = 1;
            tCtxBg.restore();

            // Lightning bolts + screen flash
            // Lightning flash logic (handled via silhouettes and sky flash above)
            if (sunflowerLightningFlash > 0) {
                sunflowerLightningFlash *= 0.82;
                if (sunflowerLightningFlash < 0.02) sunflowerLightningFlash = 0;
            }

            tCtxBg.save();
            tCtxBg.globalCompositeOperation = 'screen';
            tCtxBg.lineCap = 'round';
            tCtxBg.lineJoin = 'round';
            for (let i = sunflowerLightningBolts.length - 1; i >= 0; i--) {
                const bolt = sunflowerLightningBolts[i];
                bolt.life -= bolt.decay;
                if (bolt.life <= 0) {
                    sunflowerLightningBolts.splice(i, 1);
                    continue;
                }

                const alpha = bolt.life * sunflowerStormT;
                tCtxBg.strokeStyle = `rgba(190, 220, 255, ${0.42 * alpha})`;
                tCtxBg.lineWidth = 9;
                tCtxBg.beginPath();
                bolt.points.forEach((pt, idx) => idx === 0 ? tCtxBg.moveTo(pt.x, pt.y) : tCtxBg.lineTo(pt.x, pt.y));
                tCtxBg.stroke();

                tCtxBg.strokeStyle = `rgba(255, 255, 255, ${0.95 * alpha})`;
                tCtxBg.lineWidth = 2.2;
                tCtxBg.beginPath();
                bolt.points.forEach((pt, idx) => idx === 0 ? tCtxBg.moveTo(pt.x, pt.y) : tCtxBg.lineTo(pt.x, pt.y));
                tCtxBg.stroke();

                bolt.branches.forEach(branch => {
                    tCtxBg.strokeStyle = `rgba(220, 238, 255, ${0.58 * alpha})`;
                    tCtxBg.lineWidth = 1.4;
                    tCtxBg.beginPath();
                    branch.forEach((pt, idx) => idx === 0 ? tCtxBg.moveTo(pt.x, pt.y) : tCtxBg.lineTo(pt.x, pt.y));
                    tCtxBg.stroke();
                });
            }
            tCtxBg.restore();
        } else if (sunflowerRainParticles.length || sunflowerGlowParticles.length || sunflowerLightningBolts.length || sunflowerNextLightningTime) {
            resetSunflowerStorm();
        }
    }

    requestAnimationFrame(drawThemeBackground);
}

window.addEventListener('neonbeat-game-start', () => {
    lastSandComboTrigger = 0;
    sandParticles = [];
    rainParticles = [];
    shootingStars = [];
    resetSunflowerStorm();
    roadCars = [];
    window.stormRainStartTime = null;
    window.isExtremeMap = false;
});

// Theme listener has been merged into the top one

// Initialize and start the loop
initThemeAssets();
drawThemeBackground();
