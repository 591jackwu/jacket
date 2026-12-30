/**
 * =========================================
 * 奶娃大笑遊戲 v2.0 (Naiva Laughing Game) - game.js
 * =========================================
 */

// ─── 遊戲設定與常數 ──────────────────────────────
const CONFIG = {
  imgSrc: 'naiva.png',
  defaultMode: 'timed',
  defaultTime: 30,
  maxOnScreen: 7,
  rushStartTime: 12,
  rushHitBonus: 0.45,
  timeBonusSec: 3,
  bombPenaltySec: 3,
  freezeDurationMs: 3200,
  bossMaxHp: 5,
  bossScoreBonus: 150,
  energyPerHit: 8,             // 每次命中獲得必殺能量 (%)
  ytVideoId: 'Y2Xn97vhgsQ',
  storageKey: 'naiva_game_v2_data'
};

const MODE_LABELS = {
  timed_15: '⏱ 15秒 限時',
  timed_30: '⏱ 30秒 限時',
  timed_60: '⏱ 60秒 限時',
  survival: '❤️ 生存模式',
  rush: '🔥 極速狂歡'
};

const ACHIEVEMENTS = [
  { id: 'first_laugh', icon: '🤣', title: '初次大笑', desc: '完成任意一場遊戲' },
  { id: 'combo_10', icon: '🔥', title: '十連狂暴', desc: '單場達成 10 次以上連擊' },
  { id: 'golden_hunter', icon: '👑', title: '黃金獵人', desc: '單場擊中 3 隻黃金奶娃' },
  { id: 'bomb_dodger', icon: '🧨', title: '拆彈專家', desc: '單場成功閃避 4 顆炸彈' },
  { id: 'boss_slayer', icon: '😈', title: '魔王剋星', desc: '成功擊敗 1 隻奶娃大魔王' },
  { id: 'skill_master', icon: '⚡', title: '全清爆發', desc: '施放 1 次「大笑全清」必殺技' },
  { id: 'sharpshooter', icon: '🎯', title: '神乎其技', desc: '單場命中率 ≥ 95%（至少 15 擊）' },
  { id: 'score_500', icon: '🏆', title: '大笑傳說', desc: '單場獲得 500 分以上' }
];

// ─── 本機儲存管理 (排行榜與成就) ──────────────────
class StorageManager {
  constructor() {
    this.data = this.load();
  }

  getDefaultData() {
    return {
      leaderboards: {
        timed_15: [],
        timed_30: [],
        timed_60: [],
        survival: [],
        rush: []
      },
      achievements: [],
      legacyImported: false
    };
  }

  load() {
    try {
      const raw = localStorage.getItem(CONFIG.storageKey);
      const data = raw ? JSON.parse(raw) : this.getDefaultData();
      if (!data.leaderboards) data.leaderboards = this.getDefaultData().leaderboards;
      if (!Array.isArray(data.achievements)) data.achievements = [];

      // 自動相容匯入 v1 舊版最高分
      if (!data.legacyImported) {
        const oldHigh = parseInt(localStorage.getItem('naiva_high_score_v1'), 10);
        if (oldHigh > 0 && (!data.leaderboards.timed_30 || data.leaderboards.timed_30.length === 0)) {
          data.leaderboards.timed_30 = [{
            score: oldHigh,
            maxCombo: 0,
            accuracy: 0,
            date: 'v1 紀錄'
          }];
        }
        data.legacyImported = true;
        this.save(data);
      }
      return data;
    } catch (e) {
      return this.getDefaultData();
    }
  }

  save(data = this.data) {
    try {
      localStorage.setItem(CONFIG.storageKey, JSON.stringify(data));
    } catch (e) {}
  }

  getHighScore(modeKey) {
    const list = this.data.leaderboards[modeKey] || [];
    return list.length > 0 ? list[0].score : 0;
  }

  getLeaderboard(modeKey) {
    return this.data.leaderboards[modeKey] || [];
  }

  addRecord(modeKey, entry) {
    if (!this.data.leaderboards[modeKey]) this.data.leaderboards[modeKey] = [];
    const prevHigh = this.getHighScore(modeKey);
    const list = this.data.leaderboards[modeKey];
    list.push(entry);
    list.sort((a, b) => b.score - a.score);
    this.data.leaderboards[modeKey] = list.slice(0, 5);
    this.save();
    return entry.score > prevHigh;
  }

  unlockAchievement(id) {
    if (this.data.achievements.includes(id)) return false;
    this.data.achievements.push(id);
    this.save();
    return true;
  }

  hasAchievement(id) {
    return this.data.achievements.includes(id);
  }

  getUnlockedCount() {
    return this.data.achievements.length;
  }

  clearAll() {
    this.data = this.getDefaultData();
    this.data.legacyImported = true;
    this.save();
  }
}

// ─── 雙軌音效引擎 (YouTube + Web Audio 合成器) ────────
class AudioEngine {
  constructor() {
    this.muted = false;
    this.ytPlayer = null;
    this.ytReady = false;
    this.audioCtx = null;
    this.bgmOscInterval = null;
    this.initYouTube();
  }

  getAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  initYouTube() {
    window.onYouTubeIframeAPIReady = () => {
      this.ytPlayer = new YT.Player('yt-player', {
        videoId: CONFIG.ytVideoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          loop: 1,
          playlist: CONFIG.ytVideoId,
          playsinline: 1,
          modestbranding: 1
        },
        events: {
          onReady: () => { this.ytReady = true; },
          onError: () => { console.warn('YouTube 音訊載入失敗，將使用內建合成音樂作為備援。'); }
        }
      });
    };

