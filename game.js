/* ============================================================================
   STANDARD DECK DUNGEON (V1.0) — OSR EDITION
   - Custom OSR B&W Playing Card Art Loader (assets/art/*.png|jpg|jpeg|webp)
   - Full English Official Rules (Solo | Co-op PvE | Competitive PvP)
   - Cryptographic Unbiased Shuffle (window.crypto.getRandomValues)
   - 3D Card Flips, Fate Deck Riffle Shuffle, Combat Slash, Damage & Heal FX
   - Procedural Web Audio API SFX & Dark Dungeon BGM
   - Local Hotseat + Online P2P via PeerJS
   ============================================================================ */

const ROWS = 5;
const COLS = 7;
const VOID_SET = new Set(["1,1", "1,2", "1,4", "1,5", "3,1", "3,2", "3,4", "3,5"]);
const START_POS = { r: 2, c: 3 };

/* ============================================================================
   1. CRYPTOGRAPHICALLY UNBIASED RNG & SHUFFLE
   ============================================================================ */
function cryptoRandInt(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  let val;
  do {
    window.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limit);
  return val % maxExclusive;
}

function cryptoShuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = cryptoRandInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawFateCards(count = 1) {
  // Fresh cryptographic shuffle of the full 5-card Fate Deck every single check
  const deck = cryptoShuffle([6, 7, 8, 9, 10]);
  return deck.slice(0, count);
}

/* ============================================================================
   2. OSR ART ASSET RESOLVER (DIRECT MAP TO assets/cards/)
   ============================================================================ */
const ART_DIR = "assets/cards";
const ART_FILES = {
  exit: "exit.png",
  merchant: "merchant.png",
  spike_trap: "spike_trap.png",
  pit_trap: "pit_trap.png",
  dead_end: "dead_end.png",
  chest: "chest.png",
  locked_door: "locked_door.png",
  fountain: "fountain.png",
  secret_passage: "secret passage.png",
  gem: "gem.png",
  slime: "slime.png",
  skeleton: "skeleton.png",
  swamp_troll: "swamp_troll.png",
  magic_shield: "magic_shield.png",
  undead_dragon: "undead_dragon.png",
  rusty_key: "rusty_key.png",
  magic_rope: "magic_rope.png",
  retry_potion: "retry_potion.png"
};

function getArtUrl(key) {
  const filename = ART_FILES[key] || `${key}.png`;
  return encodeURI(`${ART_DIR}/${filename}`);
}

function preloadAllArt() {
  return Promise.all(
    Object.keys(ART_FILES).map((key) => new Promise((resolve) => {
      const img = new Image();
      img.onload = resolve;
      img.onerror = () => {
        console.warn(`[SDD Art] Failed to load: ${getArtUrl(key)}`);
        resolve();
      };
      img.src = getArtUrl(key);
    }))
  );
}

window.sddArtFallback = function (imgEl, key) {
  if (imgEl.dataset.fbDone) return;
  imgEl.dataset.fbDone = "1";

  // Fallback between space and underscore naming (e.g. secret passage.png <-> secret_passage.png)
  const altName = (ART_FILES[key] || `${key}.png`).includes(" ")
    ? `${key}.png`
    : `${key.replace(/_/g, " ")}.png`;
  const altUrl = encodeURI(`${ART_DIR}/${altName}`);

  if (imgEl.getAttribute("src") !== altUrl) {
    imgEl.src = altUrl;
  } else {
    imgEl.onerror = null;
  }
};

/* ============================================================================
   3. WEB AUDIO API — PROCEDURAL SFX & DARK DUNGEON BGM
   ============================================================================ */
const AudioEngine = (() => {
  let ctx = null;
  let sfxEnabled = true;
  let bgmEnabled = false;
  let bgmTimer = null;
  let droneNodes = null;

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function noiseBuffer(c, duration) {
    const len = Math.floor(c.sampleRate * duration);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function playTone(freq, dur, type = "sine", vol = 0.14, delay = 0, endFreq = null) {
    if (!sfxEnabled) return;
    const c = ensureCtx();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function playNoise(dur, filterFreq, q, vol, delay = 0, filterType = "bandpass") {
    if (!sfxEnabled) return;
    const c = ensureCtx();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c, dur);
    const flt = c.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(filterFreq, t0);
    flt.Q.setValueAtTime(q, t0);
    const gain = c.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(flt);
    flt.connect(gain);
    gain.connect(c.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function startBgmInternal() {
    const c = ensureCtx();
    if (!c || droneNodes) return;

    // Subtle brooding dungeon drone (D2 + A2 filtered)
    const master = c.createGain();
    master.gain.setValueAtTime(0.001, c.currentTime);
    master.gain.linearRampToValueAtTime(0.055, c.currentTime + 2.0);
    master.connect(c.destination);

    const flt = c.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(240, c.currentTime);
    flt.connect(master);

    const osc1 = c.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(73.42, c.currentTime); // D2
    const osc2 = c.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(110.0, c.currentTime); // A2

    osc1.connect(flt);
    osc2.connect(flt);
    osc1.start();
    osc2.start();
    droneNodes = { master, osc1, osc2 };

    // Sparse dark medieval D-Dorian/minor plucked arpeggio notes
    const scale = [146.83, 174.61, 220.0, 261.63, 293.66, 329.63, 349.23, 220.0, 164.81];
    let step = 0;
    bgmTimer = setInterval(() => {
      if (!bgmEnabled || !ctx) return;
      const now = ctx.currentTime;
      const note = scale[(step + cryptoRandInt(3)) % scale.length];
      step++;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      o.type = "triangle";
      o.frequency.setValueAtTime(note, now);
      f.type = "lowpass";
      f.frequency.setValueAtTime(900, now);
      f.frequency.exponentialRampToValueAtTime(260, now + 1.4);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.045, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
      o.connect(f);
      f.connect(g);
      g.connect(ctx.destination);
      o.start(now);
      o.stop(now + 1.7);
    }, 1550);
  }

  function stopBgmInternal() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
    if (droneNodes && ctx) {
      try {
        droneNodes.master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2);
        const old = droneNodes;
        setTimeout(() => {
          try { old.osc1.stop(); old.osc2.stop(); } catch {}
        }, 500);
      } catch {}
      droneNodes = null;
    }
  }

  return {
    unlock: () => ensureCtx(),
    isSfxOn: () => sfxEnabled,
    isBgmOn: () => bgmEnabled,
    toggleSfx: () => {
      sfxEnabled = !sfxEnabled;
      if (sfxEnabled) AudioEngine.playFlip();
      return sfxEnabled;
    },
    toggleBgm: () => {
      bgmEnabled = !bgmEnabled;
      if (bgmEnabled) startBgmInternal();
      else stopBgmInternal();
      return bgmEnabled;
    },
    playDeal: (delay = 0) => {
      playNoise(0.055, 1900, 1.4, 0.08, delay);
    },
    playFlip: () => {
      playNoise(0.09, 2400, 1.2, 0.16, 0);
      playTone(210, 0.07, "triangle", 0.08, 0.02, 340);
    },
    playShuffleBurst: () => {
      for (let i = 0; i < 6; i++) {
        playNoise(0.04, 2200 + i * 180, 1.8, 0.11, i * 0.068);
      }
    },
    playResolve: () => {
      playTone(330, 0.12, "triangle", 0.1, 0, 440);
    },
    playSlash: () => {
      playNoise(0.18, 3200, 0.9, 0.24, 0, "highpass");
      playTone(540, 0.16, "sawtooth", 0.12, 0, 110);
    },
    playDamage: () => {
      playTone(130, 0.28, "sawtooth", 0.22, 0, 42);
      playNoise(0.22, 520, 0.8, 0.26, 0, "lowpass");
    },
    playShieldBreak: () => {
      playTone(980, 0.25, "square", 0.12, 0, 420);
      playNoise(0.25, 4200, 2.5, 0.2, 0.02);
    },
    playHeal: () => {
      playTone(392.0, 0.28, "sine", 0.13, 0.00);
      playTone(493.88, 0.30, "sine", 0.13, 0.09);
      playTone(587.33, 0.35, "sine", 0.14, 0.18);
      playTone(783.99, 0.48, "triangle", 0.13, 0.27);
    },
    playGem: () => {
      playTone(880, 0.22, "sine", 0.12, 0);
      playTone(1318.5, 0.36, "sine", 0.13, 0.08);
    },
    playUnlock: () => {
      playTone(520, 0.08, "square", 0.09, 0);
      playTone(760, 0.16, "triangle", 0.12, 0.09);
    },
    playScroll: () => {
      playTone(320, 0.38, "sine", 0.11, 0, 860);
      playNoise(0.32, 2800, 3.0, 0.09, 0.04);
    },
    playVictory: () => {
      [293.66, 369.99, 440.0, 587.33].forEach((f, i) => playTone(f, 0.45, "triangle", 0.15, i * 0.13));
    },
    playDefeat: () => {
      [220.0, 196.0, 164.81, 146.83].forEach((f, i) => playTone(f, 0.5, "sawtooth", 0.11, i * 0.18));
    }
  };
})();

/* ============================================================================
   4. OFFICIAL V1.0 GAME GOALS & CARD DEFINITIONS (FULL ENGLISH)
   ============================================================================ */
const GOAL_PRESETS = {
  "6789": [
    { type: "defeat_slime", target: 1, label: "Defeat 1 Slime" },
    { type: "take_gem", target: 1, label: "Take 1 Gem" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "6798": [
    { type: "defeat_skeleton", target: 1, label: "Defeat 1 Skeleton" },
    { type: "reveal_dead_end", target: 1, label: "Reveal 1 Dead End" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "6879": [
    { type: "open_chest", target: 1, label: "Open 1 Treasure Chest" },
    { type: "resolve_slime", target: 1, label: "Resolve 1 Slime" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "6897": [
    { type: "drink_fountain", target: 1, label: "Drink 1 Fickle Fountain" },
    { type: "defeat_troll", target: 1, label: "Defeat 1 Swamp Troll" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "6978": [
    { type: "defeat_slime", target: 1, label: "Defeat 1 Slime" },
    { type: "defeat_skeleton", target: 1, label: "Defeat 1 Skeleton" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "6987": [
    { type: "reveal_secret", target: 1, label: "Reveal 1 Secret Passage" },
    { type: "defeat_troll", target: 1, label: "Defeat 1 Swamp Troll" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7689": [
    { type: "defeat_skeleton", target: 1, label: "Defeat 1 Skeleton" },
    { type: "reveal_dead_end", target: 1, label: "Reveal 1 Dead End" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7698": [
    { type: "suffer_pit", target: 1, label: "Suffer 1 Pit Trap" },
    { type: "open_chest", target: 1, label: "Open 1 Treasure Chest" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7869": [
    { type: "find_rope", target: 1, label: "Find 1 Magic Rope" },
    { type: "drink_fountain", target: 1, label: "Drink 1 Fickle Fountain" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7896": [
    { type: "use_retry", target: 1, label: "Use 1 Retry Potion" },
    { type: "suffer_skeleton", target: 1, label: "Suffer 1 Skeleton" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7968": [
    { type: "purchase_scroll", target: 1, label: "Purchase 1 Spell Scroll" },
    { type: "resolve_spike", target: 1, label: "Resolve 1 Spike Trap" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "7986": [
    { type: "defeat_dragon", target: 1, label: "Defeat Undead Dragon" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8679": [
    { type: "suffer_spike", target: 1, label: "Suffer 1 Spike Trap" },
    { type: "suffer_pit", target: 1, label: "Suffer 1 Pit Trap" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8697": [
    { type: "suffer_fountain", target: 1, label: "Suffer 1 Fickle Fountain" },
    { type: "defeat_skeleton", target: 1, label: "Defeat 1 Skeleton" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8769": [
    { type: "open_chest", target: 1, label: "Open 1 Treasure Chest" },
    { type: "defeat_troll", target: 1, label: "Defeat 1 Swamp Troll" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8796": [
    { type: "use_rope", target: 1, label: "Use 1 Magic Rope" },
    { type: "suffer_troll", target: 1, label: "Suffer 1 Swamp Troll" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8967": [
    { type: "reveal_secret", target: 1, label: "Find 1 Secret Passage" },
    { type: "open_chest", target: 1, label: "Open 1 Treasure Chest" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "8976": [
    { type: "suffer_skeleton", target: 1, label: "Suffer 1 Skeleton" },
    { type: "defeat_troll", target: 1, label: "Defeat 1 Swamp Troll" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9678": [
    { type: "purchase_scroll", target: 1, label: "Purchase 1 Spell Scroll" },
    { type: "suffer_skeleton", target: 1, label: "Suffer 1 Skeleton" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9687": [
    { type: "hp_down_to_1", target: 1, label: "Suffer HP down to 1" },
    { type: "open_locked_door", target: 1, label: "Open 1 Locked Door" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9768": [
    { type: "take_gem", target: 1, label: "Find 1 Gem" },
    { type: "use_rope", target: 1, label: "Use 1 Magic Rope" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9786": [
    { type: "open_locked_door", target: 1, label: "Open 1 Locked Door" },
    { type: "defeat_skeleton", target: 1, label: "Defeat 1 Skeleton" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9867": [
    { type: "heal_fountain", target: 1, label: "Get Healed by 1 Fountain" },
    { type: "suffer_slime", target: 1, label: "Suffer 1 Slime" },
    { type: "reveal_exit", target: 1, label: "Reveal Dungeon Exit" }
  ],
  "9876": [
    { type: "never_lose_hp", target: 1, label: "Never lose any HP" },
    { type: "defeat_dragon", target: 1, label: "Defeat Undead Dragon" },
    { type: "reveal_exit", target: 1, label: "Find Dungeon Exit" }
  ]
};

function getCardMeta(suit, rank) {
  if (rank === "A" && suit === "S") return {
    kind: "exit", artKey: "exit", name: "Dungeon Exit", autoResolve: true,
    desc: "Auto-Resolves on reveal. Required to escape the dungeon once all other Game Goals are fulfilled."
  };
  if (rank === "A" && suit === "C") return {
    kind: "merchant", artKey: "merchant", name: "Scroll Merchant", autoResolve: true,
    desc: "Auto-Resolves. At the beginning of your turn, spend 1 Gem + Resolve to buy & cast a Spell Scroll."
  };
  if (rank === "2") return {
    kind: "spike", artKey: "spike_trap", name: "Spike Trap", autoResolve: false,
    desc: "Fate Check (2 cards added): Odd = Resolved safely. Even = Suffer -2 HP, then Resolved."
  };
  if (rank === "3") return {
    kind: "pit", artKey: "pit_trap", name: "Pit Trap", autoResolve: false,
    desc: "Use Magic Rope to Resolve, or cross unresolved at the cost of -2 HP per pass."
  };
  if (rank === "4") return {
    kind: "dead_end", artKey: "dead_end", name: "Dead End", autoResolve: false,
    desc: "Permanently impassable. Cannot be Resolved (may only be relocated using a Swap Scroll)."
  };
  if (rank === "5") return {
    kind: "chest", artKey: "chest", name: "Treasure Chest", autoResolve: true,
    desc: "Auto-Resolves. Spend Resolve to open (1 Fate card): 6=Key, 7=Rope, 8=Retry, 9=Explosion -2 HP, 10=Health +2 HP."
  };
  if (rank === "6") return {
    kind: "door", artKey: "locked_door", name: "Locked Door", autoResolve: false,
    desc: "Impassable until Resolved by spending a Rusty Key and your Resolve action."
  };
  if (rank === "7") return {
    kind: "fountain", artKey: "fountain", name: "Fickle Fountain", autoResolve: true,
    desc: "Auto-Resolves. Spend Resolve to drink (1 Fate card): Odd (7, 9) = +2 HP; Even (6, 8, 10) = -1 HP."
  };
  if (rank === "8") return {
    kind: "secret", artKey: "secret_passage", name: "Secret Passage", autoResolve: true,
    desc: "Auto-Resolves. Once both Secret Passage (8) cards are revealed, warp freely between them."
  };
  if (rank === "9") return {
    kind: "gem", artKey: "gem", name: "Gem", autoResolve: true,
    desc: "Auto-Resolves. Pick up immediately (or later for Resolve). Spend at Merchant or keep for Gem Goal."
  };
  if (rank === "10") return {
    kind: "slime", artKey: "slime", name: "Slime", autoResolve: false, isMonster: true,
    desc: "Fate Check (1 card): 6, 8, 9, 10 = Defeated. 7 = Suffer -1 HP (Slime remains)."
  };
  if (rank === "J") return {
    kind: "skeleton", artKey: "skeleton", name: "Skeleton", autoResolve: false, isMonster: true,
    desc: "Fate Check (1 card): Odd (7, 9) = Defeated. Even (6, 8, 10) = Suffer -1 HP (Skeleton remains)."
  };
  if (rank === "Q") return {
    kind: "troll", artKey: "swamp_troll", name: "Swamp Troll", autoResolve: false, isMonster: true,
    desc: "Fate Check (1 card): Even (6, 8, 10) = Defeated + Bonus Treasure Chest. Odd (7, 9) = Suffer -2 HP."
  };
  if (rank === "K" && suit === "S") return {
    kind: "shield", artKey: "magic_shield", name: "Magic Shield", autoResolve: true,
    desc: "Auto-Resolves. Equip in front of HP Deck to absorb one instance of HP damage of any value, then discarded."
  };
  if (rank === "K" && suit === "C") return {
    kind: "dragon", artKey: "undead_dragon", name: "Undead Dragon", autoResolve: false, isMonster: true,
    desc: "Fate Check (1 card): 7 = Defeated + Bonus Blessing (restore full 5 HP). Any other card = Suffer -3 HP."
  };
  return { kind: "unknown", artKey: "dead_end", name: "Unknown", autoResolve: false, desc: "" };
}

function suitSymbol(suit) {
  return suit === "C" ? "♣" : suit === "S" ? "♠" : suit === "H" ? "♥" : "♦";
}

/* ============================================================================
   5. APP, NETWORK & CLIENT ANIMATION STATE
   ============================================================================ */
const lobbyConfig = {
  mode: "solo",
  conn: "local",
  firstPlayer: "0",
  goalPreset: "random"
};

let net = {
  role: "local", // 'local' | 'host' | 'guest'
  peer: null,
  conn: null,
  roomCode: null,
  connected: false
};

let state = null;
let prevSnapshot = null;
let localPitConfirm = null;

// Client-only animation state
let clientFx = {
  dealingGameId: null,
  justFlipped: new Set(),        // "r,c"
  delayedResolve: new Set(),     // "r,c" newly auto-resolved cards waiting to tilt 90deg
  combatHitCell: null,           // { key: "r,c", ts }
  animatedFateKey: null,         // "checkId_attempt"
  fateAnimDone: false,
  fateTimers: [],
  panelFx: [null, null],         // { type: 'dmg'|'heal'|'shield', text: string, id: number }
  lastPlayedGameOverId: null
};

/* ============================================================================
   6. GAME STATE CREATION
   ============================================================================ */
function createPlayer(idx) {
  return {
    idx,
    name: idx === 0 ? "Player 1" : "Player 2",
    suit: idx === 0 ? "H" : "D",
    pos: { r: START_POS.r, c: START_POS.c },
    pitSide: null,
    hp: 5,
    shield: false,
    inv: { key: false, rope: false, retry: false },
    gems: 0,
    trophies: [],
    stats: {
      deadEndRevealed: 0,
      secretRevealed: 0,
      chestsOpened: 0,
      resolveSlime: 0,
      fountainDrank: 0,
      fountainHealed: 0,
      fountainSuffered: 0,
      pitSuffered: 0,
      spikeSuffered: 0,
      slimeSuffered: 0,
      skeletonSuffered: 0,
      trollSuffered: 0,
      ropeFound: 0,
      ropeUsed: 0,
      retryUsed: 0,
      scrollsBought: 0,
      spikeResolved: 0,
      doorsOpened: 0,
      hpHit1: 0,
      hpLostTotal: 0
    }
  };
}

function createNewGame(config) {
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  let deck = [];
  for (const suit of ["C", "S"]) {
    for (const rank of ranks) {
      deck.push({ suit, rank, state: "hidden" });
    }
  }
  deck = cryptoShuffle(deck);

  const board = [];
  let di = 0;
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    for (let c = 0; c < COLS; c++) {
      if (VOID_SET.has(`${r},${c}`)) {
        row.push({ type: "void" });
      } else if (r === START_POS.r && c === START_POS.c) {
        row.push({ type: "start" });
      } else {
        row.push({ type: "card", card: deck[di++] });
      }
    }
    board.push(row);
  }

  let goalCode = config.goalPreset;
  if (!goalCode || goalCode === "random") {
    goalCode = cryptoShuffle(["6", "7", "8", "9"]).join("");
  }
  const baseGoals = GOAL_PRESETS[goalCode].map((g) => {
    let target = g.target;
    if (config.mode === "pve" && !["defeat_dragon", "reveal_exit", "never_lose_hp"].includes(g.type)) {
      target = g.target * 2;
    }
    return { ...g, target };
  });

  const players = config.mode === "solo" ? [createPlayer(0)] : [createPlayer(0), createPlayer(1)];

  let currentPlayer = 0;
  const initLogs = [];
  initLogs.push({ text: `Entered the Borguus Dungeon. Mission Orders [${goalCode}].`, cls: "sys" });

  if (config.mode === "pvp" || (config.mode === "pve" && config.firstPlayer === "random")) {
    let f1 = 0, f2 = 0;
    while (f1 === f2) {
      f1 = drawFateCards(1)[0];
      f2 = drawFateCards(1)[0];
    }
    currentPlayer = f1 > f2 ? 0 : 1;
    initLogs.push({
      text: `Initiative Fate Draw: P1 drew ${f1}♥, P2 drew ${f2}♦ — ${players[currentPlayer].name} acts first!`,
      cls: "sys"
    });
  }

  return {
    gameId: Date.now() + "-" + cryptoRandInt(99999),
    mode: config.mode,
    goalCode,
    goals: baseGoals,
    board,
    players,
    currentPlayer,
    turnNumber: 1,
    turn: { revealLeft: 1, resolveLeft: 1 },
    exitRevealed: false,
    merchantRevealed: false,
    pending: null,
    fateSeq: 0,
    eventSeq: 0,
    lastEvent: null, // { seq, type, r, c }
    gameOver: null,
    logs: initLogs
  };
}

function addLog(st, text, cls = "") {
  st.logs.unshift({ text, cls });
  if (st.logs.length > 70) st.logs.pop();
}

function recordEvent(st, type, r = -1, c = -1) {
  st.eventSeq += 1;
  st.lastEvent = { seq: st.eventSeq, type, r, c };
}

/* ============================================================================
   7. PATHFINDING & REACHABILITY (STRICT TOKEN + PIT LEDGE + SECRET PASSAGES)
   ============================================================================ */
function isUnresolvedPit(cell) {
  return Boolean(cell && cell.type === "card" && cell.card.rank === "3" && cell.card.state === "revealed");
}

function isPassableCell(cell) {
  return Boolean(
    cell && (
      cell.type === "start" ||
      cell.type === "empty" ||
      (cell.type === "card" && cell.card.state === "resolved")
    )
  );
}

function getSecretPassagePositions(st) {
  const pos = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = st.board[r][c];
      if (cell.type === "card" && cell.card.rank === "8" && cell.card.state === "resolved") {
        pos.push({ r, c });
      }
    }
  }
  return pos;
}

function placePlayerAtTarget(st, pIdx, r, c, approachPos) {
  const p = st.players[pIdx];
  if (isPassableCell(st.board[r][c])) {
    p.pos = { r, c };
    p.pitSide = null;
  } else if (approachPos) {
    p.pos = { r: approachPos.r, c: approachPos.c };
    p.pitSide = isUnresolvedPit(st.board[approachPos.r][approachPos.c]) ? { r, c } : null;
  }
}

function computeReachability(st, pIdx = st.currentPlayer) {
  const p = st.players[pIdx];
  const startPos = p.pos || START_POS;
  const startCell = st.board[startPos.r][startPos.c];
  const onPit = isUnresolvedPit(startCell);

  // Only honor pitSide if player is still on an unresolved Pit and pitSide is orthogonally adjacent
  const activePitSide =
    onPit &&
    p.pitSide &&
    Math.abs(startPos.r - p.pitSide.r) + Math.abs(startPos.c - p.pitSide.c) === 1
      ? p.pitSide
      : null;

  const standCost = Array.from({ length: ROWS }, () => Array(COLS).fill(Infinity));
  const pq = [];

  if (onPit) {
    // Retreating back across the unresolved pit to reach any other side costs 1 pit pass (-2 HP)
    standCost[startPos.r][startPos.c] = 1;
    pq.push({ r: startPos.r, c: startPos.c, cost: 1 });

    // If the tile directly in front of the pit ledge is now passable, stepping onto it is free
    if (activePitSide && isPassableCell(st.board[activePitSide.r][activePitSide.c])) {
      standCost[activePitSide.r][activePitSide.c] = 0;
      pq.push({ r: activePitSide.r, c: activePitSide.c, cost: 0 });
    }
  } else {
    standCost[startPos.r][startPos.c] = 0;
    pq.push({ r: startPos.r, c: startPos.c, cost: 0 });
  }

  const secrets = getSecretPassagePositions(st);
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (pq.length > 0) {
    pq.sort((a, b) => a.cost - b.cost);
    const cur = pq.shift();
    if (cur.cost > standCost[cur.r][cur.c]) continue;

    const neighbors = [];
    for (const [dr, dc] of dirs) {
      const nr = cur.r + dr, nc = cur.c + dc;
      if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) neighbors.push({ r: nr, c: nc });
    }
    if (secrets.length === 2) {
      if (cur.r === secrets[0].r && cur.c === secrets[0].c) neighbors.push(secrets[1]);
      else if (cur.r === secrets[1].r && cur.c === secrets[1].c) neighbors.push(secrets[0]);
    }

    for (const nb of neighbors) {
      const cell = st.board[nb.r][nb.c];
      if (cell.type === "void") continue;

      let stepCost = Infinity;
      if (isPassableCell(cell)) stepCost = 0;
      else if (isUnresolvedPit(cell)) stepCost = 1;

      if (stepCost < Infinity && cur.cost + stepCost < standCost[nb.r][nb.c]) {
        standCost[nb.r][nb.c] = cur.cost + stepCost;
        pq.push({ r: nb.r, c: nb.c, cost: standCost[nb.r][nb.c] });
      }
    }
  }

  const interactCost = Array.from({ length: ROWS }, () => Array(COLS).fill(Infinity));
  const approachFrom = Array.from({ length: ROWS }, () => Array(COLS).fill(null));

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = st.board[r][c];
      if (cell.type === "void") continue;

      if (isPassableCell(cell)) {
        interactCost[r][c] = standCost[r][c];
        approachFrom[r][c] = { r, c };
      } else {
        let best = Infinity;
        let bestNb = null;
        for (const [dr, dc] of dirs) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
            if (standCost[nr][nc] < best) {
              best = standCost[nr][nc];
              bestNb = { r: nr, c: nc };
            }
          }
        }
        interactCost[r][c] = best;
        approachFrom[r][c] = bestNb;
      }
    }
  }

  // Strict pit-ledge overrides: free to resolve the pit you're standing at,
  // and free to interact with the blocked room directly in front of your ledge.
  if (onPit) {
    interactCost[startPos.r][startPos.c] = 0;
    approachFrom[startPos.r][startPos.c] = { r: startPos.r, c: startPos.c };
    if (activePitSide && !isPassableCell(st.board[activePitSide.r][activePitSide.c])) {
      interactCost[activePitSide.r][activePitSide.c] = 0;
      approachFrom[activePitSide.r][activePitSide.c] = { r: startPos.r, c: startPos.c };
    }
  }

  return { standCost, interactCost, approachFrom };
}

/* ============================================================================
   8. DAMAGE, HEALING, GOALS & ENDGAME RULES
   ============================================================================ */
function applyDamage(st, pIdx, amount, sourceTag) {
  const p = st.players[pIdx];
  if (p.shield) {
    p.shield = false;
    addLog(st, `${p.name}'s Magic Shield absorbed ${amount} HP damage and shattered!`, "good");
    return 0;
  }
  const actual = Math.min(p.hp, amount);
  p.hp = Math.max(0, p.hp - amount);
  p.stats.hpLostTotal += actual;
  if (p.hp === 1 && actual > 0) p.stats.hpHit1 += 1;

  if (actual > 0) {
    if (sourceTag === "pit") p.stats.pitSuffered += 1;
    if (sourceTag === "spike") p.stats.spikeSuffered += 1;
    if (sourceTag === "fountain") p.stats.fountainSuffered += 1;
    if (sourceTag === "slime") p.stats.slimeSuffered += 1;
    if (sourceTag === "skeleton") p.stats.skeletonSuffered += 1;
    if (sourceTag === "troll") p.stats.trollSuffered += 1;
  }
  addLog(st, `${p.name} suffered -${amount} HP (${p.hp}/5 HP remaining).`, "bad");
  return actual;
}

function healPlayer(st, pIdx, amount) {
  const p = st.players[pIdx];
  const before = p.hp;
  p.hp = Math.min(5, p.hp + amount);
  const gained = p.hp - before;
  addLog(st, `${p.name} restored +${gained} HP (${p.hp}/5 HP).`, "good");
}

function getGoalProgressForPlayer(st, goal, pIdx) {
  const p = st.players[pIdx];
  switch (goal.type) {
    case "defeat_slime": return p.trophies.filter(t => t === "slime").length;
    case "defeat_skeleton": return p.trophies.filter(t => t === "skeleton").length;
    case "defeat_troll": return p.trophies.filter(t => t === "troll").length;
    case "defeat_dragon": return p.trophies.filter(t => t === "dragon").length;
    case "resolve_slime": return p.stats.resolveSlime;
    case "take_gem": return p.gems;
    case "reveal_exit": return st.exitRevealed ? 1 : 0;
    case "reveal_dead_end": return p.stats.deadEndRevealed;
    case "reveal_secret": return p.stats.secretRevealed;
    case "open_chest": return p.stats.chestsOpened;
    case "drink_fountain": return p.stats.fountainDrank;
    case "heal_fountain": return p.stats.fountainHealed;
    case "suffer_fountain": return p.stats.fountainSuffered;
    case "suffer_pit": return p.stats.pitSuffered;
    case "suffer_spike": return p.stats.spikeSuffered;
    case "suffer_slime": return p.stats.slimeSuffered;
    case "suffer_skeleton": return p.stats.skeletonSuffered;
    case "suffer_troll": return p.stats.trollSuffered;
    case "find_rope": return p.stats.ropeFound;
    case "use_rope": return p.stats.ropeUsed;
    case "use_retry": return p.stats.retryUsed;
    case "purchase_scroll": return p.stats.scrollsBought;
    case "resolve_spike": return p.stats.spikeResolved;
    case "open_locked_door": return p.stats.doorsOpened;
    case "hp_down_to_1": return p.stats.hpHit1;
    case "never_lose_hp": return p.stats.hpLostTotal === 0 ? 1 : -1;
    default: return 0;
  }
}

function getGoalProgress(st, goal, pIdx = null) {
  if (st.mode === "pve") {
    if (goal.type === "reveal_exit") return st.exitRevealed ? 1 : 0;
    if (goal.type === "never_lose_hp") {
      return st.players.every(p => p.stats.hpLostTotal === 0) ? 1 : -1;
    }
    return st.players.reduce((acc, _, idx) => acc + getGoalProgressForPlayer(st, goal, idx), 0);
  }
  return getGoalProgressForPlayer(st, goal, pIdx ?? 0);
}

function isGoalMet(st, goal, pIdx = null) {
  const prog = getGoalProgress(st, goal, pIdx);
  if (goal.type === "never_lose_hp") return prog === 1;
  return prog >= goal.target;
}

function countBoardCards(st, predicate) {
  let n = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = st.board[r][c];
      if (cell.type === "card" && predicate(cell.card)) n++;
    }
  }
  return n;
}

function isGoalImpossible(st, goal, pIdx = null) {
  if (isGoalMet(st, goal, pIdx)) return false;
  const cur = getGoalProgress(st, goal, pIdx);
  if (goal.type === "never_lose_hp") return cur === -1;

  const need = goal.target - cur;
  switch (goal.type) {
    case "defeat_slime": return countBoardCards(st, c => c.rank === "10") < need;
    case "defeat_skeleton": return countBoardCards(st, c => c.rank === "J") < need;
    case "defeat_troll": return countBoardCards(st, c => c.rank === "Q") < need;
    case "defeat_dragon": return countBoardCards(st, c => c.rank === "K" && c.suit === "C") < need;
    case "resolve_slime": return countBoardCards(st, c => c.rank === "10" && c.state !== "resolved") < need;
    case "take_gem": return countBoardCards(st, c => c.rank === "9") < need;
    case "reveal_dead_end": return countBoardCards(st, c => c.rank === "4" && c.state === "hidden") < need;
    case "reveal_secret": return countBoardCards(st, c => c.rank === "8" && c.state === "hidden") < need;
    case "open_locked_door": return countBoardCards(st, c => c.rank === "6" && c.state !== "resolved") < need;
    case "resolve_spike": return countBoardCards(st, c => c.rank === "2" && c.state !== "resolved") < need;
    case "open_chest": {
      const chestsLeft = countBoardCards(st, c => c.rank === "5");
      const trollsLeft = countBoardCards(st, c => c.rank === "Q" && c.state !== "resolved");
      return (chestsLeft + trollsLeft) < need;
    }
    default: return false;
  }
}

function evaluateGameEnd(st) {
  if (st.gameOver) return;

  if (st.mode === "solo") {
    if (st.players[0].hp <= 0) {
      st.gameOver = { result: "lose", reason: "Your HP Deck is depleted (0 HP). You perished in the marshes." };
      return;
    }
  } else if (st.mode === "pve") {
    const dead = st.players.find(p => p.hp <= 0);
    if (dead) {
      st.gameOver = { result: "lose", reason: `${dead.name} fell in combat (0 HP). The Co-op expedition failed.` };
      return;
    }
  } else if (st.mode === "pvp") {
    if (st.players[0].hp <= 0) {
      st.gameOver = { result: "p2", reason: "Player 1 (♥) was defeated! Player 2 (♦) wins automatically." };
      return;
    }
    if (st.players[1].hp <= 0) {
      st.gameOver = { result: "p1", reason: "Player 2 (♦) was defeated! Player 1 (♥) wins automatically." };
      return;
    }
  }

  if (st.pending) return;

  if (st.mode === "solo") {
    if (st.goals.every(g => isGoalMet(st, g, 0))) {
      st.gameOver = { result: "win", reason: "Mission accomplished! You fulfilled Queen Veks' orders and escaped alive." };
      return;
    }
    const imp = st.goals.find(g => isGoalImpossible(st, g, 0));
    if (imp) {
      st.gameOver = { result: "lose", reason: `Goal "${imp.label}" is no longer possible. Expedition failed.` };
      return;
    }
  } else if (st.mode === "pve") {
    if (st.goals.every(g => isGoalMet(st, g))) {
      st.gameOver = { result: "win", reason: "Co-op Victory! Both soldiers accomplished all doubled Game Goals and escaped." };
      return;
    }
    const imp = st.goals.find(g => isGoalImpossible(st, g));
    if (imp) {
      st.gameOver = { result: "lose", reason: `Co-op Goal "${imp.label}" is no longer possible. Expedition failed.` };
      return;
    }
  } else if (st.mode === "pvp") {
    if (st.goals.every(g => isGoalMet(st, g, 0))) {
      st.gameOver = { result: "p1", reason: "Player 1 (♥) completed all Game Goals first and claimed victory!" };
      return;
    }
    if (st.goals.every(g => isGoalMet(st, g, 1))) {
      st.gameOver = { result: "p2", reason: "Player 2 (♦) completed all Game Goals first and claimed victory!" };
      return;
    }
    const p1Imp = st.goals.find(g => isGoalImpossible(st, g, 0));
    const p2Imp = st.goals.find(g => isGoalImpossible(st, g, 1));
    if (p1Imp && !p2Imp) {
      st.gameOver = { result: "p2", reason: `Sabotage! Player 1 can no longer complete "${p1Imp.label}". Player 2 (♦) wins!` };
      return;
    }
    if (p2Imp && !p1Imp) {
      st.gameOver = { result: "p1", reason: `Sabotage! Player 2 can no longer complete "${p2Imp.label}". Player 1 (♥) wins!` };
      return;
    }
    if (p1Imp && p2Imp) {
      st.gameOver = { result: "lose", reason: "Neither soldier can complete their Game Goals. Mutual defeat." };
    }
  }
}

/* ============================================================================
   9. ACTION DISPATCHER & TURN ENGINE
   ============================================================================ */
function dispatchAction(action) {
  AudioEngine.unlock();
  if (!state) return;

  if (net.role === "guest") {
    if (net.conn && net.connected) {
      net.conn.send({ type: "ACTION", action });
    }
    return;
  }

  processAction(state, action);
  evaluateGameEnd(state);
  autoAdvanceTurnIfDone(state);

  if (net.role === "host" && net.conn && net.connected) {
    net.conn.send({ type: "STATE", state });
  }
  syncAndRender();
}

function autoAdvanceTurnIfDone(st) {
  if (st.gameOver || st.pending) return;
  if (st.turn.revealLeft === 0 && st.turn.resolveLeft === 0) {
    endTurnInternal(st);
  }
}

function endTurnInternal(st) {
  if (st.gameOver || st.pending) return;
  if (st.players.length > 1) st.currentPlayer = 1 - st.currentPlayer;
  st.turnNumber += 1;
  st.turn = { revealLeft: 1, resolveLeft: 1 };
  const cur = st.players[st.currentPlayer];
  addLog(st, `--- Turn ${st.turnNumber}: ${cur.name} (${suitSymbol(cur.suit)}) ---`, "sys");
}

function processAction(st, action) {
  if (st.gameOver) return;

  const pIdx = st.currentPlayer;
  const p = st.players[pIdx];

  if (action.actorIdx !== undefined) {
    const expectedActor = st.pending ? st.pending.playerIdx : st.currentPlayer;
    if (action.actorIdx !== expectedActor && action.type !== "FORFEIT") return;
  }

  switch (action.type) {
    case "END_TURN": {
      if (st.pending) return;
      endTurnInternal(st);
      break;
    }

    case "FORFEIT": {
      const quitter = action.actorIdx ?? st.currentPlayer;
      if (st.mode === "pvp") {
        st.gameOver = {
          result: quitter === 0 ? "p2" : "p1",
          reason: `${st.players[quitter].name} forfeited the match!`
        };
      } else {
        st.gameOver = {
          result: "lose",
          reason: `${st.players[quitter].name} abandoned the dungeon.`
        };
      }
      break;
    }

    case "CELL_CLICK": {
      const { r, c, pitConfirmed } = action;
      if (st.pending) {
        if (st.pending.type === "SCROLL_TARGET") handleScrollTargetClick(st, r, c);
        return;
      }

      const cell = st.board[r][c];
      if (cell.type !== "card") return;

      const { interactCost, approachFrom } = computeReachability(st, pIdx);
      const pitCrosses = interactCost[r][c];
      const approach = approachFrom[r][c];
      if (pitCrosses === Infinity) return;

      if (pitCrosses > 0) {
        if (!pitConfirmed) return;
        const requiredHp = p.shield ? Math.max(0, (pitCrosses - 1) * 2) : pitCrosses * 2;
        if (p.hp < requiredHp) return;
        addLog(st, `${p.name} forced passage across ${pitCrosses} unresolved Pit Trap(s).`, "bad");
        for (let i = 0; i < pitCrosses; i++) {
          applyDamage(st, pIdx, 2, "pit");
          if (p.hp <= 0) return;
        }
      }

      // REVEAL
      if (cell.card.state === "hidden") {
        if (st.turn.revealLeft <= 0) return;
        st.turn.revealLeft -= 1;
        revealCardAt(st, pIdx, r, c, false);
        placePlayerAtTarget(st, pIdx, r, c, approach);
        return;
      }

      const meta = getCardMeta(cell.card.suit, cell.card.rank);

      // MERCHANT SHOP AT START OF TURN
      if (cell.card.state === "resolved" && meta.kind === "merchant") {
        if (st.turn.revealLeft === 1 && st.turn.resolveLeft === 1 && p.gems >= 1) {
          placePlayerAtTarget(st, pIdx, r, c, approach);
          st.pending = { type: "MERCHANT_SHOP", playerIdx: pIdx };
        }
        return;
      }

      if (st.turn.resolveLeft <= 0) return;

      // RESOLVE UNRESOLVED ROOMS
      if (cell.card.state === "revealed") {
        if (meta.kind === "dead_end") return;
        if (meta.kind === "door") {
          if (!p.inv.key) return;
          st.turn.resolveLeft -= 1;
          p.inv.key = false;
          cell.card.state = "resolved";
          p.stats.doorsOpened += 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          recordEvent(st, "unlock", r, c);
          addLog(st, `${p.name} used a Rusty Key to unlock the Locked Door.`, "good");
          return;
        }
        if (meta.kind === "pit") {
          if (!p.inv.rope) return;
          st.turn.resolveLeft -= 1;
          p.inv.rope = false;
          cell.card.state = "resolved";
          p.stats.ropeUsed += 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          recordEvent(st, "resolve", r, c);
          addLog(st, `${p.name} laid down a Magic Rope to resolve the Pit Trap.`, "good");
          return;
        }
        if (meta.kind === "spike") {
          st.turn.resolveLeft -= 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          startFateCheck(st, pIdx, "spike", r, c);
          return;
        }
        if (meta.isMonster) {
          st.turn.resolveLeft -= 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          startFateCheck(st, pIdx, meta.kind, r, c);
          return;
        }
      }

      // INTERACT WITH RESOLVED ROOMS
      if (cell.card.state === "resolved") {
        if (meta.kind === "chest") {
          st.turn.resolveLeft -= 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          startFateCheck(st, pIdx, "chest", r, c);
          return;
        }
        if (meta.kind === "fountain") {
          st.turn.resolveLeft -= 1;
          placePlayerAtTarget(st, pIdx, r, c, approach);
          startFateCheck(st, pIdx, "fountain", r, c);
          return;
        }
        if (meta.kind === "gem") {
          st.turn.resolveLeft -= 1;
          p.gems += 1;
          st.board[r][c] = { type: "empty" };
          placePlayerAtTarget(st, pIdx, r, c, approach);
          recordEvent(st, "gem", r, c);
          addLog(st, `${p.name} picked up a Gem from the dungeon floor (Total: ${p.gems}).`, "good");
          return;
        }
        if (meta.kind === "shield") {
          st.turn.resolveLeft -= 1;
          p.shield = true;
          st.board[r][c] = { type: "empty" };
          placePlayerAtTarget(st, pIdx, r, c, approach);
          recordEvent(st, "resolve", r, c);
          addLog(st, `${p.name} equipped the Magic Shield (K♠)!`, "good");
          return;
        }
        if (meta.isMonster) {
          st.turn.resolveLeft -= 1;
          p.trophies.push(meta.kind);
          st.board[r][c] = { type: "empty" };
          placePlayerAtTarget(st, pIdx, r, c, approach);
          recordEvent(st, "gem", r, c);
          addLog(st, `${p.name} claimed the slain ${meta.name} trophy.`, "good");
          return;
        }
      }
      break;
    }

    case "FATE_ACCEPT": {
      if (!st.pending || st.pending.type !== "FATE_CHECK") return;
      resolveFateCheckOutcome(st, st.pending);
      break;
    }

    case "FATE_RETRY": {
      if (!st.pending || st.pending.type !== "FATE_CHECK") return;
      const fc = st.pending;
      const actor = st.players[fc.playerIdx];
      if (!actor.inv.retry || fc.retried) return;
      actor.inv.retry = false;
      actor.stats.retryUsed += 1;
      addLog(st, `${actor.name} drank a Retry Potion to redraw the Fate Check!`, "sys");
      startFateCheck(st, fc.playerIdx, fc.sourceType, fc.r, fc.c, true, fc.checkId, fc.attempt + 1);
      break;
    }

    case "PICKUP_CHOICE": {
      if (!st.pending || st.pending.type !== "PICKUP_PROMPT") return;
      const pp = st.pending;
      const actor = st.players[pp.playerIdx];
      if (action.take) {
        if (pp.kind === "gem") {
          actor.gems += 1;
          recordEvent(st, "gem", pp.r, pp.c);
          addLog(st, `${actor.name} took the Gem (Total: ${actor.gems}).`, "good");
        } else if (pp.kind === "shield") {
          actor.shield = true;
          recordEvent(st, "resolve", pp.r, pp.c);
          addLog(st, `${actor.name} equipped the Magic Shield (K♠)!`, "good");
        } else {
          actor.trophies.push(pp.kind);
          recordEvent(st, "gem", pp.r, pp.c);
          addLog(st, `${actor.name} stowed the ${pp.label} carcass in inventory.`, "good");
        }
        st.board[pp.r][pp.c] = { type: "empty" };
      } else {
        addLog(st, `${actor.name} left the ${pp.label} in the dungeon room.`);
      }
      const triggerBonus = pp.triggerBonusChest;
      st.pending = null;
      if (triggerBonus) {
        st.pending = { type: "BONUS_CHEST_PROMPT", playerIdx: pp.playerIdx };
      }
      break;
    }

    case "BONUS_CHEST_CHOICE": {
      if (!st.pending || st.pending.type !== "BONUS_CHEST_PROMPT") return;
      const actorIdx = st.pending.playerIdx;
      st.pending = null;
      if (action.open) {
        startFateCheck(st, actorIdx, "bonus_chest", -1, -1);
      } else {
        addLog(st, `${st.players[actorIdx].name} passed on the Bonus Treasure Chest.`);
      }
      break;
    }

    case "DUPLICATE_ITEM_CHOICE": {
      if (!st.pending || st.pending.type !== "DUPLICATE_ITEM_PROMPT") return;
      const dp = st.pending;
      const otherIdx = 1 - dp.playerIdx;
      if (action.give && st.players[otherIdx]) {
        if (dp.itemKey === "health_scroll") {
          healPlayer(st, otherIdx, 2);
          addLog(st, `${st.players[dp.playerIdx].name} gave the Health Scroll (+2 HP) to ${st.players[otherIdx].name}.`, "good");
        } else {
          st.players[otherIdx].inv[dp.itemKey] = true;
          if (dp.itemKey === "rope") st.players[otherIdx].stats.ropeFound += 1;
          addLog(st, `${st.players[dp.playerIdx].name} gave ${dp.itemName} to ${st.players[otherIdx].name}.`, "good");
        }
      } else {
        addLog(st, `Duplicate ${dp.itemName} vanished into the dungeon.`);
      }
      st.pending = null;
      break;
    }

    case "OPEN_MERCHANT": {
      if (st.pending) return;
      if (!st.merchantRevealed || st.turn.revealLeft !== 1 || st.turn.resolveLeft !== 1 || p.gems < 1) return;
      st.pending = { type: "MERCHANT_SHOP", playerIdx: pIdx };
      break;
    }

    case "CLOSE_MODAL": {
      if (st.pending && ["MERCHANT_SHOP", "TRADE_MODAL"].includes(st.pending.type)) st.pending = null;
      break;
    }

    case "BUY_SCROLL": {
      if (!st.pending || st.pending.type !== "MERCHANT_SHOP") return;
      const scrollType = action.scrollType;
      if (p.gems < 1) return;

      if (scrollType === "health") {
        if (st.players.length === 1) {
          p.gems -= 1;
          st.turn.resolveLeft -= 1;
          p.stats.scrollsBought += 1;
          st.pending = null;
          recordEvent(st, "scroll");
          addLog(st, `${p.name} purchased and cast a Health Scroll (1 Gem).`, "sys");
          healPlayer(st, pIdx, 2);
        } else {
          st.pending = { type: "HEALTH_SCROLL_TARGET", playerIdx: pIdx };
        }
        return;
      }

      const validTargets = getValidScrollTargets(st, scrollType);
      if (validTargets.length === 0) {
        addLog(st, `No valid targets currently available for that Spell Scroll.`, "bad");
        return;
      }
      st.pending = { type: "SCROLL_TARGET", playerIdx: pIdx, scrollType, selectedCells: [] };
      break;
    }

    case "HEALTH_SCROLL_APPLY": {
      if (!st.pending || st.pending.type !== "HEALTH_SCROLL_TARGET") return;
      const targetIdx = action.targetIdx;
      p.gems -= 1;
      st.turn.resolveLeft -= 1;
      p.stats.scrollsBought += 1;
      st.pending = null;
      recordEvent(st, "scroll");
      addLog(st, `${p.name} cast a Health Scroll on ${st.players[targetIdx].name}!`, "sys");
      healPlayer(st, targetIdx, 2);
      break;
    }

    case "CANCEL_SCROLL": {
      if (st.pending && ["SCROLL_TARGET", "HEALTH_SCROLL_TARGET"].includes(st.pending.type)) st.pending = null;
      break;
    }

    case "OPEN_TRADE": {
      if (st.pending || st.mode !== "pve" || st.turn.resolveLeft <= 0) return;
      st.pending = { type: "TRADE_MODAL", playerIdx: pIdx };
      break;
    }

    case "EXECUTE_TRADE": {
      if (!st.pending || st.pending.type !== "TRADE_MODAL") return;
      const itemKey = action.itemKey;
      const other = st.players[1 - pIdx];
      if (!p.inv[itemKey] || other.inv[itemKey]) return;
      p.inv[itemKey] = false;
      other.inv[itemKey] = true;
      st.turn.resolveLeft -= 1;
      st.pending = null;
      recordEvent(st, "resolve");
      const names = { key: "Rusty Key", rope: "Magic Rope", retry: "Retry Potion" };
      addLog(st, `${p.name} gave ${names[itemKey]} to ${other.name} (used Resolve).`, "good");
      break;
    }
  }
}

/* ============================================================================
   10. REVEAL, FATE CHECK & SPELL SCROLL EXECUTION
   ============================================================================ */
function revealCardAt(st, pIdx, r, c, viaForesight) {
  const cell = st.board[r][c];
  const card = cell.card;
  const meta = getCardMeta(card.suit, card.rank);
  const p = st.players[pIdx];

  card.state = meta.autoResolve ? "resolved" : "revealed";
  addLog(
    st,
    `${p.name} ${viaForesight ? "used Foresight to reveal" : "revealed"} ${card.rank}${suitSymbol(card.suit)} — ${meta.name}.`
  );

  if (meta.kind === "exit") {
    st.exitRevealed = true;
    addLog(st, "The DUNGEON EXIT has been discovered!", "good");
  } else if (meta.kind === "merchant") {
    st.merchantRevealed = true;
    addLog(st, "Spell Scroll Merchant discovered! Buy Scrolls at the start of any turn.", "good");
  } else if (meta.kind === "dead_end") {
    p.stats.deadEndRevealed += 1;
  } else if (meta.kind === "secret") {
    p.stats.secretRevealed += 1;
    if (getSecretPassagePositions(st).length === 2) {
      addLog(st, "Both Secret Passages are open! Bidirectional warp is now active.", "sys");
    }
  } else if (meta.kind === "gem") {
    st.pending = { type: "PICKUP_PROMPT", playerIdx: pIdx, r, c, kind: "gem", label: "Gem (9)" };
  } else if (meta.kind === "shield") {
    st.pending = { type: "PICKUP_PROMPT", playerIdx: pIdx, r, c, kind: "shield", label: "Magic Shield (K♠)" };
  }
}

function startFateCheck(st, pIdx, sourceType, r, c, retried = false, existingCheckId = null, attempt = 1) {
  const p = st.players[pIdx];
  const count = sourceType === "spike" ? 2 : 1;
  const drawn = drawFateCards(count);
  const sum = drawn.reduce((a, b) => a + b, 0);

  let isSuccess = false;
  let outcomeText = "";
  let title = "Fate Check";

  if (sourceType === "spike") {
    title = "Spike Trap — Fate Check (2 Cards)";
    isSuccess = sum % 2 === 1;
    outcomeText = isSuccess
      ? `Total ${sum} (Odd) — Trap Disarmed Safely!`
      : `Total ${sum} (Even) — Trap Triggered! Suffer -2 HP, then Resolved.`;
  } else if (sourceType === "chest" || sourceType === "bonus_chest") {
    title = sourceType === "bonus_chest" ? "Bonus Treasure Chest — Fate Check" : "Treasure Chest — Fate Check";
    const v = drawn[0];
    if (v === 6) { isSuccess = true; outcomeText = "Drew 6 — Found a Rusty Key (J)!"; }
    else if (v === 7) { isSuccess = true; outcomeText = "Drew 7 — Found a Magic Rope (Q)!"; }
    else if (v === 8) { isSuccess = true; outcomeText = "Drew 8 — Found a Retry Potion (K)!"; }
    else if (v === 9) { isSuccess = false; outcomeText = "Drew 9 — EXPLOSION TRAP! Suffer -2 HP!"; }
    else { isSuccess = true; outcomeText = "Drew 10 — Health Scroll (+2 HP immediately)!"; }
  } else if (sourceType === "fountain") {
    title = "Fickle Fountain — Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 1;
    outcomeText = isSuccess ? `Drew ${v} (Odd) — Restorative Waters! Restore +2 HP.` : `Drew ${v} (Even) — Poisoned Waters! Suffer -1 HP.`;
  } else if (sourceType === "slime") {
    title = "Combat vs. Slime — Fate Check";
    const v = drawn[0];
    isSuccess = v !== 7;
    outcomeText = isSuccess ? `Drew ${v} — Victory! Slime defeated.` : `Drew 7 — Acid Burn! Suffer -1 HP; Slime remains.`;
  } else if (sourceType === "skeleton") {
    title = "Combat vs. Skeleton — Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 1;
    outcomeText = isSuccess ? `Drew ${v} (Odd) — Victory! Skeleton shattered.` : `Drew ${v} (Even) — Dagger Strike! Suffer -1 HP; Skeleton remains.`;
  } else if (sourceType === "troll") {
    title = "Combat vs. Swamp Troll — Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 0;
    outcomeText = isSuccess
      ? `Drew ${v} (Even) — Victory! Swamp Troll slain + Bonus Treasure Chest!`
      : `Drew ${v} (Odd) — Crushing Mace! Suffer -2 HP; Swamp Troll remains.`;
  } else if (sourceType === "dragon") {
    title = "Boss Combat vs. Undead Dragon — Fate Check";
    const v = drawn[0];
    isSuccess = v === 7;
    outcomeText = isSuccess
      ? `Drew 7 — MIRACLE! Undead Dragon slain + Bonus Blessing (Full 5 HP)!`
      : `Drew ${v} — Acid Flame Breath! Suffer -3 HP; Dragon remains.`;
  }

  const checkId = existingCheckId ?? (++st.fateSeq);
  st.pending = {
    type: "FATE_CHECK",
    checkId,
    attempt,
    playerIdx: pIdx,
    sourceType,
    title,
    r,
    c,
    drawn,
    sum,
    isSuccess,
    outcomeText,
    retried,
    canRetry: p.inv.retry && !retried
  };
}

function resolveFateCheckOutcome(st, fc) {
  const p = st.players[fc.playerIdx];
  st.pending = null;

  if (fc.sourceType === "spike") {
    st.board[fc.r][fc.c].card.state = "resolved";
    p.stats.spikeResolved += 1;
    if (fc.isSuccess) {
      p.pos = { r: fc.r, c: fc.c };
      p.pitSide = null;
      recordEvent(st, "resolve", fc.r, fc.c);
      addLog(st, `${p.name} disarmed the Spike Trap (${fc.drawn.join("+")}=${fc.sum}).`, "good");
    } else {
      recordEvent(st, "combat_fail", fc.r, fc.c);
      addLog(st, `${p.name} triggered the Spike Trap (${fc.drawn.join("+")}=${fc.sum})!`, "bad");
      applyDamage(st, fc.playerIdx, 2, "spike");
      if (p.hp > 0) {
        p.pos = { r: fc.r, c: fc.c };
        p.pitSide = null;
      }
    }
    return;
  }

  if (fc.sourceType === "fountain") {
    p.stats.fountainDrank += 1;
    if (fc.isSuccess) {
      p.stats.fountainHealed += 1;
      addLog(st, `${p.name} drank from the Fickle Fountain (drew ${fc.drawn[0]}) — Healed!`, "good");
      healPlayer(st, fc.playerIdx, 2);
    } else {
      addLog(st, `${p.name} drank from the Fickle Fountain (drew ${fc.drawn[0]}) — Poisoned!`, "bad");
      applyDamage(st, fc.playerIdx, 1, "fountain");
    }
    return;
  }

  if (fc.sourceType === "chest" || fc.sourceType === "bonus_chest") {
    p.stats.chestsOpened += 1;
    if (fc.sourceType === "chest") st.board[fc.r][fc.c] = { type: "empty" };
    const v = fc.drawn[0];
    if (v === 9) {
      addLog(st, `${p.name} triggered a Chest Explosion Trap (drew 9)!`, "bad");
      applyDamage(st, fc.playerIdx, 2, "chest_bomb");
      return;
    }
    if (v === 10) {
      if (st.players.length > 1 && p.hp === 5) {
        st.pending = {
          type: "DUPLICATE_ITEM_PROMPT",
          playerIdx: fc.playerIdx,
          itemKey: "health_scroll",
          itemName: "Health Scroll (+2 HP)"
        };
      } else {
        addLog(st, `${p.name} found a Health Scroll (+2 HP) inside the chest!`, "good");
        healPlayer(st, fc.playerIdx, 2);
      }
      return;
    }
    const map = {
      6: { key: "key", name: "Rusty Key" },
      7: { key: "rope", name: "Magic Rope" },
      8: { key: "retry", name: "Retry Potion" }
    };
    const loot = map[v];
    if (!p.inv[loot.key]) {
      p.inv[loot.key] = true;
      if (loot.key === "rope") p.stats.ropeFound += 1;
      recordEvent(st, "gem");
      addLog(st, `${p.name} looted a ${loot.name} from the chest!`, "good");
    } else if (st.players.length > 1 && !st.players[1 - fc.playerIdx].inv[loot.key]) {
      st.pending = {
        type: "DUPLICATE_ITEM_PROMPT",
        playerIdx: fc.playerIdx,
        itemKey: loot.key,
        itemName: loot.name
      };
    } else {
      addLog(st, `${p.name} drew duplicate ${loot.name} — item vanished.`);
    }
    return;
  }

  // Monsters
  const card = st.board[fc.r][fc.c].card;
  const meta = getCardMeta(card.suit, card.rank);
  if (fc.isSuccess) {
    card.state = "resolved";
    p.pos = { r: fc.r, c: fc.c };
    p.pitSide = null;
    if (fc.sourceType === "slime") p.stats.resolveSlime += 1;
    recordEvent(st, "combat_win", fc.r, fc.c);
    addLog(st, `${p.name} defeated the ${meta.name} (drew ${fc.drawn[0]})!`, "good");

    if (fc.sourceType === "dragon") {
      p.hp = 5;
      addLog(st, `Bonus Blessing! ${p.name}'s HP is completely restored (5/5 HP)!`, "good");
    }

    st.pending = {
      type: "PICKUP_PROMPT",
      playerIdx: fc.playerIdx,
      r: fc.r,
      c: fc.c,
      kind: fc.sourceType,
      label: meta.name,
      triggerBonusChest: fc.sourceType === "troll"
    };
  } else {
    const dmg = fc.sourceType === "dragon" ? 3 : fc.sourceType === "troll" ? 2 : 1;
    recordEvent(st, "combat_fail", fc.r, fc.c);
    addLog(st, `${p.name} missed the ${meta.name} (drew ${fc.drawn[0]})!`, "bad");
    applyDamage(st, fc.playerIdx, dmg, fc.sourceType);
  }
}

function getValidScrollTargets(st, scrollType) {
  const list = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = st.board[r][c];
      if (cell.type !== "card") continue;
      const meta = getCardMeta(cell.card.suit, cell.card.rank);
      if (scrollType === "defeat") {
        if (cell.card.state === "revealed" && meta.isMonster && meta.kind !== "dragon") list.push({ r, c });
      } else if (scrollType === "disable_spike") {
        if (cell.card.state === "revealed" && meta.kind === "spike") list.push({ r, c });
      } else if (scrollType === "foresight") {
        if (cell.card.state === "hidden") list.push({ r, c });
      } else if (scrollType === "swap") {
        list.push({ r, c });
      }
    }
  }
  return list;
}

function handleScrollTargetClick(st, r, c) {
  const sp = st.pending;
  const p = st.players[sp.playerIdx];
  const valid = getValidScrollTargets(st, sp.scrollType);
  if (!valid.some(t => t.r === r && t.c === c)) return;

  if (sp.scrollType === "swap") {
    if (sp.selectedCells.length === 0) {
      sp.selectedCells.push({ r, c });
      return;
    }
    const first = sp.selectedCells[0];
    if (first.r === r && first.c === c) {
      sp.selectedCells = [];
      return;
    }
    const tmp = st.board[first.r][first.c];
    st.board[first.r][first.c] = st.board[r][c];
    st.board[r][c] = tmp;

    for (const pl of st.players) {
      if (pl.pos.r === first.r && pl.pos.c === first.c) {
        pl.pos = { r, c };
      } else if (pl.pos.r === r && pl.pos.c === c) {
        pl.pos = { r: first.r, c: first.c };
      }
      if (
        pl.pitSide &&
        (!isUnresolvedPit(st.board[pl.pos.r][pl.pos.c]) ||
          Math.abs(pl.pos.r - pl.pitSide.r) + Math.abs(pl.pos.c - pl.pitSide.c) !== 1)
      ) {
        pl.pitSide = null;
      }
    }

    p.gems -= 1;
    st.turn.resolveLeft -= 1;
    p.stats.scrollsBought += 1;
    st.pending = null;
    recordEvent(st, "scroll", r, c);
    addLog(st, `${p.name} cast a Swap Scroll to exchange two dungeon rooms!`, "sys");
    return;
  }

  p.gems -= 1;
  st.turn.resolveLeft -= 1;
  p.stats.scrollsBought += 1;
  st.pending = null;
  recordEvent(st, "scroll", r, c);

  if (sp.scrollType === "foresight") {
    addLog(st, `${p.name} cast a Foresight Scroll (free Reveal)!`, "sys");
    revealCardAt(st, sp.playerIdx, r, c, true);
  } else if (sp.scrollType === "disable_spike") {
    st.board[r][c].card.state = "resolved";
    p.stats.spikeResolved += 1;
    addLog(st, `${p.name} cast a Disable Spike Trap Scroll!`, "good");
  } else if (sp.scrollType === "defeat") {
    const card = st.board[r][c].card;
    const meta = getCardMeta(card.suit, card.rank);
    card.state = "resolved";
    if (meta.kind === "slime") p.stats.resolveSlime += 1;
    recordEvent(st, "combat_win", r, c);
    addLog(st, `${p.name} cast a Defeat Scroll — ${meta.name} vanquished instantly!`, "good");
    st.pending = {
      type: "PICKUP_PROMPT",
      playerIdx: sp.playerIdx,
      r,
      c,
      kind: meta.kind,
      label: meta.name,
      triggerBonusChest: meta.kind === "troll"
    };
  }
}

/* ============================================================================
   11. ONLINE P2P (PEERJS)
   ============================================================================ */
function cleanupPeer() {
  if (net.conn) { try { net.conn.close(); } catch {} }
  if (net.peer) { try { net.peer.destroy(); } catch {} }
  net = { role: "local", peer: null, conn: null, roomCode: null, connected: false };
}

function initHostRoom() {
  cleanupPeer();
  const code = "SDD-" + (1000 + cryptoRandInt(9000));
  net.role = "host";
  net.roomCode = code;
  document.getElementById("host-room-code").textContent = code;
  document.getElementById("host-status").textContent = "Initializing P2P room...";

  const peer = new Peer(code, {
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" }
      ]
    }
  });
  net.peer = peer;

  peer.on("open", () => {
    document.getElementById("host-status").textContent = `Room ready! Share code ${code} with Player 2.`;
  });

  peer.on("connection", (conn) => {
    net.conn = conn;
    conn.on("open", () => {
      net.connected = true;
      document.getElementById("host-status").textContent = "Player 2 connected! Click 'Enter The Dungeon'.";
      if (state) conn.send({ type: "STATE", state });
    });
    conn.on("data", (msg) => {
      if (msg && msg.type === "ACTION" && state) {
        msg.action.actorIdx = 1;
        dispatchAction(msg.action);
      }
    });
    conn.on("close", () => {
      net.connected = false;
      alert("Player 2 disconnected.");
    });
  });

  peer.on("error", (err) => {
    document.getElementById("host-status").textContent = `Connection error: ${err.type}`;
  });
}

function joinHostRoom(rawCode) {
  const code = rawCode.trim().toUpperCase();
  if (!code) return;
  cleanupPeer();
  net.role = "guest";
  net.roomCode = code;
  const statusEl = document.getElementById("join-status");
  statusEl.textContent = `Connecting to ${code}...`;

  const peer = new Peer(undefined, {
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" }
      ]
    }
  });
  net.peer = peer;

  peer.on("open", () => {
    const conn = peer.connect(code, { reliable: true });
    net.conn = conn;
    conn.on("open", () => {
      net.connected = true;
      statusEl.textContent = "Connected! Waiting for Host to start the expedition...";
    });
    conn.on("data", (msg) => {
      if (msg && msg.type === "STATE") {
        state = msg.state;
        showScreen("game-screen");
        syncAndRender();
      }
    });
    conn.on("close", () => {
      net.connected = false;
      alert("Disconnected from Host.");
    });
  });

  peer.on("error", (err) => {
    statusEl.textContent = `Failed to connect (${err.type}). Check the room code.`;
  });
}

function getLocalActorIdx() {
  if (net.role === "host") return 0;
  if (net.role === "guest") return 1;
  return state ? state.currentPlayer : 0;
}

function canLocalAct(expectedIdx) {
  if (!state || state.gameOver) return false;
  if (net.role === "local") return true;
  return getLocalActorIdx() === expectedIdx;
}

/* ============================================================================
   12. VISUAL DIFF ENGINE (TRIGGERS FLIPS, COMBAT FX, DAMAGE, HEAL & SFX)
   ============================================================================ */
function cloneSnapshot(st) {
  return JSON.parse(JSON.stringify({
    gameId: st.gameId,
    eventSeq: st.eventSeq,
    players: st.players.map(p => ({ hp: p.hp, shield: p.shield, gems: p.gems })),
    board: st.board.map(row => row.map(cell => cell.type === "card" ? cell.card.state : cell.type))
  }));
}

function syncAndRender() {
  if (!state) return;

  const isNewGame = !prevSnapshot || prevSnapshot.gameId !== state.gameId;
  clientFx.justFlipped.clear();
  clientFx.combatHitCell = null;
  clientFx.panelFx = [null, null];

  if (isNewGame) {
    clientFx.dealingGameId = state.gameId;
    clientFx.delayedResolve.clear();
    clientFx.animatedFateKey = null;
    clientFx.lastPlayedGameOverId = null;
    // Deal sound stagger
    for (let i = 0; i < 10; i++) AudioEngine.playDeal(i * 0.045);
    setTimeout(() => {
      if (clientFx.dealingGameId === state?.gameId) {
        clientFx.dealingGameId = null;
      }
    }, 1100);
  } else {
    // Detect newly flipped cards
    let flippedCount = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const oldSt = prevSnapshot.board[r][c];
        const cell = state.board[r][c];
        const newSt = cell.type === "card" ? cell.card.state : cell.type;
        const key = `${r},${c}`;
        if (oldSt === "hidden" && (newSt === "revealed" || newSt === "resolved")) {
          clientFx.justFlipped.add(key);
          flippedCount++;
          if (newSt === "resolved") {
            // Let card finish flipping face-up before tilting sideways 90deg
            clientFx.delayedResolve.add(key);
            setTimeout(() => {
              clientFx.delayedResolve.delete(key);
              const el = document.querySelector(`.cell[data-pos="${key}"]`);
              if (el) el.classList.add("is-resolved");
            }, 520);
          }
        }
      }
    }
    if (flippedCount > 0) AudioEngine.playFlip();

    // Detect combat / event FX
    if (state.lastEvent && state.lastEvent.seq !== prevSnapshot.eventSeq) {
      const ev = state.lastEvent;
      if (ev.type === "combat_win") {
        AudioEngine.playSlash();
        if (ev.r >= 0) clientFx.combatHitCell = { key: `${ev.r},${ev.c}`, slash: true };
      } else if (ev.type === "combat_fail") {
        if (ev.r >= 0) clientFx.combatHitCell = { key: `${ev.r},${ev.c}`, slash: false };
      } else if (ev.type === "gem") {
        AudioEngine.playGem();
      } else if (ev.type === "unlock") {
        AudioEngine.playUnlock();
      } else if (ev.type === "scroll") {
        AudioEngine.playScroll();
      } else if (ev.type === "resolve") {
        AudioEngine.playResolve();
      }
    }

    // Detect HP damage, Shield break, and Healing per player
    let anyDamage = false;
    for (let i = 0; i < state.players.length; i++) {
      const oldP = prevSnapshot.players[i];
      const newP = state.players[i];
      if (!oldP) continue;
      if (oldP.shield && !newP.shield) {
        AudioEngine.playShieldBreak();
        clientFx.panelFx[i] = { type: "shield", text: "BLOCKED!" };
        anyDamage = true;
      } else if (newP.hp < oldP.hp) {
        const diff = oldP.hp - newP.hp;
        AudioEngine.playDamage();
        clientFx.panelFx[i] = { type: "dmg", text: `-${diff} HP` };
        anyDamage = true;
      } else if (newP.hp > oldP.hp) {
        const diff = newP.hp - oldP.hp;
        AudioEngine.playHeal();
        clientFx.panelFx[i] = { type: "heal", text: newP.hp === 5 && diff >= 3 ? "FULL HP!" : `+${diff} HP` };
      }
    }

    if (anyDamage) {
      const stage = document.getElementById("board-stage");
      if (stage) {
        stage.classList.remove("shake");
        void stage.offsetWidth;
        stage.classList.add("shake");
      }
    }

    // Game Over audio cue
    if (state.gameOver && clientFx.lastPlayedGameOverId !== state.gameId) {
      clientFx.lastPlayedGameOverId = state.gameId;
      if (state.gameOver.result === "lose") AudioEngine.playDefeat();
      else AudioEngine.playVictory();
    }
  }

  prevSnapshot = cloneSnapshot(state);
  renderAll();
}

/* ============================================================================
   13. RENDERING ENGINE
   ============================================================================ */
function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

function renderAll() {
  if (!state) return;
  renderTopBar();
  renderPlayerPanel(0, "p1-panel");
  const p2El = document.getElementById("p2-panel");
  if (state.players.length > 1) {
    p2El.classList.remove("hidden");
    renderPlayerPanel(1, "p2-panel");
  } else {
    p2El.classList.add("hidden");
  }
  renderTurnBar();
  renderDungeonGrid();
  renderLog();
  renderModal();
}

function renderTopBar() {
  const modeLabel = state.mode === "solo" ? "SOLO" : state.mode === "pve" ? "CO-OP PVE" : "COMPETITIVE PVP";
  document.getElementById("mode-badge").textContent = modeLabel;

  const netBadge = document.getElementById("net-badge");
  if (state.mode !== "solo") {
    netBadge.classList.remove("hidden");
    netBadge.textContent =
      net.role === "local" ? "HOTSEAT" :
      net.role === "host" ? `HOST (${net.roomCode}) • P1 ♥` :
      `GUEST (${net.roomCode}) • P2 ♦`;
  } else {
    netBadge.classList.add("hidden");
  }

  const banner = document.getElementById("goal-banner");
  banner.innerHTML = `<strong style="color:var(--gold-bright);font-family:'Cinzel',serif;font-size:12px;">Orders [${state.goalCode}]:</strong>`;
  for (const g of state.goals) {
    const chip = document.createElement("span");
    chip.className = "goal-chip";
    if (state.mode === "pvp") {
      chip.textContent = g.label;
    } else {
      const prog = getGoalProgress(state, g, 0);
      const met = isGoalMet(state, g, 0);
      if (met) chip.classList.add("done");
      if (prog === -1) chip.classList.add("failed");
      const suffix = g.type === "never_lose_hp"
        ? (prog === -1 ? " ✗" : " ✓")
        : ` (${Math.min(prog, g.target)}/${g.target})`;
      chip.textContent = g.label + suffix;
    }
    banner.appendChild(chip);
  }

  const sb = document.getElementById("scroll-banner");
  if (state.pending && state.pending.type === "SCROLL_TARGET" && canLocalAct(state.pending.playerIdx)) {
    const textMap = {
      defeat: "Defeat Scroll: Select any revealed enemy on the board (except Undead Dragon).",
      disable_spike: "Disable Spike Trap Scroll: Select any revealed Spike Trap to disarm instantly.",
      foresight: "Foresight Scroll: Select any face-down Dungeon Card to reveal (does not use Reveal).",
      swap: state.pending.selectedCells.length === 0
        ? "Swap Scroll: Select the FIRST Dungeon Card to swap."
        : "Swap Scroll: Select the SECOND Dungeon Card to exchange positions."
    };
    document.getElementById("scroll-banner-text").textContent = textMap[state.pending.scrollType];
    sb.classList.remove("hidden");
  } else {
    sb.classList.add("hidden");
  }
}

function inspectCard(rank, suit, meta) {
  const body = document.getElementById("inspector-body");
  if (!body) return;
  const sym = suitSymbol(suit);
  const idxColor = suit === "H" ? "color:var(--ink-red)" : suit === "D" ? "color:var(--ink-blue)" : "";
  body.innerHTML = `
    <div class="inspector-card-preview">
      <div class="card-idx tl" style="${idxColor}"><span class="rk">${rank}</span><span class="st">${sym}</span></div>
      <div class="card-art-frame">
        <img class="card-art-img" src="${getArtUrl(meta.artKey)}" alt="${meta.name}" onerror="sddArtFallback(this,'${meta.artKey}')" />
      </div>
      <div class="card-ribbon">${meta.name}</div>
      <div class="card-idx br" style="${idxColor}"><span class="rk">${rank}</span><span class="st">${sym}</span></div>
    </div>
    <div class="inspector-meta">
      <h4>${rank}${sym} — ${meta.name}</h4>
      <p>${meta.desc}</p>
    </div>
  `;
}

function renderPlayerPanel(idx, elId) {
  const p = state.players[idx];
  const el = document.getElementById(elId);
  const isActive = state.currentPlayer === idx && !state.gameOver;
  el.classList.toggle("active-turn", isActive);

  const sym = suitSymbol(p.suit);
  const suitCls = p.suit === "H" ? "suit-red" : "suit-blue";
  const dCls = p.suit === "D" ? "diamonds" : "";

  // HP Deck (5, 4, 3, 2, A) + Optional Magic Shield (K♠)
  let hpHtml = "";
  if (p.shield) {
    hpHtml += `
      <div class="hp-card-wrap shield-slot" title="Magic Shield (K♠): Absorbs 1 instance of HP damage">
        <div class="hp-card-face">
          <img src="${getArtUrl("magic_shield")}" alt="Shield" onerror="sddArtFallback(this,'magic_shield')" />
          <span class="shield-tag">K♠</span>
        </div>
      </div>
    `;
  }
  const hpLabels = ["5", "4", "3", "2", "A"];
  for (let i = 0; i < 5; i++) {
    const val = 5 - i;
    const alive = p.hp >= val;
    hpHtml += `
      <div class="hp-card-wrap ${alive ? "" : "face-down"}">
        <div class="hp-card-face ${dCls}">
          <span class="hp-rank">${hpLabels[i]}</span>
          <span class="hp-suit">${sym}</span>
        </div>
        <div class="hp-card-back"></div>
      </div>
    `;
  }

  // Inventory Cards (J=Rusty Key, Q=Magic Rope, K=Retry Potion) with OSR Art
  const invDefs = [
    { key: "key", rank: "J", artKey: "rusty_key", name: "Rusty Key", desc: "Used to open (Resolve) a Locked Door. Single use." },
    { key: "rope", rank: "Q", artKey: "magic_rope", name: "Magic Rope", desc: "Used to Resolve a Pit Trap without taking HP damage. Single use." },
    { key: "retry", rank: "K", artKey: "retry_potion", name: "Retry Potion", desc: "Allows any Fate Check to be freshly reshuffled and redrawn once. Single use." }
  ];
  const invHtml = invDefs.map(it => {
    const owned = p.inv[it.key];
    return `
      <div class="inv-card-slot ${owned ? "" : "unowned"}" data-inv-inspect="${it.key}" data-suit="${p.suit}">
        <div class="inv-front">
          <div class="inv-corner ${dCls}">${it.rank}${sym}</div>
          <div class="inv-art-box">
            <img src="${getArtUrl(it.artKey)}" alt="${it.name}" onerror="sddArtFallback(this,'${it.artKey}')" />
          </div>
          <div class="inv-caption">${it.name}</div>
        </div>
        <div class="inv-back">
          <span>${it.rank}${sym}</span>
          <small style="font-size:7.5px;margin-top:3px;">${it.name}</small>
        </div>
      </div>
    `;
  }).join("");

  let pvpGoalsHtml = "";
  if (state.mode === "pvp") {
    pvpGoalsHtml = `<div><div class="section-label">Competitive Progress</div><div class="pvp-goals-box">`;
    for (const g of state.goals) {
      const prog = getGoalProgressForPlayer(state, g, idx);
      const met = isGoalMet(state, g, idx);
      const badge = g.type === "never_lose_hp"
        ? (prog === -1 ? "✗ Failed" : "✓ Intact")
        : `${Math.min(prog, g.target)}/${g.target}`;
      pvpGoalsHtml += `<div class="goal-chip ${met ? "done" : prog === -1 ? "failed" : ""}">${g.label} (${badge})</div>`;
    }
    pvpGoalsHtml += `</div></div>`;
  }

  const trophyNames = { slime: "Slime (10)", skeleton: "Skeleton (J)", troll: "Swamp Troll (Q)", dragon: "Undead Dragon (K♣)" };
  const trophiesHtml = p.trophies.length
    ? p.trophies.map(t => `<span class="trophy-tag">${trophyNames[t]}</span>`).join("")
    : `<span style="color:var(--muted);font-style:italic;font-size:13px;">None claimed</span>`;

  el.innerHTML = `
    <div class="player-header">
      <h3 class="${suitCls}">${p.name} (${sym})</h3>
      ${isActive ? `<span class="badge">ACTIVE</span>` : ""}
    </div>
    <div>
      <div class="section-label">HP Deck (${p.hp}/5)</div>
      <div class="hp-row">${hpHtml}</div>
    </div>
    <div>
      <div class="section-label">Inventory Deck (J / Q / K)</div>
      <div class="inv-grid">${invHtml}</div>
    </div>
    <div class="stat-row">
      <span>Gems Held</span>
      <strong style="color:var(--gold-bright)">${p.gems}</strong>
    </div>
    <div class="stat-row">
      <span>Fate Deck</span>
      <strong>6–10 ${sym}</strong>
    </div>
    <div>
      <div class="section-label">Slain Trophies</div>
      <div class="trophy-list">${trophiesHtml}</div>
    </div>
    ${pvpGoalsHtml}
  `;

  // Wire inventory hover inspector
  el.querySelectorAll(".inv-card-slot").forEach(slot => {
    const def = invDefs.find(d => d.key === slot.dataset.invInspect);
    if (def) {
      slot.addEventListener("mouseenter", () => inspectCard(def.rank, slot.dataset.suit, def));
    }
  });

  // Trigger Damage / Heal / Shield panel animations
  const fx = clientFx.panelFx[idx];
  el.classList.remove("fx-damage", "fx-heal", "fx-shield");
  if (fx) {
    void el.offsetWidth;
    el.classList.add(fx.type === "dmg" ? "fx-damage" : fx.type === "heal" ? "fx-heal" : "fx-shield");
    const pop = document.createElement("div");
    pop.className = `float-pop ${fx.type}`;
    pop.textContent = fx.text;
    el.appendChild(pop);
    setTimeout(() => pop.remove(), 1200);
  }
}

function renderTurnBar() {
  const p = state.players[state.currentPlayer];
  const myTurn = canLocalAct(state.currentPlayer);
  document.getElementById("turn-indicator").textContent = state.gameOver
    ? "Expedition Concluded"
    : `Turn ${state.turnNumber} — ${p.name} (${suitSymbol(p.suit)})${net.role !== "local" ? (myTurn ? " [Your Turn]" : " [Waiting...]") : ""}`;

  const pillRev = document.getElementById("pill-reveal");
  const pillRes = document.getElementById("pill-resolve");
  pillRev.textContent = `Reveal: ${state.turn.revealLeft}`;
  pillRes.textContent = `Resolve: ${state.turn.resolveLeft}`;
  pillRev.classList.toggle("active", state.turn.revealLeft > 0);
  pillRes.classList.toggle("active", state.turn.resolveLeft > 0);

  const btnMerch = document.getElementById("btn-merchant");
  if (state.merchantRevealed) {
    btnMerch.classList.remove("hidden");
    const canBuy = myTurn && !state.pending && state.turn.revealLeft === 1 && state.turn.resolveLeft === 1 && p.gems >= 1;
    btnMerch.disabled = !canBuy;
    btnMerch.title = canBuy ? "Buy Spell Scroll (1 Gem + Resolve)" : "Available only at start of turn with at least 1 Gem";
  } else {
    btnMerch.classList.add("hidden");
  }

  const btnTrade = document.getElementById("btn-trade");
  if (state.mode === "pve") {
    btnTrade.classList.remove("hidden");
    const other = state.players[1 - state.currentPlayer];
    const hasTradable = ["key", "rope", "retry"].some(k => p.inv[k] && !other.inv[k]);
    btnTrade.disabled = !(myTurn && !state.pending && state.turn.resolveLeft > 0 && hasTradable);
  } else {
    btnTrade.classList.add("hidden");
  }

  document.getElementById("btn-end-turn").disabled = !(myTurn && !state.pending && !state.gameOver);
}

function canClickCardNormal(st, r, c, interactCost) {
  if (interactCost === Infinity || st.pending || st.gameOver) return false;
  const cell = st.board[r][c];
  if (cell.type !== "card") return false;
  const p = st.players[st.currentPlayer];

  if (interactCost > 0) {
    const requiredHp = p.shield ? Math.max(0, (interactCost - 1) * 2) : interactCost * 2;
    if (p.hp < requiredHp) return false;
  }

  if (cell.card.state === "hidden") return st.turn.revealLeft > 0;

  const meta = getCardMeta(cell.card.suit, cell.card.rank);
  if (cell.card.state === "revealed") {
    if (st.turn.resolveLeft <= 0) return false;
    if (meta.kind === "dead_end") return false;
    if (meta.kind === "door") return p.inv.key;
    if (meta.kind === "pit") return p.inv.rope;
    return true;
  }

  if (cell.card.state === "resolved") {
    if (meta.kind === "merchant") {
      return st.turn.revealLeft === 1 && st.turn.resolveLeft === 1 && p.gems >= 1;
    }
    if (st.turn.resolveLeft <= 0) return false;
    return ["chest", "fountain", "gem", "shield", "slime", "skeleton", "troll", "dragon"].includes(meta.kind);
  }
  return false;
}

function renderDungeonGrid() {
  const grid = document.getElementById("dungeon-grid");
  grid.innerHTML = "";

  const myTurn = canLocalAct(state.pending ? state.pending.playerIdx : state.currentPlayer);
  const { interactCost } = computeReachability(state, state.currentPlayer);
  const isDealing = clientFx.dealingGameId === state.gameId;

  const isScrollTargeting = state.pending && state.pending.type === "SCROLL_TARGET" && myTurn;
  const scrollTargets = isScrollTargeting ? getValidScrollTargets(state, state.pending.scrollType) : [];

  let dealIndex = 0;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const key = `${r},${c}`;
      const cell = state.board[r][c];
      const div = document.createElement("div");
      div.className = "cell";
      div.dataset.pos = key;

      if (cell.type === "void") {
        div.classList.add("void");
      } else if (cell.type === "start") {
        div.classList.add("start");
        div.innerHTML = `<span class="altar-rune">✦</span><span>ALTAR<br>(START)</span>`;
      } else if (cell.type === "empty") {
        div.classList.add("empty");
        div.textContent = "CLEARED";
      } else if (cell.type === "card") {
        const card = cell.card;
        const meta = getCardMeta(card.suit, card.rank);
        const isHidden = card.state === "hidden";
        const isResolved = card.state === "resolved" && !clientFx.delayedResolve.has(key);
        const justFlipped = clientFx.justFlipped.has(key);

        if (isResolved) div.classList.add("is-resolved");
        if (!isHidden && meta.kind === "dead_end") div.classList.add("dead-end");
        if (isDealing) {
          div.classList.add("dealing");
          div.style.setProperty("--deal-delay", `${dealIndex * 26}ms`);
          dealIndex++;
        }

        const sym = suitSymbol(card.suit);
        const frontHtml = isHidden ? "" : `
          <div class="card-idx tl"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
          ${card.state === "resolved" ? `<span class="resolved-seal" title="Resolved">✓</span>` : ""}
          <div class="card-art-frame">
            <img class="card-art-img" src="${getArtUrl(meta.artKey)}" alt="${meta.name}" onerror="sddArtFallback(this,'${meta.artKey}')" />
          </div>
          <div class="card-ribbon">${meta.name}</div>
          <div class="card-idx br"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
        `;

        div.innerHTML = `
          <div class="card-rotator">
            <div class="card-3d ${!isHidden ? (justFlipped ? "animate-flip" : "is-face-up") : ""}">
              <div class="card-face card-back"></div>
              <div class="card-face card-front">${frontHtml}</div>
            </div>
          </div>
        `;

        // Hover card inspector for any visible card
        if (!isHidden) {
          div.addEventListener("mouseenter", () => inspectCard(card.rank, card.suit, meta));
        }

        // Combat Slash / Impact FX
        if (clientFx.combatHitCell && clientFx.combatHitCell.key === key) {
          div.classList.add("combat-hit");
          if (clientFx.combatHitCell.slash) {
            const slashEl = document.createElement("div");
            slashEl.className = "cell-slash-fx";
            div.appendChild(slashEl);
          }
        }

        // Clickable highlights
        if (isScrollTargeting) {
          if (scrollTargets.some(t => t.r === r && t.c === c)) {
            div.classList.add("scroll-target");
            if (state.pending.selectedCells.some(s => s.r === r && s.c === c)) {
              div.classList.add("scroll-selected");
            }
            div.onclick = () => dispatchAction({ type: "CELL_CLICK", r, c, actorIdx: getLocalActorIdx() });
          }
        } else if (myTurn && canClickCardNormal(state, r, c, interactCost[r][c])) {
          const pitCost = interactCost[r][c];
          if (pitCost > 0) {
            div.classList.add("pit-cost");
            const badge = document.createElement("span");
            badge.className = "pit-badge";
            badge.textContent = `-${pitCost * 2} HP`;
            div.appendChild(badge);
            div.onclick = () => {
              localPitConfirm = { r, c, pitCost };
              renderModal();
            };
          } else {
            div.classList.add("clickable");
            div.onclick = () => dispatchAction({ type: "CELL_CLICK", r, c, pitConfirmed: true, actorIdx: getLocalActorIdx() });
          }
        }
      }

      // Render player location tokens (outside .card-rotator so tokens stay upright)
      if (cell.type !== "void") {
        const occupants = state.players.filter(pl => pl.pos && pl.pos.r === r && pl.pos.c === c);
        if (occupants.length > 0) {
          const stack = document.createElement("div");
          stack.className = "token-layer";

          for (const pl of occupants) {
            const tok = document.createElement("div");
            const isAct = state.currentPlayer === pl.idx && !state.gameOver;
            tok.className = `player-token ${pl.idx === 0 ? "p1-token" : "p2-token"} ${isAct ? "active-token" : ""}`;
            tok.textContent = state.players.length > 1 ? `P${pl.idx + 1}` : "♥";

            if (isUnresolvedPit(cell) && pl.pitSide) {
              tok.classList.add("on-pit-ledge");
              const dr = pl.pitSide.r - r;
              const dc = pl.pitSide.c - c;
              if (dr === -1) tok.classList.add("ledge-top");
              else if (dr === 1) tok.classList.add("ledge-bottom");
              else if (dc === -1) tok.classList.add("ledge-left");
              else if (dc === 1) tok.classList.add("ledge-right");
              tok.title = `${pl.name} is on the far ledge of this Pit Trap — retreating back across costs -2 HP`;
            } else {
              tok.title = `${pl.name} (${suitSymbol(pl.suit)}) is here`;
            }

            stack.appendChild(tok);
          }

          div.appendChild(stack);
        }
      }

      grid.appendChild(div);
    }
  }
}

function renderLog() {
  const el = document.getElementById("game-log");
  el.innerHTML = state.logs
    .map(l => `<div class="log-line ${l.cls || ""}">${l.text}</div>`)
    .join("");
}

/* ============================================================================
   14. FATE CARD PIP GENERATOR & MODALS (WITH SHUFFLE -> 3D FLIP SEQUENCE)
   ============================================================================ */
function buildFateCardFaceHtml(val, suit) {
  const sym = suitSymbol(suit);
  const dCls = suit === "D" ? "diamonds" : "";
  // Authentic pip grid for 6, 7, 8, 9, 10
  let pipsHtml = "";
  const centerIdx = val === 7 ? [2] : val === 9 ? [4] : [];
  for (let i = 0; i < val; i++) {
    pipsHtml += `<span class="${centerIdx.includes(i) ? "pip-center" : ""}">${sym}</span>`;
  }
  return `
    <div class="fate-face card-back"></div>
    <div class="fate-face fate-front ${dCls}">
      <div class="fate-corner tl">${val}<br>${sym}</div>
      <div class="fate-pips">${pipsHtml}</div>
      <div class="fate-corner br">${val}<br>${sym}</div>
    </div>
  `;
}

function clearFateTimers() {
  clientFx.fateTimers.forEach(t => clearTimeout(t));
  clientFx.fateTimers = [];
}

function renderModal() {
  const overlay = document.getElementById("modal-overlay");
  const box = document.getElementById("modal-box");

  // 1. Local Pit Trap Confirmation
  if (localPitConfirm) {
    const { r, c, pitCost } = localPitConfirm;
    const p = state.players[state.currentPlayer];
    const hpLoss = p.shield ? Math.max(0, (pitCost - 1) * 2) : pitCost * 2;
    overlay.classList.remove("hidden");
    box.innerHTML = `
      <h2>Cross Unresolved Pit Trap?</h2>
      <p>Reaching this room requires crossing <strong>${pitCost} unresolved Pit Trap(s)</strong>.
      ${p.shield
        ? (pitCost === 1
          ? "Your <strong>Magic Shield (K♠)</strong> will absorb the hit and shatter (0 HP lost)."
          : `Your <strong>Magic Shield (K♠)</strong> absorbs the first pit, then you suffer <strong>-${hpLoss} HP</strong> (${p.hp - hpLoss}/5 HP remaining).`)
        : `You will suffer <strong>-${hpLoss} HP</strong> (${p.hp - hpLoss}/5 HP remaining).`}</p>
      <div class="modal-actions">
        <button class="btn" id="m-pit-cancel">Cancel</button>
        <button class="btn danger" id="m-pit-go">Pay HP & Cross</button>
      </div>
    `;
    document.getElementById("m-pit-cancel").onclick = () => { localPitConfirm = null; renderModal(); };
    document.getElementById("m-pit-go").onclick = () => {
      localPitConfirm = null;
      dispatchAction({ type: "CELL_CLICK", r, c, pitConfirmed: true, actorIdx: getLocalActorIdx() });
    };
    return;
  }

  // 2. Game Over Modal
  if (state.gameOver) {
    clearFateTimers();
    overlay.classList.remove("hidden");
    const isWin = state.gameOver.result !== "lose";
    const title =
      state.gameOver.result === "win" ? "VICTORY!" :
      state.gameOver.result === "p1" ? "PLAYER 1 (♥) WINS!" :
      state.gameOver.result === "p2" ? "PLAYER 2 (♦) WINS!" :
      "EXPEDITION FAILED";
    box.innerHTML = `
      <h2>${title}</h2>
      <div class="outcome-box show ${isWin ? "good" : "bad"}">${state.gameOver.reason}</div>
      <div class="modal-actions">
        ${net.role !== "guest" ? `<button class="btn primary" id="m-play-again">New Expedition</button>` : ""}
        <button class="btn" id="m-back-lobby">Return to Lobby</button>
      </div>
    `;
    const againBtn = document.getElementById("m-play-again");
    if (againBtn) {
      againBtn.onclick = () => {
        state = createNewGame(lobbyConfig);
        if (net.role === "host" && net.conn && net.connected) {
          net.conn.send({ type: "STATE", state });
        }
        syncAndRender();
      };
    }
    document.getElementById("m-back-lobby").onclick = () => {
      state = null;
      prevSnapshot = null;
      overlay.classList.add("hidden");
      showScreen("lobby-screen");
    };
    return;
  }

  // 3. Pending State Modals
  const pend = state.pending;
  if (!pend || pend.type === "SCROLL_TARGET") {
    clearFateTimers();
    overlay.classList.add("hidden");
    return;
  }

  const canAct = canLocalAct(pend.playerIdx);
  const actor = state.players[pend.playerIdx];
  overlay.classList.remove("hidden");

  if (pend.type === "FATE_CHECK") {
    const fateKey = `${pend.checkId}_${pend.attempt}`;
    const needsAnim = clientFx.animatedFateKey !== fateKey;

    if (needsAnim) {
      clearFateTimers();
      clientFx.animatedFateKey = fateKey;
      clientFx.fateAnimDone = false;
      AudioEngine.playShuffleBurst();

      box.innerHTML = `
        <h2>${pend.title}</h2>
        <p style="margin-bottom:4px;font-size:14px;color:var(--muted);">${actor.name} (${suitSymbol(actor.suit)}) — Shuffling 5-card Fate Deck...</p>
        <div id="fate-stage" class="fate-stage">
          <div class="fate-shuffle-deck">
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
          </div>
          <div class="shuffle-caption">Shuffling Fate Deck (6–10)</div>
        </div>
        <div id="fate-outcome" class="outcome-box ${pend.isSuccess ? "good" : "bad"}">${pend.outcomeText}</div>
        <div id="fate-actions" class="modal-actions" style="visibility:hidden;">
          ${!canAct ? `<p style="margin:0;">Waiting for ${actor.name}...</p>` : `
            ${pend.canRetry ? `<button class="btn gold" id="m-fate-retry">Drink Retry Potion (Redraw)</button>` : ""}
            <button class="btn primary" id="m-fate-ok">Confirm Outcome</button>
          `}
        </div>
      `;

      // Step 2: Present face-down drawn card(s), then 3D flip
      const t1 = setTimeout(() => {
        const stage = document.getElementById("fate-stage");
        if (!stage) return;
        stage.innerHTML = `<div class="fate-drawn-row">${pend.drawn.map((v, i) => `<div class="fate-card-3d" id="fc-card-${i}">${buildFateCardFaceHtml(v, actor.suit)}</div>`).join("")}</div>`;

        const t2 = setTimeout(() => {
          AudioEngine.playFlip();
          pend.drawn.forEach((_, i) => {
            const cEl = document.getElementById(`fc-card-${i}`);
            if (cEl) cEl.classList.add("revealed");
          });
        }, 70);
        clientFx.fateTimers.push(t2);

        const t3 = setTimeout(() => {
          clientFx.fateAnimDone = true;
          const outEl = document.getElementById("fate-outcome");
          const actEl = document.getElementById("fate-actions");
          if (outEl) outEl.classList.add("show");
          if (actEl) actEl.style.visibility = "visible";
          wireFateButtons(canAct);
        }, 560);
        clientFx.fateTimers.push(t3);
      }, 480);

      clientFx.fateTimers.push(t1);
    } else if (clientFx.fateAnimDone) {
      // Already animated (e.g. re-render): display final revealed state cleanly
      box.innerHTML = `
        <h2>${pend.title}</h2>
        <div class="fate-stage">
          <div class="fate-drawn-row">${pend.drawn.map(v => `<div class="fate-card-3d revealed">${buildFateCardFaceHtml(v, actor.suit)}</div>`).join("")}</div>
        </div>
        <div class="outcome-box show ${pend.isSuccess ? "good" : "bad"}">${pend.outcomeText}</div>
        <div class="modal-actions">
          ${!canAct ? `<p style="margin:0;">Waiting for ${actor.name}...</p>` : `
            ${pend.canRetry ? `<button class="btn gold" id="m-fate-retry">Drink Retry Potion (Redraw)</button>` : ""}
            <button class="btn primary" id="m-fate-ok">Confirm Outcome</button>
          `}
        </div>
      `;
      wireFateButtons(canAct);
    }
    return;
  }

  if (pend.type === "PICKUP_PROMPT") {
    box.innerHTML = `
      <h2>Claim ${pend.label}?</h2>
      <p>Should <strong>${actor.name}</strong> take the <strong>${pend.label}</strong> into inventory now, or leave it in the dungeon room?</p>
      ${!canAct ? `<p>Waiting for ${actor.name}...</p>` : `
        <div class="modal-actions">
          <button class="btn" id="m-pick-no">Leave on Floor</button>
          <button class="btn primary" id="m-pick-yes">Take Into Inventory</button>
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-pick-yes").onclick = () => dispatchAction({ type: "PICKUP_CHOICE", take: true, actorIdx: getLocalActorIdx() });
      document.getElementById("m-pick-no").onclick = () => dispatchAction({ type: "PICKUP_CHOICE", take: false, actorIdx: getLocalActorIdx() });
    }
    return;
  }

  if (pend.type === "BONUS_CHEST_PROMPT") {
    box.innerHTML = `
      <h2>Bonus Treasure Chest!</h2>
      <p>Slaying the Swamp Troll reveals a Bonus Treasure Chest (costs no Resolve action). Open it via Fate Check? (Beware: drawing a 9 still triggers the -2 HP Explosion Trap!)</p>
      ${!canAct ? `<p>Waiting for ${actor.name}...</p>` : `
        <div class="modal-actions">
          <button class="btn" id="m-bc-no">Decline</button>
          <button class="btn gold" id="m-bc-yes">Open Bonus Chest</button>
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-bc-yes").onclick = () => dispatchAction({ type: "BONUS_CHEST_CHOICE", open: true, actorIdx: getLocalActorIdx() });
      document.getElementById("m-bc-no").onclick = () => dispatchAction({ type: "BONUS_CHEST_CHOICE", open: false, actorIdx: getLocalActorIdx() });
    }
    return;
  }

  if (pend.type === "DUPLICATE_ITEM_PROMPT") {
    const other = state.players[1 - pend.playerIdx];
    box.innerHTML = `
      <h2>Duplicate Loot: ${pend.itemName}</h2>
      <p>${actor.name} cannot hold another ${pend.itemName} (or is already at full HP). Give it to <strong>${other.name}</strong> instead?</p>
      ${!canAct ? `<p>Waiting for ${actor.name}...</p>` : `
        <div class="modal-actions">
          <button class="btn" id="m-dup-no">Discard</button>
          <button class="btn primary" id="m-dup-yes">Give to ${other.name}</button>
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-dup-yes").onclick = () => dispatchAction({ type: "DUPLICATE_ITEM_CHOICE", give: true, actorIdx: getLocalActorIdx() });
      document.getElementById("m-dup-no").onclick = () => dispatchAction({ type: "DUPLICATE_ITEM_CHOICE", give: false, actorIdx: getLocalActorIdx() });
    }
    return;
  }

  if (pend.type === "MERCHANT_SHOP") {
    box.innerHTML = `
      <div class="modal-header">
        <h2>Spell Scroll Merchant (1 Gem + Resolve)</h2>
        ${canAct ? `<button class="btn small" id="m-shop-close">Close</button>` : ""}
      </div>
      ${!canAct ? `<p>${actor.name} is browsing the Merchant's scrolls...</p>` : `
        <div class="shop-list">
          <button class="shop-btn" data-scroll="defeat"><strong>Defeat Scroll</strong><small>Instantly Resolve any revealed monster except Undead Dragon.</small></button>
          <button class="shop-btn" data-scroll="disable_spike"><strong>Disable Spike Trap Scroll</strong><small>Instantly Resolve any revealed Spike Trap.</small></button>
          <button class="shop-btn" data-scroll="foresight"><strong>Foresight Scroll</strong><small>Reveal any face-down Dungeon Card anywhere (does not cost Reveal).</small></button>
          <button class="shop-btn" data-scroll="health"><strong>Health Scroll</strong><small>Restore +2 HP to yourself or another player (max 5 HP).</small></button>
          <button class="shop-btn" data-scroll="swap"><strong>Swap Scroll</strong><small>Swap the positions of any two Dungeon Cards on the board.</small></button>
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-shop-close").onclick = () => dispatchAction({ type: "CLOSE_MODAL", actorIdx: getLocalActorIdx() });
      box.querySelectorAll(".shop-btn").forEach(btn => {
        btn.onclick = () => dispatchAction({ type: "BUY_SCROLL", scrollType: btn.dataset.scroll, actorIdx: getLocalActorIdx() });
      });
    }
    return;
  }

  if (pend.type === "HEALTH_SCROLL_TARGET") {
    box.innerHTML = `
      <h2>Choose Health Scroll Target (+2 HP)</h2>
      ${!canAct ? `<p>Waiting for ${actor.name}...</p>` : `
        <div class="modal-actions">
          <button class="btn primary" id="m-hs-0">Heal Player 1 (${state.players[0].hp}/5 HP)</button>
          <button class="btn primary" id="m-hs-1">Heal Player 2 (${state.players[1].hp}/5 HP)</button>
          <button class="btn" id="m-hs-cancel">Cancel</button>
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-hs-0").onclick = () => dispatchAction({ type: "HEALTH_SCROLL_APPLY", targetIdx: 0, actorIdx: getLocalActorIdx() });
      document.getElementById("m-hs-1").onclick = () => dispatchAction({ type: "HEALTH_SCROLL_APPLY", targetIdx: 1, actorIdx: getLocalActorIdx() });
      document.getElementById("m-hs-cancel").onclick = () => dispatchAction({ type: "CANCEL_SCROLL", actorIdx: getLocalActorIdx() });
    }
    return;
  }

  if (pend.type === "TRADE_MODAL") {
    const other = state.players[1 - pend.playerIdx];
    const items = [
      { key: "key", label: "Rusty Key (J)" },
      { key: "rope", label: "Magic Rope (Q)" },
      { key: "retry", label: "Retry Potion (K)" }
    ].filter(it => actor.inv[it.key] && !other.inv[it.key]);

    box.innerHTML = `
      <div class="modal-header">
        <h2>Give Item to ${other.name} (Costs Resolve)</h2>
        ${canAct ? `<button class="btn small" id="m-trade-close">Close</button>` : ""}
      </div>
      ${!canAct ? `<p>Waiting for ${actor.name}...</p>` : `
        <div class="shop-list">
          ${items.map(it => `<button class="shop-btn" data-trade="${it.key}"><strong>${it.label}</strong></button>`).join("")}
        </div>
      `}
    `;
    if (canAct) {
      document.getElementById("m-trade-close").onclick = () => dispatchAction({ type: "CLOSE_MODAL", actorIdx: getLocalActorIdx() });
      box.querySelectorAll("[data-trade]").forEach(btn => {
        btn.onclick = () => dispatchAction({ type: "EXECUTE_TRADE", itemKey: btn.dataset.trade, actorIdx: getLocalActorIdx() });
      });
    }
  }
}

function wireFateButtons(canAct) {
  if (!canAct) return;
  const okBtn = document.getElementById("m-fate-ok");
  if (okBtn) okBtn.onclick = () => dispatchAction({ type: "FATE_ACCEPT", actorIdx: getLocalActorIdx() });
  const retryBtn = document.getElementById("m-fate-retry");
  if (retryBtn) retryBtn.onclick = () => dispatchAction({ type: "FATE_RETRY", actorIdx: getLocalActorIdx() });
}

/* ============================================================================
   15. AUDIO CONTROLS & LOBBY WIRING
   ============================================================================ */
function syncAudioButtons() {
  const sfxText = `SFX: ${AudioEngine.isSfxOn() ? "ON" : "OFF"}`;
  const bgmText = `BGM: ${AudioEngine.isBgmOn() ? "ON" : "OFF"}`;
  ["btn-sfx", "btn-lobby-sfx"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = sfxText;
  });
  ["btn-bgm", "btn-lobby-bgm"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = bgmText;
  });
}

function isFullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function syncFullscreenButtons() {
  const label = isFullscreenActive() ? "Exit Fullscreen" : "Fullscreen";
  ["btn-fs", "btn-lobby-fs"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = label;
  });
}

function toggleFullscreen() {
  const docEl = document.documentElement;
  if (!isFullscreenActive()) {
    const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
    if (req) Promise.resolve(req.call(docEl)).catch(() => {});
  } else {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) Promise.resolve(exit.call(document)).catch(() => {});
  }
}

function initLobbyUI() {
  const select = document.getElementById("goal-preset-select");
  for (const [code, goals] of Object.entries(GOAL_PRESETS)) {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = `[${code}] ${goals.map(g => g.label).join(" • ")}`;
    select.appendChild(opt);
  }
  select.onchange = () => { lobbyConfig.goalPreset = select.value; };

  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.onclick = () => {
      AudioEngine.unlock();
      document.querySelectorAll(".mode-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      lobbyConfig.mode = btn.dataset.mode;
      updateLobbyVisibility();
    };
  });

  document.querySelectorAll(".toggle-btn").forEach(btn => {
    btn.onclick = () => {
      AudioEngine.unlock();
      document.querySelectorAll(".toggle-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      lobbyConfig.conn = btn.dataset.conn;
      updateLobbyVisibility();
      if (lobbyConfig.conn === "host") initHostRoom();
      else cleanupPeer();
    };
  });

  document.getElementById("first-player-select").onchange = (e) => {
    lobbyConfig.firstPlayer = e.target.value;
  };

  document.getElementById("btn-copy-code").onclick = () => {
    if (net.roomCode) navigator.clipboard.writeText(net.roomCode);
  };

  document.getElementById("btn-join-room").onclick = () => {
    AudioEngine.unlock();
    joinHostRoom(document.getElementById("join-room-input").value);
  };

  document.getElementById("btn-start-game").onclick = () => {
    AudioEngine.unlock();
    if (lobbyConfig.mode !== "solo" && lobbyConfig.conn === "host" && !net.connected) {
      alert("Waiting for Player 2 to connect to your Room Code before starting.");
      return;
    }
    if (lobbyConfig.mode === "solo" || lobbyConfig.conn === "local") {
      cleanupPeer();
      net.role = "local";
    }
    prevSnapshot = null;
    state = createNewGame(lobbyConfig);
    if (net.role === "host" && net.conn && net.connected) {
      net.conn.send({ type: "STATE", state });
    }
    showScreen("game-screen");
    syncAndRender();
  };

  // In-game controls
  document.getElementById("btn-end-turn").onclick = () =>
    dispatchAction({ type: "END_TURN", actorIdx: getLocalActorIdx() });

  document.getElementById("btn-merchant").onclick = () =>
    dispatchAction({ type: "OPEN_MERCHANT", actorIdx: getLocalActorIdx() });

  document.getElementById("btn-trade").onclick = () =>
    dispatchAction({ type: "OPEN_TRADE", actorIdx: getLocalActorIdx() });

  document.getElementById("btn-cancel-scroll").onclick = () =>
    dispatchAction({ type: "CANCEL_SCROLL", actorIdx: getLocalActorIdx() });

  document.getElementById("btn-forfeit").onclick = () => {
    if (confirm("Are you sure you want to forfeit this expedition?")) {
      dispatchAction({ type: "FORFEIT", actorIdx: getLocalActorIdx() });
    }
  };

  // Audio toggles
  ["btn-sfx", "btn-lobby-sfx"].forEach(id => {
    document.getElementById(id).onclick = () => { AudioEngine.toggleSfx(); syncAudioButtons(); };
  });
  ["btn-bgm", "btn-lobby-bgm"].forEach(id => {
    document.getElementById(id).onclick = () => { AudioEngine.toggleBgm(); syncAudioButtons(); };
  });
  ["btn-fs", "btn-lobby-fs"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.onclick = toggleFullscreen;
  });
  document.addEventListener("fullscreenchange", syncFullscreenButtons);
  document.addEventListener("webkitfullscreenchange", syncFullscreenButtons);

  // Reference modal
  const refOverlay = document.getElementById("ref-overlay");
  document.getElementById("btn-open-ref-lobby").onclick = () => refOverlay.classList.remove("hidden");
  document.getElementById("btn-ref-game").onclick = () => refOverlay.classList.remove("hidden");
  document.getElementById("btn-close-ref").onclick = () => refOverlay.classList.add("hidden");
}

function updateLobbyVisibility() {
  const isMP = lobbyConfig.mode !== "solo";
  document.getElementById("mp-options").classList.toggle("hidden", !isMP);
  document.getElementById("pve-first-row").classList.toggle("hidden", !(lobbyConfig.mode === "pve" && lobbyConfig.conn !== "join"));
  document.getElementById("host-room-box").classList.toggle("hidden", !(isMP && lobbyConfig.conn === "host"));
  document.getElementById("join-room-box").classList.toggle("hidden", !(isMP && lobbyConfig.conn === "join"));
  document.getElementById("goal-select-section").classList.toggle("hidden", isMP && lobbyConfig.conn === "join");
  document.getElementById("btn-start-game").classList.toggle("hidden", isMP && lobbyConfig.conn === "join");
}

preloadAllArt().then(() => {
  if (state) renderAll();
});
initLobbyUI();
updateLobbyVisibility();
syncAudioButtons();
syncFullscreenButtons();