    if (!window.YT) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  playBGM() {
    if (this.muted) return;
    if (this.ytReady && this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
      try {
        this.ytPlayer.unMute();
        this.ytPlayer.playVideo();
        return;
      } catch (err) {}
    }
    this.startSynthBgm();
  }

  pauseBGM() {
    if (this.ytReady && this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
      try { this.ytPlayer.pauseVideo(); } catch (e) {}
    }
    this.stopSynthBgm();
  }

  stopBGM() {
    if (this.ytReady && this.ytPlayer && typeof this.ytPlayer.stopVideo === 'function') {
      try { this.ytPlayer.stopVideo(); } catch (e) {}
    }
    this.stopSynthBgm();
  }

  startSynthBgm() {
    if (this.bgmOscInterval || this.muted) return;
    const ctx = this.getAudioContext();
    const notes = [261.6, 329.6, 392.0, 523.3, 392.0, 329.6];
    let noteIdx = 0;

    this.bgmOscInterval = setInterval(() => {
      if (this.muted) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[noteIdx % notes.length], t);
      noteIdx++;

      gain.gain.setValueAtTime(0.035, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    }, 320);
  }

  stopSynthBgm() {
    if (this.bgmOscInterval) {
      clearInterval(this.bgmOscInterval);
      this.bgmOscInterval = null;
    }
  }

  playToneSequence(freqs, opts = {}) {
    if (this.muted) return;
    const ctx = this.getAudioContext();
    const step = opts.step || 0.06;
    const dur = opts.dur || 0.22;
    const type = opts.type || 'sine';
    const vol = opts.vol || 0.22;
    const startTime = ctx.currentTime;

    freqs.forEach((freq, idx) => {
      const t = startTime + idx * step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (opts.slideTo) {
        osc.frequency.exponentialRampToValueAtTime(freq * opts.slideTo, t + dur * 0.8);
      }
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    });
  }

  playLaughSound(pitchMultiplier = 1.0) {
    const semi = [0, 2, 4, 1, 3, -1, 2, 5];
    const freqs = semi.map(s => 380 * pitchMultiplier * Math.pow(2, s / 12));
    this.playToneSequence(freqs, { step: 0.075, dur: 0.085, vol: 0.26, slideTo: 1.3 });
  }

  playGoldenChime() {
    this.playToneSequence([523.25, 659.25, 783.99, 1046.5, 1318.5], { step: 0.05, dur: 0.32, vol: 0.22 });
  }

  playTimeBonus() {
    this.playToneSequence([440, 587.33, 880], { step: 0.055, dur: 0.22, type: 'triangle', vol: 0.26 });
  }

  playFreezeSound() {
    this.playToneSequence([1200, 980, 1480, 1760], { step: 0.045, dur: 0.26, vol: 0.18, slideTo: 0.85 });
  }

  playBombSound() {
    this.playToneSequence([180, 120, 75, 50], { step: 0.04, dur: 0.28, type: 'sawtooth', vol: 0.28, slideTo: 0.55 });
  }

  playBossHit() {
    this.playToneSequence([240, 190], { step: 0.03, dur: 0.1, type: 'square', vol: 0.14 });
  }

  playBossDefeat() {
    this.playToneSequence([261.6, 392, 523.25, 659.25, 783.99, 1046.5], { step: 0.055, dur: 0.35, type: 'triangle', vol: 0.26 });
  }

  playSkillWave() {
    this.playToneSequence([220, 330, 440, 660, 880, 1100], { step: 0.045, dur: 0.38, type: 'sawtooth', vol: 0.16, slideTo: 1.25 });
  }

  playAchievement() {
    this.playToneSequence([659.25, 783.99, 1046.5], { step: 0.075, dur: 0.28, type: 'triangle', vol: 0.22 });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.pauseBGM();
    else this.playBGM();
    return this.muted;
  }
}

// ─── 遊戲主控模組 ──────────────────────────────
class NaivaGame {
  constructor() {
    this.audio = new AudioEngine();
    this.storage = new StorageManager();

    // DOM 元素引用
    this.starsContainer = document.getElementById('stars-container');
    this.toastContainer = document.getElementById('toast-container');
    this.gameArea = document.getElementById('game-area');
    this.scoreEl = document.getElementById('score-display');
    this.livesEl = document.getElementById('lives-display');
    this.timerEl = document.getElementById('timer-display');
    this.comboEl = document.getElementById('combo-display');
    this.modeBadgeEl = document.getElementById('mode-badge');
    this.highScoreEl = document.getElementById('high-score-display');
    this.skillWrap = document.getElementById('skill-bar-wrap');
    this.skillBtn = document.getElementById('skill-btn');
    this.skillFill = document.getElementById('skill-fill');
    this.skillText = document.getElementById('skill-text');

    this.startModal = document.getElementById('start-modal');
    this.endModal = document.getElementById('end-modal');
    this.pauseModal = document.getElementById('pause-modal');
    this.recordsModal = document.getElementById('records-modal');
    this.timeSelectorGroup = document.getElementById('time-selector-group');
    this.muteBtn = document.getElementById('mute-btn');
    this.pauseBtn = document.getElementById('pause-btn');

    // 模式設定
    this.selectedMode = CONFIG.defaultMode;
    this.selectedTime = CONFIG.defaultTime;
    this.currentLbFilter = 'timed_30';

    // 遊戲運行狀態
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.totalClicks = 0;
    this.hits = 0;
    this.lives = 3;
    this.timeLeft = this.selectedTime;
    this.elapsedSec = 0;
    this.energy = 0;
    this.isRunning = false;
    this.isPaused = false;
    this.isFrozen = false;
    this.freezeRemainingMs = 0;
    this.freezeTimer = null;
    this.freezeStartAt = 0;

    // 單場統計（成就與結算用）
    this.goldenHits = 0;
    this.bombsDodged = 0;
    this.bossesDefeated = 0;
    this.skillUsedCount = 0;
    this.sessionAchievements = [];
    this.nextBossScore = 150;

    this.activeNaivas = [];
    this.spawnTimer = null;
    this.countdownTimer = null;

    this.initStars();
    this.bindEvents();
    this.updateHUD();
  }

  get modeKey() {
    if (this.selectedMode === 'timed') return `timed_${this.selectedTime}`;
    return this.selectedMode;
  }

  initStars() {
    const starCount = 70;
    for (let i = 0; i < starCount; i++) {
      const star = document.createElement('div');
      star.className = 'star';
      const size = (Math.random() * 2.8 + 1).toFixed(1);
      star.style.width = `${size}px`;
      star.style.height = `${size}px`;
      star.style.left = `${Math.random() * 100}vw`;
      star.style.top = `${Math.random() * 100}vh`;
      star.style.setProperty('--duration', `${(Math.random() * 3 + 2).toFixed(1)}s`);
      star.style.animationDelay = `${(Math.random() * 4).toFixed(1)}s`;
      this.starsContainer.appendChild(star);
    }
  }

  bindEvents() {
    // 模式切換
    document.querySelectorAll('.mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedMode = btn.dataset.mode;
        this.timeSelectorGroup.style.display = this.selectedMode === 'timed' ? 'block' : 'none';
        this.updateHUD();
      });
    });

    // 限時秒數切換
    document.querySelectorAll('.diff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedTime = parseInt(btn.dataset.time, 10);
        this.updateHUD();
      });
    });

    // 主流程按鈕
    document.getElementById('start-btn').addEventListener('click', () => this.startGame());
    document.getElementById('restart-btn').addEventListener('click', () => this.startGame());
    document.getElementById('resume-btn').addEventListener('click', () => this.togglePause());
    document.getElementById('quit-btn').addEventListener('click', () => this.returnHome());
    document.getElementById('back-home-btn').addEventListener('click', () => this.returnHome());
    this.pauseBtn.addEventListener('click', () => this.togglePause());

    // 靜音切換
    this.muteBtn.addEventListener('click', () => this.toggleMute());

    // 大笑必殺技按鈕
    this.skillBtn.addEventListener('click', () => this.activateLaughBomb());

    // 排行榜與成就彈窗
    document.getElementById('open-records-btn').addEventListener('click', () => this.openRecords());
    document.getElementById('close-records-btn').addEventListener('click', () => this.closeRecords());
    this.recordsModal.addEventListener('click', (e) => {
      if (e.target === this.recordsModal) this.closeRecords();
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      });
    });

    document.querySelectorAll('.lb-filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.lb-filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentLbFilter = btn.dataset.key;
        this.renderLeaderboard();
      });
    });

    document.getElementById('clear-data-btn').addEventListener('click', () => {
      if (confirm('確定要清除所有模式的排行榜與已解鎖成就嗎？')) {
        this.storage.clearAll();
        this.renderLeaderboard();
        this.renderAchievements();
        this.updateHUD();
      }
    });

    // 點擊空白處斷 Combo（使用 pointerdown 防止子元素 click 誤觸）
    this.gameArea.addEventListener('pointerdown', (e) => {
      if (this.isRunning && !this.isPaused && e.target === this.gameArea) {
        this.totalClicks++;
        this.breakCombo();
        const pos = this.toAreaCoords(e.clientX, e.clientY);
        this.spawnRipple(pos.x, pos.y, 'danger');
      }
    });

    // 鍵盤快捷鍵
    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        if (this.isRunning && !this.isPaused && this.energy >= 100) {
          e.preventDefault();
          this.activateLaughBomb();
        }
      } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        if (!this.recordsModal.classList.contains('hidden')) {
          this.closeRecords();
        } else if (this.isRunning) {
          this.togglePause();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        this.toggleMute();
      }
    });

    document.addEventListener('gesturestart', (e) => e.preventDefault());
  }

  toggleMute() {
    const isMuted = this.audio.toggleMute();
    this.muteBtn.textContent = isMuted ? '🔇' : '🔊';
    this.muteBtn.title = isMuted ? '取消靜音 (M)' : '靜音 (M)';
  }

  toAreaCoords(clientX, clientY) {
    const rect = this.gameArea.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  // ─── 遊戲流程控制 ──────────────────────────────
  startGame() {
    this.clearAllTimers();

    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.totalClicks = 0;
    this.hits = 0;
    this.lives = 3;
    this.elapsedSec = 0;
    this.energy = 0;
    this.goldenHits = 0;
    this.bombsDodged = 0;
    this.bossesDefeated = 0;
    this.skillUsedCount = 0;
    this.sessionAchievements = [];
    this.nextBossScore = 150;
    this.isFrozen = false;
    this.freezeRemainingMs = 0;

    if (this.selectedMode === 'timed') this.timeLeft = this.selectedTime;
    else if (this.selectedMode === 'rush') this.timeLeft = CONFIG.rushStartTime;
    else this.timeLeft = 0; // survival counts up

    this.activeNaivas = [];
    this.gameArea.innerHTML = '';

    this.startModal.classList.add('hidden');
    this.endModal.classList.add('hidden');
    this.pauseModal.classList.add('hidden');
    this.recordsModal.classList.add('hidden');
    this.skillWrap.classList.remove('hidden');

    this.isRunning = true;
    this.isPaused = false;
    this.pauseBtn.textContent = '⏸';
    document.body.classList.remove('fever-mode', 'freeze-mode', 'hurt-flash', 'screen-shake');
    this.timerEl.style.color = 'var(--danger-color)';
    this.livesEl.style.display = this.selectedMode === 'survival' ? 'flex' : 'none';

    this.updateHUD();
    this.updateSkillBar();
    this.audio.playBGM();

    this.scheduleNextSpawn();
    this.countdownTimer = setInterval(() => this.tick(), 1000);
  }

  returnHome() {
    this.clearAllTimers();
    this.isRunning = false;
    this.isPaused = false;
    this.audio.stopBGM();
    this.activeNaivas = [];
    this.gameArea.innerHTML = '';
    document.body.classList.remove('fever-mode', 'freeze-mode', 'hurt-flash', 'screen-shake');

    this.pauseModal.classList.add('hidden');
    this.endModal.classList.add('hidden');
    this.skillWrap.classList.add('hidden');
    this.startModal.classList.remove('hidden');
    this.livesEl.style.display = 'none';
    this.updateHUD();
  }

  clearAllTimers() {
    clearTimeout(this.spawnTimer);
    clearInterval(this.countdownTimer);
    clearTimeout(this.freezeTimer);
    this.spawnTimer = null;
    this.countdownTimer = null;
    this.freezeTimer = null;
    this.activeNaivas.forEach(item => clearTimeout(item.timerId));
  }

  getSpawnInterval() {
    let base;
    if (this.selectedMode === 'timed') {
      const ratio = Math.max(0, this.timeLeft / this.selectedTime);
      base = 460 + ratio * 440; // 900ms -> 460ms
    } else if (this.selectedMode === 'survival') {
      base = Math.max(380, 920 - this.elapsedSec * 9);
    } else {
      // rush
      base = Math.max(370, 820 - this.elapsedSec * 7);
    }
    return this.isFrozen ? base * 1.65 : base;
  }

  scheduleNextSpawn() {
    if (!this.isRunning || this.isPaused) return;
    this.spawnNaiva();
    this.spawnTimer = setTimeout(() => this.scheduleNextSpawn(), this.getSpawnInterval());
  }

  tick() {
    if (!this.isRunning || this.isPaused) return;
    this.elapsedSec++;

    if (this.selectedMode === 'survival') {
      this.updateHUD();
      return;
    }

    // timed & rush
    if (!this.isFrozen) {
      this.timeLeft = Math.max(0, this.timeLeft - 1);
    } else {
      // 冰凍時時間流逝減半感：隔秒扣1
      if (this.elapsedSec % 2 === 0) {
        this.timeLeft = Math.max(0, this.timeLeft - 1);
      }
    }
    this.updateHUD();

    if (this.timeLeft <= 5 && this.timeLeft > 0) {
      this.timerEl.style.color = '#ff1744';
      this.timerEl.style.transform = 'scale(1.16)';
      setTimeout(() => { this.timerEl.style.transform = 'scale(1)'; }, 200);
    }

    if (this.timeLeft <= 0) {
      this.endGame();
    }
  }

  // ─── 生成各種奶娃 ──────────────────────────────
  rollNaivaType() {
    const hasBoss = this.activeNaivas.some(n => n.type === 'boss');
    if (!hasBoss && this.score >= this.nextBossScore) {
      this.nextBossScore += 220;
      return 'boss';
    }

    const r = Math.random();
    if (this.selectedMode !== 'survival' && r < 0.08) return 'time';
    if (r < 0.14) return 'ice';
    const bombChance = this.selectedMode === 'survival' ? 0.17 : 0.13;
    if (r < 0.14 + bombChance) return 'bomb';
    if (r < 0.14 + bombChance + 0.16) return 'golden';
    return 'normal';
  }

  spawnNaiva() {
    if (!this.isRunning || this.isPaused) return;
    if (this.activeNaivas.length >= CONFIG.maxOnScreen) return;

    const areaW = this.gameArea.clientWidth;
    const areaH = this.gameArea.clientHeight;
    const type = this.rollNaivaType();

    const size = type === 'boss'
      ? Math.min(165, Math.max(130, areaW * 0.24))
      : Math.floor(Math.random() * 44 + 80);

    // 預留底部能量條空間
    const bottomSafe = 72;
    const x = Math.max(12, Math.min(areaW - size - 16, Math.random() * (areaW - size)));
    const y = Math.max(12, Math.min(areaH - size - bottomSafe, Math.random() * Math.max(40, areaH - size - bottomSafe)));

    const el = document.createElement('div');
    const animClass = type === 'normal' ? 'floating' : type;
    el.className = `naiva popping-in ${animClass}`;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const img = document.createElement('img');
    img.src = CONFIG.imgSrc;
    img.draggable = false;
    img.alt = type;
    el.appendChild(img);

    const badgeMap = { golden: '👑', time: '⏰', ice: '❄️', bomb: '💣', boss: '😈' };
    if (badgeMap[type]) {
      const badge = document.createElement('div');
      badge.className = 'naiva-badge';
      badge.textContent = badgeMap[type];
      el.appendChild(badge);
    }

    let hpFill = null;
    if (type === 'boss') {
      const hpBar = document.createElement('div');
      hpBar.className = 'boss-hp-bar';
      hpFill = document.createElement('div');
      hpFill.className = 'boss-hp-fill';
      hpBar.appendChild(hpFill);
      el.appendChild(hpBar);
    }

    const lifeBase =
      type === 'boss' ? 6800 :
      type === 'golden' ? 2100 :
      type === 'bomb' ? 2500 :
      type === 'time' ? 2300 :
      type === 'ice' ? 2400 :
      (2700 + Math.random() * 1000);

    const lifeMs = this.isFrozen ? lifeBase * 1.65 : lifeBase;

    const item = {
      el,
      type,
      size,
      hp: type === 'boss' ? CONFIG.bossMaxHp : 1,
      maxHp: type === 'boss' ? CONFIG.bossMaxHp : 1,
      hpFill,
      remainingMs: lifeMs,
      startedAt: Date.now(),
      timerId: null,
      dead: false
    };

    el.addEventListener('pointerdown', (e) => this.onNaivaClick(e, item));
    this.gameArea.appendChild(el);
    this.activeNaivas.push(item);

    this.startNaivaTimer(item, lifeMs);
  }

  startNaivaTimer(item, durationMs) {
    clearTimeout(item.timerId);
    item.startedAt = Date.now();
    item.remainingMs = durationMs;
    item.timerId = setTimeout(() => {
      if (!item.dead && this.isRunning && !this.isPaused) {
        this.onNaivaExpire(item);
      }
    }, durationMs);
  }

  onNaivaExpire(item) {
    if (item.dead) return;
    item.dead = true;
    this.removeFromList(item);
    if (item.el.parentNode) item.el.parentNode.removeChild(item.el);

    if (item.type === 'bomb') {
      // 成功避開炸彈！
      this.bombsDodged++;
      if (this.bombsDodged >= 4) this.tryUnlockAchievement('bomb_dodger');
      return;
    }

    // 漏掉普通 / 特殊奶娃會斷 combo；生存模式還會扣 1 顆心（漏掉普通/黃金/Boss）
    this.breakCombo();
    if (this.selectedMode === 'survival' && (item.type === 'normal' || item.type === 'golden' || item.type === 'boss')) {
      this.loseLife(item.el.offsetLeft + item.size / 2, item.el.offsetTop);
    }
  }

  onNaivaClick(e, item) {
    if (!this.isRunning || this.isPaused || item.dead) return;
    e.stopPropagation();

    const pos = this.toAreaCoords(e.clientX, e.clientY);
    this.totalClicks++;

    // 💣 點到炸彈！
    if (item.type === 'bomb') {
      item.dead = true;
      clearTimeout(item.timerId);
      this.audio.playBombSound();
      this.triggerScreenShake();
      this.triggerHurtFlash();
      this.breakCombo();
      this.spawnRipple(pos.x, pos.y, 'danger');
      this.spawnParticles(pos.x, pos.y, 14, 'danger');

      if (this.selectedMode === 'survival') {
        this.spawnFloatingText(pos.x, pos.y - 20, '💥 -1❤️', 'danger');
        this.loseLife(pos.x, pos.y);
      } else {
        this.timeLeft = Math.max(0, this.timeLeft - CONFIG.bombPenaltySec);
        this.score = Math.max(0, this.score - 20);
        this.spawnFloatingText(pos.x, pos.y - 20, `💥 -${CONFIG.bombPenaltySec}s`, 'danger');
        this.updateHUD();
        if (this.timeLeft <= 0) this.endGame();
      }

      item.el.classList.remove('popping-in', 'bomb');
      item.el.classList.add('clicked');
      this.removeFromList(item);
      setTimeout(() => item.el.remove(), 300);
      return;
    }

    // 😈 魔王 Boss 需要連點多下
    if (item.type === 'boss' && item.hp > 1) {
      item.hp--;
      this.hits++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      this.addEnergy(5);
      this.score += 10;

      if (item.hpFill) {
        item.hpFill.style.width = `${(item.hp / item.maxHp) * 100}%`;
      }
      item.el.classList.remove('boss-hit', 'popping-in');
      void item.el.offsetWidth;
      item.el.classList.add('boss-hit');

      this.audio.playBossHit();
      if (this.combo >= 5) document.body.classList.add('fever-mode');
      if (this.combo >= 10) this.tryUnlockAchievement('combo_10');
      if (this.score >= 500) this.tryUnlockAchievement('score_500');
      this.spawnRipple(pos.x, pos.y);
      this.spawnParticles(pos.x, pos.y, 6, 'boss');
      this.spawnFloatingText(pos.x, pos.y - 24, `HIT! (${item.hp})`, 'boss');
      this.updateHUD(true);
      return;
    }

    // 正常消除
    this.killNaiva(item, pos.x, pos.y, false);
  }

  killNaiva(item, fxX, fxY, bySkill) {
    if (item.dead) return;
    item.dead = true;
    clearTimeout(item.timerId);
    item.el.classList.remove('popping-in', 'floating', 'golden', 'time', 'ice', 'boss', 'boss-hit');
    item.el.classList.add('clicked');

    if (!bySkill) this.hits++;
    this.combo++;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;

    // 極速狂歡模式每擊加時
    if (this.selectedMode === 'rush') {
      this.timeLeft += CONFIG.rushHitBonus;
    }

    // 連擊基礎分數
    let basePts = 10;
    if (this.combo >= 10) basePts = 40;
    else if (this.combo >= 5) basePts = 30;
    else if (this.combo >= 3) basePts = 20;

    let finalPts = basePts;
    let label = `+${finalPts}`;
    let textClass = '';
    let particleTheme = 'normal';

    if (item.type === 'golden') {
      finalPts = basePts * 3;
      label = `+${finalPts} 👑`;
      textClass = 'golden';
      particleTheme = 'golden';
      this.goldenHits++;
      if (!bySkill) this.audio.playGoldenChime();
      if (this.goldenHits >= 3) this.tryUnlockAchievement('golden_hunter');
    } else if (item.type === 'time') {
      this.timeLeft += CONFIG.timeBonusSec;
      label = `+${CONFIG.timeBonusSec}s ⏰`;
      textClass = 'time';
      particleTheme = 'time';
      this.timerEl.classList.add('bonus-flash');
      setTimeout(() => this.timerEl.classList.remove('bonus-flash'), 350);
      if (!bySkill) this.audio.playTimeBonus();
    } else if (item.type === 'ice') {
      this.activateFreeze();
      label = `❄️ 慢動作!`;
      textClass = 'ice';
      particleTheme = 'ice';
      if (!bySkill) this.audio.playFreezeSound();
    } else if (item.type === 'boss') {
      finalPts = CONFIG.bossScoreBonus;
      label = `BOSS 擊破! +${finalPts}`;
      textClass = 'boss';
      particleTheme = 'golden';
      this.bossesDefeated++;
      this.triggerScreenShake();
      if (!bySkill) this.audio.playBossDefeat();
      this.tryUnlockAchievement('boss_slayer');
    } else {
      if (this.combo >= 5) label += ' 🔥';
      if (!bySkill) {
        const pitch = 1.0 + Math.min(0.65, this.combo * 0.045);
        this.audio.playLaughSound(pitch);
      }
    }

    this.score += finalPts;
    if (!bySkill) this.addEnergy(item.type === 'golden' ? 14 : item.type === 'boss' ? 25 : CONFIG.energyPerHit);

    if (this.combo >= 5) document.body.classList.add('fever-mode');
    if (this.combo >= 10) this.tryUnlockAchievement('combo_10');
    if (this.score >= 500) this.tryUnlockAchievement('score_500');

    this.spawnFloatingText(fxX, fxY - 18, label, textClass);
    this.spawnRipple(fxX, fxY, item.type === 'ice' ? 'ice' : '');
    this.spawnParticles(fxX, fxY, item.type === 'boss' ? 22 : item.type === 'golden' ? 14 : 7, particleTheme);

    this.removeFromList(item);
    this.updateHUD(true);
    setTimeout(() => item.el.remove(), 300);
  }

  removeFromList(item) {
    const idx = this.activeNaivas.indexOf(item);
    if (idx !== -1) this.activeNaivas.splice(idx, 1);
  }

  breakCombo() {
    this.combo = 0;
    document.body.classList.remove('fever-mode');
    this.updateHUD();
  }

  loseLife(fxX, fxY) {
    this.lives = Math.max(0, this.lives - 1);
    this.triggerHurtFlash();
    this.triggerScreenShake();
    this.spawnFloatingText(fxX, fxY, '💔 -1', 'danger');
    this.updateHUD();
    if (this.lives <= 0) {
      this.endGame();
    }
  }

  // ─── 冰凍慢動作技能 ──────────────────────────────
  activateFreeze() {
    clearTimeout(this.freezeTimer);
    this.isFrozen = true;
    this.freezeRemainingMs = CONFIG.freezeDurationMs;
    this.freezeStartAt = Date.now();
    document.body.classList.add('freeze-mode');

    // 延長現有奶娃剩餘存在時間
    this.activeNaivas.forEach(item => {
      if (item.dead) return;
      const elapsed = Date.now() - item.startedAt;
      const remain = Math.max(600, item.remainingMs - elapsed) + 1800;
      this.startNaivaTimer(item, remain);
    });

    this.freezeTimer = setTimeout(() => {
      this.isFrozen = false;
      this.freezeRemainingMs = 0;
      document.body.classList.remove('freeze-mode');
    }, CONFIG.freezeDurationMs);
  }

  // ─── 主動必殺技：大笑全清 ──────────────────────────
  addEnergy(amount) {
    this.energy = Math.min(100, this.energy + amount);
    this.updateSkillBar();
  }

  updateSkillBar() {
    const pct = Math.round(this.energy);
    this.skillFill.style.width = `${pct}%`;
    if (pct >= 100) {
      this.skillBtn.disabled = false;
      this.skillBtn.classList.add('ready');
      this.skillText.textContent = '💥 大笑全清！點擊 / Space';
    } else {
      this.skillBtn.disabled = true;
      this.skillBtn.classList.remove('ready');
      this.skillText.textContent = `⚡ 大笑全清 ${pct}%`;
    }
  }

  activateLaughBomb() {
    if (!this.isRunning || this.isPaused || this.energy < 100) return;

    this.energy = 0;
    this.skillUsedCount++;
    this.updateSkillBar();
    this.audio.playSkillWave();
    this.triggerScreenShake();
    this.tryUnlockAchievement('skill_master');

    // 震撼波視覺
    const wave = document.createElement('div');
    wave.className = 'laugh-shockwave';
    document.body.appendChild(wave);
    setTimeout(() => wave.remove(), 700);

    // 清除畫面上所有非炸彈奶娃，並重創魔王
    const targets = [...this.activeNaivas];
    targets.forEach(item => {
      if (item.dead || item.type === 'bomb') return;
      const cx = item.el.offsetLeft + item.size / 2;
      const cy = item.el.offsetTop + item.size / 2;

      if (item.type === 'boss' && item.hp > 3) {
        item.hp -= 3;
        if (item.hpFill) item.hpFill.style.width = `${(item.hp / item.maxHp) * 100}%`;
        this.spawnFloatingText(cx, cy - 20, '💥 -3 HP!', 'boss');
        this.spawnParticles(cx, cy, 12, 'golden');
      } else {
        this.killNaiva(item, cx, cy, true);
      }
    });
  }

  // ─── 特效工具 ──────────────────────────────────
  triggerScreenShake() {
    document.body.classList.remove('screen-shake');
    void document.body.offsetWidth;
    document.body.classList.add('screen-shake');
    setTimeout(() => document.body.classList.remove('screen-shake'), 340);
  }

  triggerHurtFlash() {
    document.body.classList.add('hurt-flash');
    setTimeout(() => document.body.classList.remove('hurt-flash'), 220);
  }

  spawnFloatingText(x, y, text, extraClass = '') {
    const fs = document.createElement('div');
    fs.className = `float-score ${extraClass}`;
    fs.textContent = text;
    fs.style.left = `${x}px`;
    fs.style.top = `${y}px`;
    this.gameArea.appendChild(fs);
    setTimeout(() => fs.remove(), 900);
  }

  spawnRipple(x, y, extraClass = '') {
    const rip = document.createElement('div');
    rip.className = `ripple ${extraClass}`;
    rip.style.left = `${x}px`;
    rip.style.top = `${y}px`;
    this.gameArea.appendChild(rip);
    setTimeout(() => rip.remove(), 560);
  }

  spawnParticles(x, y, count, theme = 'normal') {
    const palettes = {
      normal: ['#FFD700', '#2ED573', '#70A1FF', '#FF6B6B'],
      golden: ['#FFD700', '#FFA500', '#FFFFFF', '#FFE066'],
      time: ['#54A0FF', '#70A1FF', '#FFFFFF'],
      ice: ['#00E5FF', '#B2EBF2', '#FFFFFF'],
      danger: ['#FF1744', '#FF6B6B', '#FFA500'],
      boss: ['#FF2E88', '#FFD700', '#FFFFFF']
    };
    const colors = palettes[theme] || palettes.normal;

    for (let i = 0; i < count; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const dist = Math.random() * 70 + 38;
      const sz = Math.random() * 7 + 4;

      p.style.width = `${sz}px`;
      p.style.height = `${sz}px`;
      p.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
      p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);

      this.gameArea.appendChild(p);
      setTimeout(() => p.remove(), 660);
    }
  }

  // ─── 成就系統 ──────────────────────────────────
  tryUnlockAchievement(id) {
    if (!this.storage.unlockAchievement(id)) return;
    const ach = ACHIEVEMENTS.find(a => a.id === id);
    if (!ach) return;
    this.sessionAchievements.push(ach);
    this.audio.playAchievement();

    const toast = document.createElement('div');
    toast.className = 'ach-toast';
    toast.innerHTML = `
      <div class="ach-toast-icon">${ach.icon}</div>
      <div>
        <div class="ach-toast-title">解鎖成就！</div>
        <div class="ach-toast-name">${ach.title}</div>
      </div>
    `;
    this.toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 3300);
  }

  // ─── HUD 與暫停 ──────────────────────────────────
  updateHUD(animateCombo = false) {
    this.scoreEl.textContent = `⭐ ${this.score}`;
    const hi = this.storage.getHighScore(this.modeKey);
    this.highScoreEl.textContent = `🏆 最高: ${hi}`;
    this.modeBadgeEl.textContent = MODE_LABELS[this.modeKey] || '';

    if (this.selectedMode === 'survival') {
      this.timerEl.textContent = `⌛ ${this.elapsedSec}s`;
      this.livesEl.textContent = '❤️'.repeat(this.lives) + '🖤'.repeat(Math.max(0, 3 - this.lives));
    } else {
      this.timerEl.textContent = `⏱ ${Math.ceil(this.timeLeft)}`;
    }

    if (this.combo >= 10) {
      this.comboEl.textContent = `💥 FEVER ×${this.combo}!`;
      this.comboEl.style.color = '#ff4757';
    } else if (this.combo >= 5) {
      this.comboEl.textContent = `🔥 連擊 ×${this.combo}`;
      this.comboEl.style.color = '#ffa500';
    } else if (this.combo >= 3) {
      this.comboEl.textContent = `✨ 連擊 ×${this.combo}`;
      this.comboEl.style.color = '#2ed573';
    } else {
      this.comboEl.textContent = '';
    }

    if (animateCombo && this.combo >= 3) {
      this.comboEl.classList.remove('combo-bounce');
      void this.comboEl.offsetWidth;
      this.comboEl.classList.add('combo-bounce');
    }
  }

  togglePause() {
    if (!this.isRunning) return;
    this.isPaused = !this.isPaused;

    if (this.isPaused) {
      this.audio.pauseBGM();
      this.pauseModal.classList.remove('hidden');
      this.pauseBtn.textContent = '▶';
      clearTimeout(this.spawnTimer);

      // 暫停所有奶娃倒數計時
      const now = Date.now();
      this.activeNaivas.forEach(item => {
        clearTimeout(item.timerId);
        item.remainingMs = Math.max(200, item.remainingMs - (now - item.startedAt));
      });

      if (this.isFrozen) {
        clearTimeout(this.freezeTimer);
        this.freezeRemainingMs = Math.max(0, this.freezeRemainingMs - (now - this.freezeStartAt));
      }
    } else {
      this.audio.playBGM();
      this.pauseModal.classList.add('hidden');
      this.pauseBtn.textContent = '⏸';

      this.activeNaivas.forEach(item => {
        if (!item.dead) this.startNaivaTimer(item, item.remainingMs);
      });

      if (this.isFrozen && this.freezeRemainingMs > 0) {
        this.freezeStartAt = Date.now();
        this.freezeTimer = setTimeout(() => {
          this.isFrozen = false;
          this.freezeRemainingMs = 0;
          document.body.classList.remove('freeze-mode');
        }, this.freezeRemainingMs);
      }

      this.scheduleNextSpawn();
    }
  }

  // ─── 結算 ──────────────────────────────────────
  endGame() {
    if (!this.isRunning) return;
    this.isRunning = false;
    this.clearAllTimers();
    this.audio.stopBGM();
    document.body.classList.remove('fever-mode', 'freeze-mode', 'hurt-flash');
    this.skillWrap.classList.add('hidden');

    const accuracy = this.totalClicks > 0
      ? Math.min(100, Math.round((this.hits / this.totalClicks) * 100))
      : 0;

    // 成就檢查
    this.tryUnlockAchievement('first_laugh');
    if (accuracy >= 95 && this.hits >= 15) this.tryUnlockAchievement('sharpshooter');

    // 寫入排行榜
    const today = new Date();
    const dateStr = `${today.getMonth() + 1}/${today.getDate()}`;
    const isNewRecord = this.storage.addRecord(this.modeKey, {
      score: this.score,
      maxCombo: this.maxCombo,
      accuracy,
      date: dateStr
    });

    let grade = '🤣 再接再厲！';
    if (this.score >= 700) grade = '👑 傳說級奶娃神明！';
    else if (this.score >= 500) grade = '🏆 大笑狂暴至尊！';
    else if (this.score >= 320) grade = '🔥 終極手速大師！';
    else if (this.score >= 180) grade = '😄 手速高手！';
    else if (this.score >= 90) grade = '👍 表現不錯！';

    document.getElementById('end-mode-label').textContent = MODE_LABELS[this.modeKey] || '';
    document.getElementById('final-score-val').textContent = `${this.score} 分`;
    document.getElementById('final-grade').textContent = grade;
    document.getElementById('stat-accuracy').textContent = `${accuracy}%`;
    document.getElementById('stat-max-combo').textContent = `×${this.maxCombo}`;
    document.getElementById('stat-bosses').textContent = `${this.bossesDefeated}`;
    document.getElementById('stat-dodged').textContent = `${this.bombsDodged}`;
    document.getElementById('new-record-tag').style.display = isNewRecord ? 'inline-block' : 'none';

    const endAchEl = document.getElementById('end-new-achievements');
    endAchEl.innerHTML = this.sessionAchievements.length
      ? this.sessionAchievements.map(a => `<span class="end-ach-pill">${a.icon} 新成就：${a.title}</span>`).join('')
      : '';

    this.updateHUD();
    setTimeout(() => {
      this.gameArea.innerHTML = '';
      this.activeNaivas = [];
      this.endModal.classList.remove('hidden');
    }, 420);
  }

  // ─── 排行榜與成就 UI ──────────────────────────────
  openRecords() {
    this.currentLbFilter = this.modeKey;
    document.querySelectorAll('.lb-filter-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.key === this.currentLbFilter);
    });
    this.renderLeaderboard();
    this.renderAchievements();
    this.recordsModal.classList.remove('hidden');
  }

  closeRecords() {
    this.recordsModal.classList.add('hidden');
  }

  renderLeaderboard() {
    const listEl = document.getElementById('leaderboard-list');
    const entries = this.storage.getLeaderboard(this.currentLbFilter);
    const medals = ['🥇', '🥈', '🥉', '4.', '5.'];

    if (!entries.length) {
      listEl.innerHTML = '<li class="lb-empty">目前還沒有此模式的紀錄，快去挑戰一局吧！🤣</li>';
      return;
    }

    listEl.innerHTML = entries.map((e, i) => `
      <li class="lb-row">
        <span class="lb-rank">${medals[i] || `${i + 1}.`}</span>
        <span class="lb-score">${e.score} 分</span>
        <span class="lb-meta">連擊 ×${e.maxCombo || 0} ｜ 命中 ${e.accuracy || 0}% ｜ ${e.date || ''}</span>
      </li>
    `).join('');
  }

  renderAchievements() {
    const gridEl = document.getElementById('achievements-grid');
    document.getElementById('ach-count').textContent = `${this.storage.getUnlockedCount()}/${ACHIEVEMENTS.length}`;

    gridEl.innerHTML = ACHIEVEMENTS.map(ach => {
      const unlocked = this.storage.hasAchievement(ach.id);
      return `
        <div class="ach-card ${unlocked ? 'unlocked' : ''}">
          <div class="ach-card-icon">${ach.icon}</div>
          <div>
            <div class="ach-card-title">${ach.title}</div>
            <div class="ach-card-desc">${ach.desc}</div>
          </div>
        </div>
      `;
    }).join('');
  }
}

// ─── 初始化遊戲 ──────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  window.naivaGame = new NaivaGame();
});
