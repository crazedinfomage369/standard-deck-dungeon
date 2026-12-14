/* ============================================================================
   STANDARD DECK DUNGEON (V1.0 + 3P LIVING DUNGEON) - OSR EDITION
   - Custom OSR B&W Playing Card Art Loader (assets/cards/*.png)
   - Solo | Co-op 2P | PvP 2P | 2v1 Co-op vs. DM | 1v1v1 FFA vs. DM
   - Cryptographic Unbiased Shuffle (window.crypto.getRandomValues)
   - Strict Player Tokens + Pit Trap Ledge Tracking
   - Living Dungeon DM: Shift, Prowl, Re-Arm Spike, Red/Black Jokers, Blood Harvest
   - Procedural Web Audio API SFX & Dark Dungeon BGM
   - Local Hotseat + Online P2P via PeerJS (1-2 Guests + Fog-of-War Sanitization)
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
   3. WEB AUDIO API - PROCEDURAL SFX & DARK DUNGEON BGM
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
    osc1.frequency.setValueAtTime(73.42, c.currentTime);
    const osc2 = c.createOscillator();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(110.0, c.currentTime);

    osc1.connect(flt);
    osc2.connect(flt);
    osc1.start();
    osc2.start();
    droneNodes = { master, osc1, osc2 };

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
    playDeal: (delay = 0) => playNoise(0.055, 1900, 1.4, 0.08, delay),
    playFlip: () => {
      playNoise(0.09, 2400, 1.2, 0.16, 0);
      playTone(210, 0.07, "triangle", 0.08, 0.02, 340);
    },
    playShuffleBurst: () => {
      for (let i = 0; i < 6; i++) playNoise(0.04, 2200 + i * 180, 1.8, 0.11, i * 0.068);
    },
    playResolve: () => playTone(330, 0.12, "triangle", 0.1, 0, 440),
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
    playRumble: () => {
      playTone(68, 0.65, "sawtooth", 0.18, 0, 38);
      playNoise(0.6, 220, 0.7, 0.28, 0, "lowpass");
    },
    playJoker: () => {
      playTone(587.33, 0.16, "sawtooth", 0.14, 0.00, 415.3);
      playTone(415.3, 0.22, "sawtooth", 0.15, 0.14, 277.18);
      playTone(185.0, 0.45, "square", 0.12, 0.30, 92.5);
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
   4. OFFICIAL V1.0 GAME GOALS & CARD DEFINITIONS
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
    desc: "Auto-Resolves on reveal. Anchored in bedrock (cannot be shifted by DM Shift)."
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
    desc: "Permanently impassable. Cannot be Resolved (may only be relocated using Swap Scroll or Cataclysm)."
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
  return suit === "C" ? "\u2663" : suit === "S" ? "\u2660" : suit === "H" ? "\u2665" : suit === "D" ? "\u2666" : "\uD83C\uDCCF";
}

function isDmMode(modeOrState) {
  const m = typeof modeOrState === "string" ? modeOrState : modeOrState?.mode;
  return m === "dm_pve" || m === "dm_pvp";
}

function isCoopMode(modeOrState) {
  const m = typeof modeOrState === "string" ? modeOrState : modeOrState?.mode;
  return m === "pve" || m === "dm_pve";
}

function isCompetitiveMode(modeOrState) {
  const m = typeof modeOrState === "string" ? modeOrState : modeOrState?.mode;
  return m === "pvp" || m === "dm_pvp";
}

function isDmTurn(st) {
  return Boolean(st && isDmMode(st) && st.currentPlayer === 2);
}

function seatLabel(seat) {
  if (seat === 0) return "Player 1 (\u2665)";
  if (seat === 1) return "Player 2 (\u2666)";
  return "Dungeon Master (\uD83C\uDCCF)";
}

/* ============================================================================
   5. APP, NETWORK & CLIENT ANIMATION STATE
   ============================================================================ */
const lobbyConfig = {
  mode: "solo",
  conn: "local",
  firstPlayer: "0",
  dmGoalScale: "standard",
  goalPreset: "random",
  hostSeat: 0,
  joinPreferredSeat: "auto"
};

let net = {
  role: "local", // 'local' | 'host' | 'guest'
  mySeat: 0,     // 0=P1, 1=P2, 2=DM (used in Online P2P)
  peer: null,
  conn: null,    // guest -> host connection
  conns: [],     // host -> [{ conn, seat }]
  roomCode: null,
  connected: false
};

let state = null;
let prevSnapshot = null;
let localPitConfirm = null;

let clientFx = {
  dealingGameId: null,
  justFlipped: new Set(),
  delayedResolve: new Set(),
  rumbleCells: new Set(),
  combatHitCell: null,
  animatedFateKey: null,
  fateAnimDone: false,
  fateTimers: [],
  panelFx: [null, null],
  lastPlayedGameOverId: null,
  hotseatView: "auto" // 'auto' | 'player' | 'dm'
};

/* ============================================================================
   6. GAME STATE CREATION
   ============================================================================ */
function createPlayer(idx) {
  return {
    idx,
    name: idx === 0 ? "Player 1" : "Player 2",
    suit: idx === 0 ? "H" : "D",
    alive: true,
    eliminatedReason: null,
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

  const shouldDoubleGoals =
    config.mode === "pve" ||
    (config.mode === "dm_pve" && config.dmGoalScale === "doubled");

  const baseGoals = GOAL_PRESETS[goalCode].map((g) => {
    let target = g.target;
    if (shouldDoubleGoals && !["defeat_dragon", "reveal_exit", "never_lose_hp"].includes(g.type)) {
      target = g.target * 2;
    }
    return { ...g, target };
  });

  const players = config.mode === "solo" ? [createPlayer(0)] : [createPlayer(0), createPlayer(1)];
  const dm = isDmMode(config.mode)
    ? { name: "Dungeon Master", redJoker: 1, blackJoker: 1, lastRearmedKey: null, actionsTaken: 0, kills: 0 }
    : null;

  let firstAdv = 0;
  const initLogs = [];
  initLogs.push({ text: `Entered the Borguus Dungeon. Mission Orders [${goalCode}].`, cls: "sys" });
  if (dm) {
    initLogs.push({
      text: config.mode === "dm_pve"
        ? "Living Dungeon (2v1): The Dungeon Master awakens with Red & Black Jokers!"
        : "Living Dungeon (1v1v1 FFA): First hero to finish wins \u2014 DM wins on Total Party Kill!",
      cls: "sys"
    });
  }

  if (isCompetitiveMode(config.mode) || (isCoopMode(config.mode) && config.firstPlayer === "random")) {
    let f1 = 0, f2 = 0;
    while (f1 === f2) {
      f1 = drawFateCards(1)[0];
      f2 = drawFateCards(1)[0];
    }
    firstAdv = f1 > f2 ? 0 : 1;
    initLogs.push({
      text: `Initiative Fate Draw: P1 drew ${f1}\u2665, P2 drew ${f2}\u2666 \u2014 ${players[firstAdv].name} acts first!`,
      cls: "sys"
    });
  }

  const roundOrder =
    config.mode === "solo" ? [0] :
    !dm ? [firstAdv, 1 - firstAdv] :
    [firstAdv, 1 - firstAdv, 2];

  return {
    gameId: Date.now() + "-" + cryptoRandInt(99999),
    mode: config.mode,
    goalCode,
    goals: baseGoals,
    board,
    players,
    dm,
    roundOrder,
    currentPlayer: roundOrder[0],
    turnNumber: 1,
    turn: { revealLeft: 1, resolveLeft: 1, dmActionsLeft: 0 },
    exitRevealed: false,
    merchantRevealed: false,
    pending: null,
    queuedBloodHarvest: null,
    fateSeq: 0,
    eventSeq: 0,
    lastEvent: null, // { seq, type, r, c, cells? }
    gameOver: null,
    logs: initLogs
  };
}

function addLog(st, text, cls = "") {
  st.logs.unshift({ text, cls });
  if (st.logs.length > 85) st.logs.pop();
}

function recordEvent(st, type, r = -1, c = -1, cells = null) {
  st.eventSeq += 1;
  st.lastEvent = { seq: st.eventSeq, type, r, c, cells };
}

/* ============================================================================
   7. PATHFINDING & REACHABILITY (STRICT TOKEN + PIT LEDGE + SECRET PASSAGES)
   ============================================================================ */
function isAdjacentToStart(r, c) {
  return Math.abs(r - START_POS.r) + Math.abs(c - START_POS.c) === 1;
}

function isTileOccupied(st, r, c) {
  return st.players.some(pl => pl.alive && pl.pos && pl.pos.r === r && pl.pos.c === c);
}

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
  if (!p || !p.alive) return;
  if (isPassableCell(st.board[r][c])) {
    p.pos = { r, c };
    p.pitSide = null;
  } else if (approachPos) {
    p.pos = { r: approachPos.r, c: approachPos.c };
    p.pitSide = isUnresolvedPit(st.board[approachPos.r][approachPos.c]) ? { r, c } : null;
  }
}

function computeReachability(st, pIdx = st.currentPlayer) {
  const infGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(Infinity));
  const nullGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  const p = st.players[pIdx];
  if (!p || !p.alive) {
    return { standCost: infGrid(), interactCost: infGrid(), approachFrom: nullGrid() };
  }

  const startPos = p.pos || START_POS;
  const startCell = st.board[startPos.r][startPos.c];
  const onPit = isUnresolvedPit(startCell);

  const activePitSide =
    onPit &&
    p.pitSide &&
    Math.abs(startPos.r - p.pitSide.r) + Math.abs(startPos.c - p.pitSide.c) === 1
      ? p.pitSide
      : null;

  const standCost = infGrid();
  const pq = [];

  if (onPit) {
    standCost[startPos.r][startPos.c] = 1;
    pq.push({ r: startPos.r, c: startPos.c, cost: 1 });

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

  const interactCost = infGrid();
  const approachFrom = nullGrid();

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
   8. DAMAGE, HEALING, GOALS, 1v1v1 ELIMINATION & ENDGAME RULES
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
  if (isCoopMode(st)) {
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

function eliminatePlayerInFfa(st, pIdx, reason) {
  const p = st.players[pIdx];
  if (!p || !p.alive) return;
  p.alive = false;
  p.eliminatedReason = reason;
  p.pos = null;
  p.pitSide = null;
  if (st.dm) st.dm.kills += 1;
  addLog(st, `ELIMINATED: ${p.name} is out! (${reason})`, "bad");

  // Clear pending modals owned by the eliminated player
  if (st.pending && st.pending.playerIdx === pIdx) {
    st.pending = null;
  }

  // Queue Blood Harvest recharge for DM if another adventurer still survives
  const survivors = st.players.filter(pl => pl.alive);
  if (st.dm && survivors.length > 0) {
    if (st.dm.redJoker === 0 || st.dm.blackJoker === 0) {
      st.queuedBloodHarvest = p.name;
    } else {
      addLog(st, `Blood Harvest: Both DM Jokers are already at cap (1/1).`, "sys");
    }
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
  } else if (st.mode === "dm_pve") {
    const dead = st.players.find(p => p.hp <= 0);
    if (dead) {
      st.gameOver = { result: "dm", reason: `${dead.name} fell in combat (0 HP)! The Dungeon Master claims victory.` };
      return;
    }
  } else if (st.mode === "pvp") {
    if (st.players[0].hp <= 0) {
      st.gameOver = { result: "p2", reason: "Player 1 (\u2665) was defeated! Player 2 (\u2666) wins automatically." };
      return;
    }
    if (st.players[1].hp <= 0) {
      st.gameOver = { result: "p1", reason: "Player 2 (\u2666) was defeated! Player 1 (\u2665) wins automatically." };
      return;
    }
  } else if (st.mode === "dm_pvp") {
    for (let i = 0; i < st.players.length; i++) {
      if (st.players[i].alive && st.players[i].hp <= 0) {
        eliminatePlayerInFfa(st, i, "HP depleted to 0");
      }
    }
    if (st.players.every(p => !p.alive)) {
      st.gameOver = { result: "dm", reason: "TOTAL PARTY KILL! Both adventurers perished inside the Living Dungeon." };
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
  } else if (st.mode === "pve" || st.mode === "dm_pve") {
    if (st.goals.every(g => isGoalMet(st, g))) {
      st.gameOver = {
        result: "win",
        reason: st.mode === "dm_pve"
          ? "Party Victory! Both adventurers outsmarted the Dungeon Master and escaped!"
          : "Co-op Victory! Both soldiers accomplished all doubled Game Goals and escaped."
      };
      return;
    }
    const imp = st.goals.find(g => isGoalImpossible(st, g));
    if (imp) {
      st.gameOver = {
        result: st.mode === "dm_pve" ? "dm" : "lose",
        reason: `Co-op Goal "${imp.label}" is no longer possible. ${st.mode === "dm_pve" ? "The Dungeon Master wins!" : "Expedition failed."}`
      };
      return;
    }
  } else if (st.mode === "pvp") {
    if (st.goals.every(g => isGoalMet(st, g, 0))) {
      st.gameOver = { result: "p1", reason: "Player 1 (\u2665) completed all Game Goals first and claimed victory!" };
      return;
    }
    if (st.goals.every(g => isGoalMet(st, g, 1))) {
      st.gameOver = { result: "p2", reason: "Player 2 (\u2666) completed all Game Goals first and claimed victory!" };
      return;
    }
    const p1Imp = st.goals.find(g => isGoalImpossible(st, g, 0));
    const p2Imp = st.goals.find(g => isGoalImpossible(st, g, 1));
    if (p1Imp && !p2Imp) {
      st.gameOver = { result: "p2", reason: `Sabotage! Player 1 can no longer complete "${p1Imp.label}". Player 2 (\u2666) wins!` };
      return;
    }
    if (p2Imp && !p1Imp) {
      st.gameOver = { result: "p1", reason: `Sabotage! Player 2 can no longer complete "${p2Imp.label}". Player 1 (\u2665) wins!` };
      return;
    }
    if (p1Imp && p2Imp) {
      st.gameOver = { result: "lose", reason: "Neither soldier can complete their Game Goals. Mutual defeat." };
    }
  } else if (st.mode === "dm_pvp") {
    for (let i = 0; i < st.players.length; i++) {
      if (st.players[i].alive && st.goals.every(g => isGoalMet(st, g, i))) {
        st.gameOver = {
          result: i === 0 ? "p1" : "p2",
          reason: `${st.players[i].name} (${suitSymbol(st.players[i].suit)}) survived the Living Dungeon and completed all Game Goals!`
        };
        return;
      }
    }
    for (let i = 0; i < st.players.length; i++) {
      if (!st.players[i].alive) continue;
      const imp = st.goals.find(g => isGoalImpossible(st, g, i));
      if (imp) {
        eliminatePlayerInFfa(st, i, `Goal "${imp.label}" became impossible`);
      }
    }
    if (st.players.every(p => !p.alive)) {
      st.gameOver = { result: "dm", reason: "TOTAL PARTY KILL! Neither adventurer can escape the Living Dungeon." };
      return;
    }
    // Fire queued Blood Harvest once board is clear and game continues
    if (st.queuedBloodHarvest && !st.pending && !st.gameOver) {
      const victimName = st.queuedBloodHarvest;
      st.queuedBloodHarvest = null;
      if (st.dm && (st.dm.redJoker === 0 || st.dm.blackJoker === 0)) {
        st.pending = { type: "DM_BLOOD_HARVEST", playerIdx: 2, victimName };
      }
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
  evaluateGameEnd(state);

  if (net.role === "host") {
    broadcastHostState();
  }
  syncAndRender();
}

function getNextTurnSeat(st) {
  const order = st.roundOrder;
  const curIdx = order.indexOf(st.currentPlayer);
  for (let step = 1; step <= order.length; step++) {
    const cand = order[(curIdx + step) % order.length];
    if (cand === 2) return 2;
    if (st.players[cand] && st.players[cand].alive) return cand;
  }
  return st.currentPlayer;
}

function autoAdvanceTurnIfDone(st) {
  if (st.gameOver || st.pending) return;

  // If active adventurer was eliminated in 1v1v1, advance immediately
  if (st.currentPlayer !== 2 && st.players[st.currentPlayer] && !st.players[st.currentPlayer].alive) {
    endTurnInternal(st);
    return;
  }

  if (isDmTurn(st)) {
    if (st.turn.dmActionsLeft <= 0) endTurnInternal(st);
  } else {
    if (st.turn.revealLeft === 0 && st.turn.resolveLeft === 0) endTurnInternal(st);
  }
}

function endTurnInternal(st) {
  if (st.gameOver || st.pending) return;
  st.currentPlayer = getNextTurnSeat(st);
  st.turnNumber += 1;

  if (st.currentPlayer === 2) {
    st.turn = { revealLeft: 0, resolveLeft: 0, dmActionsLeft: 1 };
    addLog(st, `--- Turn ${st.turnNumber}: Dungeon Master (\uD83C\uDCCF) stirs the labyrinth ---`, "sys");
  } else {
    st.turn = { revealLeft: 1, resolveLeft: 1, dmActionsLeft: 0 };
    const cur = st.players[st.currentPlayer];
    addLog(st, `--- Turn ${st.turnNumber}: ${cur.name} (${suitSymbol(cur.suit)}) ---`, "sys");
  }
}

function processAction(st, action) {
  if (st.gameOver) return;

  const pIdx = st.currentPlayer;
  const p = pIdx < 2 ? st.players[pIdx] : null;

  if (action.actorIdx !== undefined) {
    const expectedActor = st.pending ? st.pending.playerIdx : st.currentPlayer;
    if (action.actorIdx !== expectedActor && action.type !== "FORFEIT") return;
  }

  switch (action.type) {
    case "END_TURN": {
      if (st.pending || isDmTurn(st)) return;
      endTurnInternal(st);
      break;
    }

    case "FORFEIT": {
      const quitter = action.actorIdx ?? st.currentPlayer;
      if (st.mode === "dm_pvp") {
        if (quitter === 2) {
          st.gameOver = { result: "win", reason: "The Dungeon Master surrendered! The surviving adventurers escape." };
        } else {
          eliminatePlayerInFfa(st, quitter, "Forfeited the match");
        }
      } else if (st.mode === "dm_pve") {
        if (quitter === 2) {
          st.gameOver = { result: "win", reason: "The Dungeon Master surrendered! Party Victory!" };
        } else {
          st.gameOver = { result: "dm", reason: `${st.players[quitter].name} abandoned the dungeon. Dungeon Master wins!` };
        }
      } else if (st.mode === "pvp") {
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

    /* ---------------- DM TURN & JOKER ACTIONS ---------------- */
    case "DM_START_ACTION": {
      if (!isDmTurn(st) || st.pending || st.turn.dmActionsLeft <= 0) return;
      const mode = action.dmAction; // 'shift' | 'prowl' | 'rearm' | 'cataclysm'
      if (mode === "cataclysm" && st.dm.blackJoker <= 0) return;
      if (!hasDmTargetsFor(st, mode)) {
        addLog(st, `No valid targets available for that DM action.`, "bad");
        return;
      }
      st.pending = { type: "DM_TARGET", playerIdx: 2, dmAction: mode, selectedCells: [] };
      break;
    }

    case "DM_PASS": {
      if (!isDmTurn(st) || st.pending || st.turn.dmActionsLeft <= 0) return;
      st.dm.lastRearmedKey = null;
      st.turn.dmActionsLeft = 0;
      addLog(st, `The Dungeon Master bides time in the shadows.`, "sys");
      break;
    }

    case "DM_RED_JOKER_USE": {
      if (!st.pending || st.pending.type !== "DM_RED_JOKER_PROMPT") return;
      if (!st.dm || st.dm.redJoker <= 0) return;
      const fc = st.pending.fateCheck;
      st.dm.redJoker = 0;
      recordEvent(st, "joker", fc.r, fc.c);
      addLog(st, `RED JOKER \u2014 WICKED FATE! The Dungeon Master forces ${st.players[fc.playerIdx].name} to reshuffle and redraw!`, "bad");
      startFateCheck(st, fc.playerIdx, fc.sourceType, fc.r, fc.c, fc.retried, fc.checkId, fc.attempt + 1, true);
      break;
    }

    case "DM_RED_JOKER_PASS": {
      if (!st.pending || st.pending.type !== "DM_RED_JOKER_PROMPT") return;
      const fc = st.pending.fateCheck;
      resolveFateCheckOutcome(st, fc);
      break;
    }

    case "DM_BLOOD_HARVEST_PICK": {
      if (!st.pending || st.pending.type !== "DM_BLOOD_HARVEST") return;
      const pick = action.joker; // 'red' | 'black'
      if (pick === "red" && st.dm.redJoker === 0) {
        st.dm.redJoker = 1;
        recordEvent(st, "joker");
        addLog(st, `Blood Harvest! The Dungeon Master recharged the Red Joker (Wicked Fate).`, "bad");
        st.pending = null;
      } else if (pick === "black" && st.dm.blackJoker === 0) {
        st.dm.blackJoker = 1;
        recordEvent(st, "joker");
        addLog(st, `Blood Harvest! The Dungeon Master recharged the Black Joker (Cataclysm).`, "bad");
        st.pending = null;
      }
      break;
    }

    /* ---------------- BOARD CELL CLICK ---------------- */
    case "CELL_CLICK": {
      const { r, c, pitConfirmed } = action;
      if (st.pending) {
        if (st.pending.type === "SCROLL_TARGET") handleScrollTargetClick(st, r, c);
        else if (st.pending.type === "DM_TARGET") handleDmTargetClick(st, r, c);
        return;
      }

      if (isDmTurn(st) || !p || !p.alive) return;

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
          addLog(st, `${p.name} equipped the Magic Shield (K\u2660)!`, "good");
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
      const fc = st.pending;
      // Living Dungeon: DM gets a Red Joker reaction right after player finishes check
      if (isDmMode(st) && st.dm && st.dm.redJoker > 0 && !fc.dmReacted) {
        st.pending = { type: "DM_RED_JOKER_PROMPT", playerIdx: 2, fateCheck: fc };
        return;
      }
      resolveFateCheckOutcome(st, fc);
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
      startFateCheck(st, fc.playerIdx, fc.sourceType, fc.r, fc.c, true, fc.checkId, fc.attempt + 1, fc.dmReacted);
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
          addLog(st, `${actor.name} equipped the Magic Shield (K\u2660)!`, "good");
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
      if (action.give && st.players[otherIdx] && st.players[otherIdx].alive) {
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
      if (st.pending || isDmTurn(st) || !p || !p.alive) return;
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
        const livingTargets = st.players.filter(pl => pl.alive);
        if (livingTargets.length <= 1) {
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
      if (!st.players[targetIdx] || !st.players[targetIdx].alive) return;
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
      if (st.pending && ["SCROLL_TARGET", "HEALTH_SCROLL_TARGET", "DM_TARGET"].includes(st.pending.type)) {
        st.pending = null;
      }
      break;
    }

    case "OPEN_TRADE": {
      if (st.pending || !isCoopMode(st) || isDmTurn(st) || st.turn.resolveLeft <= 0) return;
      st.pending = { type: "TRADE_MODAL", playerIdx: pIdx };
      break;
    }

    case "EXECUTE_TRADE": {
      if (!st.pending || st.pending.type !== "TRADE_MODAL") return;
      const itemKey = action.itemKey;
      const other = st.players[1 - pIdx];
      if (!other || !other.alive || !p.inv[itemKey] || other.inv[itemKey]) return;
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
   10. REVEAL, FATE CHECK, SPELL SCROLLS & DM LIVING DUNGEON EXECUTION
   ============================================================================ */
function revealCardAt(st, pIdx, r, c, viaForesight) {
  const cell = st.board[r][c];
  const card = cell.card;
  const meta = getCardMeta(card.suit, card.rank);
  const p = st.players[pIdx];

  card.state = meta.autoResolve ? "resolved" : "revealed";
  addLog(
    st,
    `${p.name} ${viaForesight ? "used Foresight to reveal" : "revealed"} ${card.rank}${suitSymbol(card.suit)} \u2014 ${meta.name}.`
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
    st.pending = { type: "PICKUP_PROMPT", playerIdx: pIdx, r, c, kind: "shield", label: "Magic Shield (K\u2660)" };
  }
}

function startFateCheck(st, pIdx, sourceType, r, c, retried = false, existingCheckId = null, attempt = 1, dmReacted = false) {
  const p = st.players[pIdx];
  const count = sourceType === "spike" ? 2 : 1;
  const drawn = drawFateCards(count);
  const sum = drawn.reduce((a, b) => a + b, 0);

  let isSuccess = false;
  let outcomeText = "";
  let title = "Fate Check";

  if (sourceType === "spike") {
    title = "Spike Trap \u2014 Fate Check (2 Cards)";
    isSuccess = sum % 2 === 1;
    outcomeText = isSuccess
      ? `Total ${sum} (Odd) \u2014 Trap Disarmed Safely!`
      : `Total ${sum} (Even) \u2014 Trap Triggered! Suffer -2 HP, then Resolved.`;
  } else if (sourceType === "chest" || sourceType === "bonus_chest") {
    title = sourceType === "bonus_chest" ? "Bonus Treasure Chest \u2014 Fate Check" : "Treasure Chest \u2014 Fate Check";
    const v = drawn[0];
    if (v === 6) { isSuccess = true; outcomeText = "Drew 6 \u2014 Found a Rusty Key (J)!"; }
    else if (v === 7) { isSuccess = true; outcomeText = "Drew 7 \u2014 Found a Magic Rope (Q)!"; }
    else if (v === 8) { isSuccess = true; outcomeText = "Drew 8 \u2014 Found a Retry Potion (K)!"; }
    else if (v === 9) { isSuccess = false; outcomeText = "Drew 9 \u2014 EXPLOSION TRAP! Suffer -2 HP!"; }
    else { isSuccess = true; outcomeText = "Drew 10 \u2014 Health Scroll (+2 HP immediately)!"; }
  } else if (sourceType === "fountain") {
    title = "Fickle Fountain \u2014 Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 1;
    outcomeText = isSuccess ? `Drew ${v} (Odd) \u2014 Restorative Waters! Restore +2 HP.` : `Drew ${v} (Even) \u2014 Poisoned Waters! Suffer -1 HP.`;
  } else if (sourceType === "slime") {
    title = "Combat vs. Slime \u2014 Fate Check";
    const v = drawn[0];
    isSuccess = v !== 7;
    outcomeText = isSuccess ? `Drew ${v} \u2014 Victory! Slime defeated.` : `Drew 7 \u2014 Acid Burn! Suffer -1 HP; Slime remains.`;
  } else if (sourceType === "skeleton") {
    title = "Combat vs. Skeleton \u2014 Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 1;
    outcomeText = isSuccess ? `Drew ${v} (Odd) \u2014 Victory! Skeleton shattered.` : `Drew ${v} (Even) \u2014 Dagger Strike! Suffer -1 HP; Skeleton remains.`;
  } else if (sourceType === "troll") {
    title = "Combat vs. Swamp Troll \u2014 Fate Check";
    const v = drawn[0];
    isSuccess = v % 2 === 0;
    outcomeText = isSuccess
      ? `Drew ${v} (Even) \u2014 Victory! Swamp Troll slain + Bonus Treasure Chest!`
      : `Drew ${v} (Odd) \u2014 Crushing Mace! Suffer -2 HP; Swamp Troll remains.`;
  } else if (sourceType === "dragon") {
    title = "Boss Combat vs. Undead Dragon \u2014 Fate Check";
    const v = drawn[0];
    isSuccess = v === 7;
    outcomeText = isSuccess
      ? `Drew 7 \u2014 MIRACLE! Undead Dragon slain + Bonus Blessing (Full 5 HP)!`
      : `Drew ${v} \u2014 Acid Flame Breath! Suffer -3 HP; Dragon remains.`;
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
    dmReacted,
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
      addLog(st, `${p.name} drank from the Fickle Fountain (drew ${fc.drawn[0]}) \u2014 Healed!`, "good");
      healPlayer(st, fc.playerIdx, 2);
    } else {
      addLog(st, `${p.name} drank from the Fickle Fountain (drew ${fc.drawn[0]}) \u2014 Poisoned!`, "bad");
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
    const other = st.players[1 - fc.playerIdx];
    const otherAlive = Boolean(other && other.alive);
    if (v === 10) {
      if (otherAlive && p.hp === 5) {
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
    } else if (otherAlive && !other.inv[loot.key]) {
      st.pending = {
        type: "DUPLICATE_ITEM_PROMPT",
        playerIdx: fc.playerIdx,
        itemKey: loot.key,
        itemName: loot.name
      };
    } else {
      addLog(st, `${p.name} drew duplicate ${loot.name} \u2014 item vanished.`);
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

function swapBoardRoomsWithTokens(st, r1, c1, r2, c2) {
  const tmp = st.board[r1][c1];
  st.board[r1][c1] = st.board[r2][c2];
  st.board[r2][c2] = tmp;

  for (const pl of st.players) {
    if (!pl.alive || !pl.pos) continue;
    if (pl.pos.r === r1 && pl.pos.c === c1) {
      pl.pos = { r: r2, c: c2 };
    } else if (pl.pos.r === r2 && pl.pos.c === c2) {
      pl.pos = { r: r1, c: c1 };
    }
    if (
      pl.pitSide &&
      (!isUnresolvedPit(st.board[pl.pos.r][pl.pos.c]) ||
        Math.abs(pl.pos.r - pl.pitSide.r) + Math.abs(pl.pos.c - pl.pitSide.c) !== 1)
    ) {
      pl.pitSide = null;
    }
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
    swapBoardRoomsWithTokens(st, first.r, first.c, r, c);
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
    addLog(st, `${p.name} cast a Defeat Scroll \u2014 ${meta.name} vanquished instantly!`, "good");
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

/* ---------------- DM GUARDRAIL VALIDATORS & EXECUTORS ---------------- */
function isValidShiftPair(st, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return false;
  if (Math.abs(r1 - r2) + Math.abs(c1 - c2) > 2) return false;
  const a = st.board[r1][c1];
  const b = st.board[r2][c2];
  if (a.type !== "card" || b.type !== "card") return false;
  if (a.card.state !== "hidden" || b.card.state !== "hidden") return false;
  // Exit (AS) is anchored in bedrock
  if ((a.card.rank === "A" && a.card.suit === "S") || (b.card.rank === "A" && b.card.suit === "S")) return false;
  // Dead Ends (4) cannot be shifted directly adjacent to Start Altar (X)
  if (a.card.rank === "4" && isAdjacentToStart(r2, c2)) return false;
  if (b.card.rank === "4" && isAdjacentToStart(r1, c1)) return false;
  return true;
}

function isValidCataclysmPair(st, r1, c1, r2, c2) {
  if (r1 === r2 && c1 === c2) return false;
  const a = st.board[r1][c1];
  const b = st.board[r2][c2];
  if (a.type !== "card" || b.type !== "card") return false;
  // Dead Ends (4) cannot be dropped directly adjacent to Start Altar (X)
  if (a.card.rank === "4" && isAdjacentToStart(r2, c2)) return false;
  if (b.card.rank === "4" && isAdjacentToStart(r1, c1)) return false;
  return true;
}

function getValidProwlDestinations(st, mr, mc) {
  const res = [];
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of dirs) {
    const nr = mr + dr, nc = mc + dc;
    if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
    if (isTileOccupied(st, nr, nc)) continue;
    const cell = st.board[nr][nc];
    if (cell.type === "empty" || (cell.type === "card" && cell.card.state === "resolved")) {
      res.push({ r: nr, c: nc });
    }
  }
  return res;
}

function getValidDmTargets(st, dmAction, selectedCells = []) {
  const list = [];

  if (dmAction === "shift") {
    if (selectedCells.length === 0) {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          let hasPartner = false;
          for (let r2 = 0; r2 < ROWS && !hasPartner; r2++) {
            for (let c2 = 0; c2 < COLS; c2++) {
              if (isValidShiftPair(st, r, c, r2, c2)) { hasPartner = true; break; }
            }
          }
          if (hasPartner) list.push({ r, c });
        }
      }
    } else {
      const f = selectedCells[0];
      list.push(f);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (isValidShiftPair(st, f.r, f.c, r, c)) list.push({ r, c });
        }
      }
    }
    return list;
  }

  if (dmAction === "prowl") {
    if (selectedCells.length === 0) {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const cell = st.board[r][c];
          if (cell.type !== "card" || cell.card.state !== "revealed") continue;
          const meta = getCardMeta(cell.card.suit, cell.card.rank);
          if (meta.isMonster && meta.kind !== "dragon" && getValidProwlDestinations(st, r, c).length > 0) {
            list.push({ r, c });
          }
        }
      }
    } else {
      const f = selectedCells[0];
      list.push(f, ...getValidProwlDestinations(st, f.r, f.c));
    }
    return list;
  }

  if (dmAction === "rearm") {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = st.board[r][c];
        if (cell.type !== "card") continue;
        if (cell.card.rank !== "2" || cell.card.state !== "resolved") continue;
        if (isTileOccupied(st, r, c)) continue;
        if (st.dm && st.dm.lastRearmedKey === `${r},${c}`) continue;
        list.push({ r, c });
      }
    }
    return list;
  }

  if (dmAction === "cataclysm") {
    if (selectedCells.length === 0) {
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          let hasPartner = false;
          for (let r2 = 0; r2 < ROWS && !hasPartner; r2++) {
            for (let c2 = 0; c2 < COLS; c2++) {
              if (isValidCataclysmPair(st, r, c, r2, c2)) { hasPartner = true; break; }
            }
          }
          if (hasPartner) list.push({ r, c });
        }
      }
    } else {
      const f = selectedCells[0];
      list.push(f);
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          if (isValidCataclysmPair(st, f.r, f.c, r, c)) list.push({ r, c });
        }
      }
    }
    return list;
  }

  return list;
}

function hasDmTargetsFor(st, dmAction) {
  return getValidDmTargets(st, dmAction, []).length > 0;
}

function handleDmTargetClick(st, r, c) {
  const pend = st.pending;
  const valid = getValidDmTargets(st, pend.dmAction, pend.selectedCells);
  if (!valid.some(t => t.r === r && t.c === c)) return;

  // Single-click action: Re-Arm Spike Trap
  if (pend.dmAction === "rearm") {
    st.board[r][c].card.state = "revealed";
    st.dm.lastRearmedKey = `${r},${c}`;
    st.dm.actionsTaken += 1;
    st.turn.dmActionsLeft = 0;
    st.pending = null;
    recordEvent(st, "dm_rumble", r, c, [{ r, c }]);
    addLog(st, `The Dungeon Master re-armed a Spike Trap!`, "bad");
    return;
  }

  // Two-click actions: Shift, Prowl, Cataclysm
  if (pend.selectedCells.length === 0) {
    pend.selectedCells.push({ r, c });
    return;
  }

  const first = pend.selectedCells[0];
  if (first.r === r && first.c === c) {
    pend.selectedCells = [];
    return;
  }

  if (pend.dmAction === "shift") {
    if (!isValidShiftPair(st, first.r, first.c, r, c)) return;
    const tmp = st.board[first.r][first.c];
    st.board[first.r][first.c] = st.board[r][c];
    st.board[r][c] = tmp;
    st.dm.lastRearmedKey = null;
    st.dm.actionsTaken += 1;
    st.turn.dmActionsLeft = 0;
    st.pending = null;
    recordEvent(st, "dm_rumble", r, c, [first, { r, c }]);
    addLog(st, `Stone grinds in the dark \u2014 the Dungeon Master shifted two hidden chambers!`, "sys");
    return;
  }

  if (pend.dmAction === "prowl") {
    const mCard = st.board[first.r][first.c].card;
    const meta = getCardMeta(mCard.suit, mCard.rank);
    const tmp = st.board[first.r][first.c];
    st.board[first.r][first.c] = st.board[r][c];
    st.board[r][c] = tmp;
    st.dm.lastRearmedKey = null;
    st.dm.actionsTaken += 1;
    st.turn.dmActionsLeft = 0;
    st.pending = null;
    recordEvent(st, "dm_rumble", r, c, [first, { r, c }]);
    addLog(st, `Wandering Monster! The ${meta.name} prowled into an adjacent corridor!`, "bad");
    return;
  }

  if (pend.dmAction === "cataclysm") {
    if (!isValidCataclysmPair(st, first.r, first.c, r, c)) return;
    swapBoardRoomsWithTokens(st, first.r, first.c, r, c);
    st.dm.blackJoker = 0;
    st.dm.lastRearmedKey = null;
    st.dm.actionsTaken += 1;
    st.turn.dmActionsLeft = 0;
    st.pending = null;
    recordEvent(st, "joker", r, c, [first, { r, c }]);
    addLog(st, `BLACK JOKER \u2014 CATACLYSM! The Dungeon Master tore open the dungeon and swapped two rooms!`, "bad");
  }
}

/* ============================================================================
   11. ONLINE P2P (PEERJS - 1 TO 2 GUESTS + FOG-OF-WAR SANITIZATION)
   ============================================================================ */
function getRequiredSeats(mode) {
  if (mode === "solo") return [0];
  if (isDmMode(mode)) return [0, 1, 2];
  return [0, 1];
}

function sanitizeStateForSeat(st, seat) {
  if (!st || seat === 2) return st;
  const clone = JSON.parse(JSON.stringify(st));
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = clone.board[r][c];
      if (cell.type === "card" && cell.card.state === "hidden") {
        cell.card = { suit: "?", rank: "?", state: "hidden" };
      }
    }
  }
  return clone;
}

function broadcastHostState() {
  if (net.role !== "host" || !state) return;
  for (const entry of net.conns) {
    if (entry.conn && entry.conn.open) {
      entry.conn.send({ type: "STATE", state: sanitizeStateForSeat(state, entry.seat) });
    }
  }
}

function getTakenSeatsOnHost() {
  const taken = new Set([net.mySeat]);
  for (const entry of net.conns) taken.add(entry.seat);
  return taken;
}

function renderHostRoster() {
  const rosterEl = document.getElementById("host-roster");
  const statusEl = document.getElementById("host-status");
  if (!rosterEl || !statusEl) return;

  const seats = getRequiredSeats(lobbyConfig.mode);
  const neededGuests = seats.length - 1;
  rosterEl.innerHTML = seats.map((s) => {
    const isHostSeat = net.mySeat === s;
    const hasGuest = net.conns.some(e => e.seat === s);
    const filled = isHostSeat || hasGuest;
    const tag = isHostSeat ? "HOST" : hasGuest ? "CONNECTED" : "OPEN";
    return `
      <div class="roster-slot ${filled ? "filled" : ""}">
        <strong>${seatLabel(s)}</strong>
        <span>${tag}</span>
      </div>
    `;
  }).join("");

  if (!net.roomCode) return;
  if (net.conns.length >= neededGuests) {
    statusEl.textContent = `All ${seats.length} seats filled! Click 'Enter The Dungeon'.`;
  } else {
    const rem = neededGuests - net.conns.length;
    statusEl.textContent = `Room ${net.roomCode} ready \u2014 waiting for ${rem} more player(s)...`;
  }
}

function reassignHostSeat(newSeat) {
  if (net.role !== "host") return;
  const seats = getRequiredSeats(lobbyConfig.mode);
  if (!seats.includes(newSeat)) newSeat = 0;

  const prevHostSeat = net.mySeat;
  net.mySeat = newSeat;
  lobbyConfig.hostSeat = newSeat;

  // If a connected guest was sitting in newSeat, swap them to prevHostSeat
  const colliding = net.conns.find(e => e.seat === newSeat);
  if (colliding) {
    colliding.seat = prevHostSeat;
    if (colliding.conn && colliding.conn.open) {
      colliding.conn.send({ type: "SEAT_ASSIGNED", seat: colliding.seat, mode: lobbyConfig.mode });
    }
  }
  renderHostRoster();
}

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" }
  ],
  iceCandidatePoolSize: 4
};

// Optional: paste your free Metered Open Relay credentials URL here for 4G/strict-NAT relay:
// e.g. "https://yourapp.metered.live/api/v1/turn/credentials?apiKey=YOUR_KEY"
const TURN_CREDENTIALS_URL = "";
let cachedIceConfig = null;

async function getIceConfig() {
  if (cachedIceConfig) return cachedIceConfig;
  if (TURN_CREDENTIALS_URL) {
    try {
      const res = await fetch(TURN_CREDENTIALS_URL);
      if (res.ok) {
        const turnServers = await res.json();
        if (Array.isArray(turnServers) && turnServers.length > 0) {
          cachedIceConfig = {
            iceServers: [...ICE_CONFIG.iceServers, ...turnServers],
            iceCandidatePoolSize: 4
          };
          return cachedIceConfig;
        }
      }
    } catch (err) {
      console.warn("[SDD P2P] TURN fetch failed, falling back to STUN:", err);
    }
  }
  cachedIceConfig = ICE_CONFIG;
  return cachedIceConfig;
}

function safeSend(conn, payload) {
  if (!conn) return;
  if (conn.open) {
    try { conn.send(payload); } catch (e) { console.warn("[SDD P2P] send error:", e); }
    return;
  }
  conn.once("open", () => {
    try { conn.send(payload); } catch (e) { console.warn("[SDD P2P] queued send error:", e); }
  });
}

function cleanupPeer() {
  if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
  if (net.connectTimer) { clearTimeout(net.connectTimer); net.connectTimer = null; }
  if (net.conn) { try { net.conn.close(); } catch {} }
  for (const entry of net.conns) {
    try { entry.conn.close(); } catch {}
  }
  if (net.peer) { try { net.peer.destroy(); } catch {} }
  net = {
    role: "local",
    mySeat: 0,
    peer: null,
    conn: null,
    conns: [],
    roomCode: null,
    connected: false,
    welcomed: false,
    helloTimer: null,
    connectTimer: null
  };
}

async function initHostRoom() {
  cleanupPeer();
  if (typeof Peer === "undefined") {
    document.getElementById("host-status").textContent = "PeerJS library failed to load. Check internet/adblocker.";
    return;
  }

  const code = "SDD-" + (1000 + cryptoRandInt(9000));
  net.role = "host";
  net.mySeat = isDmMode(lobbyConfig.mode) ? Number(lobbyConfig.hostSeat) : 0;
  net.roomCode = code;

  document.getElementById("host-room-code").textContent = code;
  document.getElementById("host-status").textContent = "[1/2] Connecting to PeerJS signaling server...";
  renderHostRoster();

  const iceCfg = await getIceConfig();
  if (net.role !== "host" || net.roomCode !== code) return;

  const peer = new Peer(code, {
    pingInterval: 5000,
    config: iceCfg
  });
  net.peer = peer;

  peer.on("open", () => {
    renderHostRoster();
  });

  peer.on("disconnected", () => {
    if (!peer.destroyed) {
      document.getElementById("host-status").textContent = "Signaling hiccup - reconnecting room...";
      setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 1000);
    }
  });

  peer.on("connection", (conn) => {
    const registerOrReply = (preferredSeat) => {
      let existing = net.conns.find(e => e.conn === conn);
      if (existing) {
        safeSend(conn, { type: "WELCOME", seat: existing.seat, mode: lobbyConfig.mode });
        if (state) safeSend(conn, { type: "STATE", state: sanitizeStateForSeat(state, existing.seat) });
        return;
      }

      const seats = getRequiredSeats(lobbyConfig.mode);
      const taken = getTakenSeatsOnHost();
      const openSeats = seats.filter(s => !taken.has(s));

      if (openSeats.length === 0) {
        safeSend(conn, { type: "ROOM_FULL" });
        setTimeout(() => { try { conn.close(); } catch {} }, 350);
        return;
      }

      const pref = preferredSeat === "auto" || preferredSeat === undefined ? null : Number(preferredSeat);
      const assignedSeat = pref !== null && openSeats.includes(pref) ? pref : openSeats[0];

      const entry = { conn, seat: assignedSeat };
      net.conns.push(entry);
      net.connected = net.conns.length > 0;
      safeSend(conn, { type: "WELCOME", seat: assignedSeat, mode: lobbyConfig.mode });
      renderHostRoster();

      if (state) {
        safeSend(conn, { type: "STATE", state: sanitizeStateForSeat(state, assignedSeat) });
      }
    };

    conn.on("data", (msg) => {
      if (!msg) return;
      if (msg.type === "HELLO") {
        registerOrReply(msg.preferredSeat);
        return;
      }
      if (msg.type === "ACTION" && state) {
        const entry = net.conns.find(e => e.conn === conn);
        if (!entry) return;
        msg.action.actorIdx = entry.seat;
        dispatchAction(msg.action);
      }
    });

    conn.on("error", (err) => {
      console.warn("[SDD Host] conn error:", err);
    });

    conn.on("close", () => {
      const idx = net.conns.findIndex(e => e.conn === conn);
      if (idx !== -1) {
        const dropped = net.conns.splice(idx, 1)[0];
        net.connected = net.conns.length > 0;
        renderHostRoster();
        if (state && !state.gameOver) {
          addLog(state, `${seatLabel(dropped.seat)} disconnected.`, "bad");
          syncAndRender();
        }
      }
    });
  });

  peer.on("error", (err) => {
    document.getElementById("host-status").textContent = `Host error (${err.type}). Try toggling Host again.`;
  });
}

async function joinHostRoom(rawCode) {
  const code = rawCode.trim().toUpperCase();
  if (!code) return;
  cleanupPeer();

  const statusEl = document.getElementById("join-status");
  if (typeof Peer === "undefined") {
    statusEl.textContent = "PeerJS library failed to load. Check internet/adblocker.";
    return;
  }

  net.role = "guest";
  net.roomCode = code;
  statusEl.textContent = `[1/3] Connecting to PeerJS signaling server...`;

  const iceCfg = await getIceConfig();
  if (net.role !== "guest" || net.roomCode !== code) return;

  const peer = new Peer(undefined, {
    pingInterval: 5000,
    config: iceCfg
  });
  net.peer = peer;

  net.connectTimer = setTimeout(() => {
    if (!net.welcomed && net.role === "guest") {
      statusEl.textContent = `Timed out joining ${code}. Check Host tab is open, disable VPN, or add TURN for mobile 4G.`;
    }
  }, 15000);

  peer.on("open", () => {
    statusEl.textContent = `[2/3] Opening WebRTC channel to ${code}...`;
    const conn = peer.connect(code, { reliable: true, serialization: "json" });
    net.conn = conn;

    const sendHello = () => {
      if (net.welcomed || !conn.open) return;
      conn.send({ type: "HELLO", preferredSeat: lobbyConfig.joinPreferredSeat });
    };

    conn.on("open", () => {
      net.connected = true;
      statusEl.textContent = `[3/3] WebRTC open - requesting seat from Host...`;
      sendHello();
      if (net.helloTimer) clearInterval(net.helloTimer);
      net.helloTimer = setInterval(() => {
        if (net.welcomed || !conn.open) {
          clearInterval(net.helloTimer);
          net.helloTimer = null;
          return;
        }
        sendHello();
      }, 1200);
    });

    conn.on("iceStateChanged", (iceState) => {
      if (iceState === "failed" || iceState === "disconnected") {
        statusEl.textContent = `WebRTC ICE ${iceState} (NAT/VPN/4G firewall blocked direct P2P).`;
      }
    });

    conn.on("error", (err) => {
      statusEl.textContent = `Channel error (${err.type || err}).`;
    });

    conn.on("data", (msg) => {
      if (!msg) return;
      if (msg.type === "ROOM_FULL") {
        if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
        if (net.connectTimer) { clearTimeout(net.connectTimer); net.connectTimer = null; }
        statusEl.textContent = "Room is full! All seats are already taken.";
        net.connected = false;
        return;
      }
      if (msg.type === "WELCOME" || msg.type === "SEAT_ASSIGNED") {
        net.welcomed = true;
        if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
        if (net.connectTimer) { clearTimeout(net.connectTimer); net.connectTimer = null; }
        net.mySeat = msg.seat;
        statusEl.textContent = `Connected as ${seatLabel(msg.seat)}! Waiting for Host to start...`;
        return;
      }
      if (msg.type === "STATE") {
        net.welcomed = true;
        if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
        if (net.connectTimer) { clearTimeout(net.connectTimer); net.connectTimer = null; }
        state = msg.state;
        showScreen("game-screen");
        syncAndRender();
      }
    });

    conn.on("close", () => {
      net.connected = false;
      net.welcomed = false;
      if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
      statusEl.textContent = "Disconnected from Host.";
    });
  });

  peer.on("error", (err) => {
    if (net.connectTimer) { clearTimeout(net.connectTimer); net.connectTimer = null; }
    if (err.type === "peer-unavailable") {
      statusEl.textContent = `Room ${code} not found. Verify the Host tab is open and code matches.`;
    } else {
      statusEl.textContent = `Failed to connect (${err.type}). Check the room code or network.`;
    }
  });
}

function getLocalActorIdx() {
  if (net.role === "host" || net.role === "guest") return net.mySeat;
  if (!state) return 0;
  return state.pending ? state.pending.playerIdx : state.currentPlayer;
}

function canLocalAct(expectedIdx) {
  if (!state || state.gameOver) return false;
  if (net.role === "local") return true;
  return net.mySeat === expectedIdx;
}

function isDmSightActive() {
  if (!state || !isDmMode(state)) return false;
  if (net.role !== "local") return net.mySeat === 2;
  if (clientFx.hotseatView === "dm") return true;
  if (clientFx.hotseatView === "player") return false;
  return isDmTurn(state) || Boolean(state.pending && state.pending.playerIdx === 2);
}

/* ============================================================================
   12. VISUAL DIFF ENGINE (FLIPS, COMBAT FX, RUMBLE TELLS, DAMAGE & HEAL SFX)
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
    clientFx.rumbleCells.clear();
    clientFx.animatedFateKey = null;
    clientFx.lastPlayedGameOverId = null;
    for (let i = 0; i < 10; i++) AudioEngine.playDeal(i * 0.045);
    setTimeout(() => {
      if (clientFx.dealingGameId === state?.gameId) {
        clientFx.dealingGameId = null;
      }
    }, 1100);
  } else {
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

    let shakeBoard = false;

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
      } else if (ev.type === "dm_rumble") {
        AudioEngine.playRumble();
        shakeBoard = true;
        triggerRumbleCells(ev.cells);
      } else if (ev.type === "joker") {
        AudioEngine.playJoker();
        shakeBoard = true;
        triggerRumbleCells(ev.cells);
      }
    }

    for (let i = 0; i < state.players.length; i++) {
      const oldP = prevSnapshot.players[i];
      const newP = state.players[i];
      if (!oldP) continue;
      if (oldP.shield && !newP.shield) {
        AudioEngine.playShieldBreak();
        clientFx.panelFx[i] = { type: "shield", text: "BLOCKED!" };
        shakeBoard = true;
      } else if (newP.hp < oldP.hp) {
        const diff = oldP.hp - newP.hp;
        AudioEngine.playDamage();
        clientFx.panelFx[i] = { type: "dmg", text: `-${diff} HP` };
        shakeBoard = true;
      } else if (newP.hp > oldP.hp) {
        const diff = newP.hp - oldP.hp;
        AudioEngine.playHeal();
        clientFx.panelFx[i] = { type: "heal", text: newP.hp === 5 && diff >= 3 ? "FULL HP!" : `+${diff} HP` };
      }
    }

    if (shakeBoard) {
      const stage = document.getElementById("board-stage");
      if (stage) {
        stage.classList.remove("shake");
        void stage.offsetWidth;
        stage.classList.add("shake");
      }
    }

    if (state.gameOver && clientFx.lastPlayedGameOverId !== state.gameId) {
      clientFx.lastPlayedGameOverId = state.gameId;
      const isDefeat =
        state.gameOver.result === "lose" ||
        (state.gameOver.result === "dm" && net.role !== "local" && net.mySeat !== 2);
      if (isDefeat) AudioEngine.playDefeat();
      else AudioEngine.playVictory();
    }
  }

  prevSnapshot = cloneSnapshot(state);
  renderAll();
}

function triggerRumbleCells(cells) {
  clientFx.rumbleCells.clear();
  if (!Array.isArray(cells)) return;
  for (const pos of cells) {
    clientFx.rumbleCells.add(`${pos.r},${pos.c}`);
  }
  setTimeout(() => {
    clientFx.rumbleCells.clear();
    document.querySelectorAll(".cell.dm-rumble").forEach(el => el.classList.remove("dm-rumble"));
  }, 1300);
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
  renderDmPanel();
  renderTurnBar();
  renderDungeonGrid();
  renderLog();
  renderModal();
}

function renderTopBar() {
  const modeLabels = {
    solo: "SOLO",
    pve: "CO-OP 2P",
    pvp: "PVP 2P",
    dm_pve: "2v1 CO-OP vs. DM",
    dm_pvp: "1v1v1 FFA vs. DM"
  };
  document.getElementById("mode-badge").textContent = modeLabels[state.mode] || "SOLO";

  const netBadge = document.getElementById("net-badge");
  if (state.mode !== "solo") {
    netBadge.classList.remove("hidden");
    netBadge.textContent =
      net.role === "local" ? "HOTSEAT" :
      `${net.role.toUpperCase()} (${net.roomCode}) \u2022 ${seatLabel(net.mySeat)}`;
  } else {
    netBadge.classList.add("hidden");
  }

  // Hotseat DM Sight toggle (shown only in Local Hotseat 3P modes)
  const hsWrap = document.getElementById("hotseat-view-wrap");
  if (hsWrap) {
    const showHs = net.role === "local" && isDmMode(state);
    hsWrap.classList.toggle("hidden", !showHs);
    hsWrap.querySelectorAll(".hs-view-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.hsView === clientFx.hotseatView);
    });
  }

  const banner = document.getElementById("goal-banner");
  banner.innerHTML = `<strong style="color:var(--gold-bright);font-family:'Cinzel',serif;font-size:12px;">Orders [${state.goalCode}]:</strong>`;
  for (const g of state.goals) {
    const chip = document.createElement("span");
    chip.className = "goal-chip";
    if (isCompetitiveMode(state)) {
      chip.textContent = g.label;
    } else {
      const prog = getGoalProgress(state, g, 0);
      const met = isGoalMet(state, g, 0);
      if (met) chip.classList.add("done");
      if (prog === -1) chip.classList.add("failed");
      const suffix = g.type === "never_lose_hp"
        ? (prog === -1 ? " \u2717" : " \u2713")
        : ` (${Math.min(prog, g.target)}/${g.target})`;
      chip.textContent = g.label + suffix;
    }
    banner.appendChild(chip);
  }

  // Scroll or DM Targeting Banner
  const sb = document.getElementById("scroll-banner");
  const sbText = document.getElementById("scroll-banner-text");
  if (state.pending && state.pending.type === "SCROLL_TARGET" && canLocalAct(state.pending.playerIdx)) {
    const textMap = {
      defeat: "Defeat Scroll: Select any revealed enemy on the board (except Undead Dragon).",
      disable_spike: "Disable Spike Trap Scroll: Select any revealed Spike Trap to disarm instantly.",
      foresight: "Foresight Scroll: Select any face-down Dungeon Card to reveal (does not use Reveal).",
      swap: state.pending.selectedCells.length === 0
        ? "Swap Scroll: Select the FIRST Dungeon Card to swap."
        : "Swap Scroll: Select the SECOND Dungeon Card to exchange positions."
    };
    sbText.textContent = textMap[state.pending.scrollType];
    sb.classList.remove("hidden");
  } else if (state.pending && state.pending.type === "DM_TARGET" && canLocalAct(2)) {
    const picked = state.pending.selectedCells.length > 0;
    const dmMap = {
      shift: !picked
        ? "Shift the Labyrinth: Select FIRST face-down room (Exit anchored; Dead Ends cannot touch Altar)."
        : "Shift the Labyrinth: Select SECOND face-down room within 2 steps to swap.",
      prowl: !picked
        ? "Wandering Monster (Prowl): Select a revealed Slime, Skeleton, or Swamp Troll."
        : "Wandering Monster (Prowl): Select an adjacent unoccupied Resolved or Cleared tile.",
      rearm: "Re-Arm Spike Trap: Select any unoccupied Resolved Spike Trap (cannot repeat last turn's trap).",
      cataclysm: !picked
        ? "BLACK JOKER \u2014 Cataclysm: Select ANY FIRST Dungeon Card on the board."
        : "BLACK JOKER \u2014 Cataclysm: Select ANY SECOND Dungeon Card to swap (no Dead End touching Altar)."
    };
    sbText.textContent = dmMap[state.pending.dmAction];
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
      <h4>${rank}${sym} \u2014 ${meta.name}</h4>
      <p>${meta.desc}</p>
    </div>
  `;
}

function renderPlayerPanel(idx, elId) {
  const p = state.players[idx];
  const el = document.getElementById(elId);
  const isActive = state.currentPlayer === idx && !state.gameOver && p.alive;
  el.classList.toggle("active-turn", isActive);
  el.classList.toggle("eliminated", !p.alive);

  const sym = suitSymbol(p.suit);
  const suitCls = p.suit === "H" ? "suit-red" : "suit-blue";
  const dCls = p.suit === "D" ? "diamonds" : "";

  let hpHtml = "";
  if (p.shield) {
    hpHtml += `
      <div class="hp-card-wrap shield-slot" title="Magic Shield (K\u2660): Absorbs 1 instance of HP damage">
        <div class="hp-card-face">
          <img src="${getArtUrl("magic_shield")}" alt="Shield" onerror="sddArtFallback(this,'magic_shield')" />
          <span class="shield-tag">K\u2660</span>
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
  if (isCompetitiveMode(state)) {
    pvpGoalsHtml = `<div><div class="section-label">Competitive Progress</div><div class="pvp-goals-box">`;
    for (const g of state.goals) {
      const prog = getGoalProgressForPlayer(state, g, idx);
      const met = isGoalMet(state, g, idx);
      const badge = g.type === "never_lose_hp"
        ? (prog === -1 ? "\u2717 Failed" : "\u2713 Intact")
        : `${Math.min(prog, g.target)}/${g.target}`;
      pvpGoalsHtml += `<div class="goal-chip ${met ? "done" : prog === -1 ? "failed" : ""}">${g.label} (${badge})</div>`;
    }
    pvpGoalsHtml += `</div></div>`;
  }

  const trophyNames = { slime: "Slime (10)", skeleton: "Skeleton (J)", troll: "Swamp Troll (Q)", dragon: "Undead Dragon (K\u2663)" };
  const trophiesHtml = p.trophies.length
    ? p.trophies.map(t => `<span class="trophy-tag">${trophyNames[t]}</span>`).join("")
    : `<span style="color:var(--muted);font-style:italic;font-size:13px;">None claimed</span>`;

  const statusBadge = !p.alive
    ? `<span class="badge elim-badge">OUT</span>`
    : isActive ? `<span class="badge">ACTIVE</span>` : "";

  el.innerHTML = `
    <div class="player-header">
      <h3 class="${suitCls}">${p.name} (${sym})</h3>
      ${statusBadge}
    </div>
    ${!p.alive ? `<div style="font-size:12.5px;color:#fca5a5;font-style:italic;">Eliminated: ${p.eliminatedReason || "Defeated"}</div>` : ""}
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
      <strong>6\u201310 ${sym}</strong>
    </div>
    <div>
      <div class="section-label">Slain Trophies</div>
      <div class="trophy-list">${trophiesHtml}</div>
    </div>
    ${pvpGoalsHtml}
  `;

  el.querySelectorAll(".inv-card-slot").forEach(slot => {
    const def = invDefs.find(d => d.key === slot.dataset.invInspect);
    if (def) {
      slot.addEventListener("mouseenter", () => inspectCard(def.rank, slot.dataset.suit, def));
    }
  });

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

function renderDmPanel() {
  const el = document.getElementById("dm-panel");
  if (!el) return;
  if (!isDmMode(state) || !state.dm) {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");

  const dm = state.dm;
  const active = !state.gameOver && (isDmTurn(state) || Boolean(state.pending && state.pending.playerIdx === 2));
  el.classList.toggle("active-turn", active);

  const sightStatus = isDmSightActive() ? "OMNISCIENT (X-RAY)" : "FOGGED (HERO VIEW)";
  const winRule = state.mode === "dm_pve" ? "Kill 1 Hero / Ruin Goal" : "Total Party Kill (TPK)";

  el.innerHTML = `
    <div class="player-header">
      <h3 class="suit-dm">Dungeon Master (\uD83C\uDCCF)</h3>
      ${active ? `<span class="badge">DM TURN</span>` : ""}
    </div>
    <div>
      <div class="section-label">Boss Jokers (Cap 1 Each)</div>
      <div class="joker-grid">
        <div class="joker-card joker-red ${dm.redJoker > 0 ? "" : "spent"}" title="Reaction: Slam after any completed Fate Check to force a fresh redraw.">
          <span class="jk-icon">\uD83C\uDCCF</span>
          <strong>Red Joker</strong>
          <small>Wicked Fate<br>(${dm.redJoker}/1)</small>
        </div>
        <div class="joker-card joker-black ${dm.blackJoker > 0 ? "" : "spent"}" title="Action: Swap any 2 cards on the board (no Dead End touching Altar).">
          <span class="jk-icon">\uD83C\uDCCF</span>
          <strong>Black Joker</strong>
          <small>Cataclysm<br>(${dm.blackJoker}/1)</small>
        </div>
      </div>
    </div>
    <div class="stat-row">
      <span>Win Condition</span>
      <strong style="color:#d8b4fe;font-size:12.5px;">${winRule}</strong>
    </div>
    <div class="stat-row">
      <span>Board Sight</span>
      <strong style="font-size:11.5px;color:${isDmSightActive() ? "#c084fc" : "var(--muted)"};">${sightStatus}</strong>
    </div>
    ${state.mode === "dm_pvp" ? `
      <div class="stat-row">
        <span>Eliminations</span>
        <strong style="color:#fca5a5;">${dm.kills} / 2</strong>
      </div>
    ` : ""}
  `;
}

function renderTurnBar() {
  const dmTurn = isDmTurn(state);
  const myTurn = canLocalAct(state.currentPlayer);
  const turnInd = document.getElementById("turn-indicator");

  if (state.gameOver) {
    turnInd.textContent = "Expedition Concluded";
  } else if (dmTurn) {
    turnInd.textContent = `Turn ${state.turnNumber} \u2014 Dungeon Master (\uD83C\uDCCF)${net.role !== "local" ? (myTurn ? " [Your Turn]" : " [Waiting...]") : ""}`;
  } else {
    const p = state.players[state.currentPlayer];
    turnInd.textContent = `Turn ${state.turnNumber} \u2014 ${p.name} (${suitSymbol(p.suit)})${net.role !== "local" ? (myTurn ? " [Your Turn]" : " [Waiting...]") : ""}`;
  }

  const pillsEl = document.getElementById("action-pills");
  const playerBtns = document.getElementById("turn-buttons");
  const dmBtns = document.getElementById("dm-turn-buttons");

  if (dmTurn) {
    pillsEl.classList.add("hidden");
    playerBtns.classList.add("hidden");
    dmBtns.classList.remove("hidden");

    const canActDm = myTurn && !state.pending && !state.gameOver && state.turn.dmActionsLeft > 0;
    document.getElementById("btn-dm-shift").disabled = !(canActDm && hasDmTargetsFor(state, "shift"));
    document.getElementById("btn-dm-prowl").disabled = !(canActDm && hasDmTargetsFor(state, "prowl"));
    document.getElementById("btn-dm-rearm").disabled = !(canActDm && hasDmTargetsFor(state, "rearm"));
    const catBtn = document.getElementById("btn-dm-cataclysm");
    catBtn.disabled = !(canActDm && state.dm.blackJoker > 0 && hasDmTargetsFor(state, "cataclysm"));
    catBtn.textContent = state.dm.blackJoker > 0 ? "Black Joker: Cataclysm" : "Cataclysm (Spent)";
    document.getElementById("btn-dm-pass").disabled = !canActDm;
    return;
  }

  pillsEl.classList.remove("hidden");
  playerBtns.classList.remove("hidden");
  dmBtns.classList.add("hidden");

  const p = state.players[state.currentPlayer];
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
  if (isCoopMode(state)) {
    btnTrade.classList.remove("hidden");
    const other = state.players[1 - state.currentPlayer];
    const hasTradable = other && other.alive && ["key", "rope", "retry"].some(k => p.inv[k] && !other.inv[k]);
    btnTrade.disabled = !(myTurn && !state.pending && state.turn.resolveLeft > 0 && hasTradable);
  } else {
    btnTrade.classList.add("hidden");
  }

  document.getElementById("btn-end-turn").disabled = !(myTurn && !state.pending && !state.gameOver);
}

function canClickCardNormal(st, r, c, interactCost) {
  if (interactCost === Infinity || st.pending || st.gameOver || isDmTurn(st)) return false;
  const cell = st.board[r][c];
  if (cell.type !== "card") return false;
  const p = st.players[st.currentPlayer];
  if (!p || !p.alive) return false;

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

  const dmSight = isDmSightActive();
  const myTurn = canLocalAct(state.pending ? state.pending.playerIdx : state.currentPlayer);
  const { interactCost } = computeReachability(state, state.currentPlayer);
  const isDealing = clientFx.dealingGameId === state.gameId;

  const isScrollTargeting = state.pending && state.pending.type === "SCROLL_TARGET" && myTurn;
  const scrollTargets = isScrollTargeting ? getValidScrollTargets(state, state.pending.scrollType) : [];

  const isDmTargeting = state.pending && state.pending.type === "DM_TARGET" && canLocalAct(2);
  const dmTargets = isDmTargeting ? getValidDmTargets(state, state.pending.dmAction, state.pending.selectedCells) : [];

  let dealIndex = 0;

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const key = `${r},${c}`;
      const cell = state.board[r][c];
      const div = document.createElement("div");
      div.className = "cell";
      div.dataset.pos = key;

      if (clientFx.rumbleCells.has(key)) {
        div.classList.add("dm-rumble");
      }

      if (cell.type === "void") {
        div.classList.add("void");
      } else if (cell.type === "start") {
        div.classList.add("start");
        div.innerHTML = `<span class="altar-rune">\u2726</span><span>ALTAR<br>(START)</span>`;
      } else if (cell.type === "empty") {
        div.classList.add("empty");
        div.textContent = "CLEARED";
        if (isDmTargeting && dmTargets.some(t => t.r === r && t.c === c)) {
          div.classList.add("dm-target");
          div.onclick = () => dispatchAction({ type: "CELL_CLICK", r, c, actorIdx: getLocalActorIdx() });
        }
      } else if (cell.type === "card") {
        const card = cell.card;
        const isHidden = card.state === "hidden";
        const canPeekHidden = isHidden && dmSight && card.rank !== "?";
        const meta = (!isHidden || canPeekHidden) ? getCardMeta(card.suit, card.rank) : null;
        const isResolved = card.state === "resolved" && !clientFx.delayedResolve.has(key);
        const justFlipped = clientFx.justFlipped.has(key);

        if (isResolved) div.classList.add("is-resolved");
        if (!isHidden && meta && meta.kind === "dead_end") div.classList.add("dead-end");
        if (isDealing) {
          div.classList.add("dealing");
          div.style.setProperty("--deal-delay", `${dealIndex * 26}ms`);
          dealIndex++;
        }

        const sym = suitSymbol(card.suit);
        const backHtml = canPeekHidden
          ? `<div class="card-face card-back dm-xray">
               <span class="dm-xray-idx">${card.rank}${sym}</span>
               <div class="dm-xray-art">
                 <img src="${getArtUrl(meta.artKey)}" alt="${meta.name}" onerror="sddArtFallback(this,'${meta.artKey}')" />
               </div>
               <div class="dm-xray-label">${meta.name}</div>
             </div>`
          : `<div class="card-face card-back"></div>`;

        const frontHtml = isHidden ? "" : `
          <div class="card-idx tl"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
          ${card.state === "resolved" ? `<span class="resolved-seal" title="Resolved">\u2713</span>` : ""}
          <div class="card-art-frame">
            <img class="card-art-img" src="${getArtUrl(meta.artKey)}" alt="${meta.name}" onerror="sddArtFallback(this,'${meta.artKey}')" />
          </div>
          <div class="card-ribbon">${meta.name}</div>
          <div class="card-idx br"><span class="rk">${card.rank}</span><span class="st">${sym}</span></div>
        `;

        div.innerHTML = `
          <div class="card-rotator">
            <div class="card-3d ${!isHidden ? (justFlipped ? "animate-flip" : "is-face-up") : ""}">
              ${backHtml}
              <div class="card-face card-front">${frontHtml}</div>
            </div>
          </div>
        `;

        if (!isHidden || canPeekHidden) {
          div.addEventListener("mouseenter", () => inspectCard(card.rank, card.suit, meta));
        }

        if (clientFx.combatHitCell && clientFx.combatHitCell.key === key) {
          div.classList.add("combat-hit");
          if (clientFx.combatHitCell.slash) {
            const slashEl = document.createElement("div");
            slashEl.className = "cell-slash-fx";
            div.appendChild(slashEl);
          }
        }

        if (isDmTargeting) {
          if (dmTargets.some(t => t.r === r && t.c === c)) {
            div.classList.add("dm-target");
            if (state.pending.selectedCells.some(s => s.r === r && s.c === c)) {
              div.classList.add("dm-selected");
            }
            div.onclick = () => dispatchAction({ type: "CELL_CLICK", r, c, actorIdx: getLocalActorIdx() });
          }
        } else if (isScrollTargeting) {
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

      // Render living player tokens (outside .card-rotator so tokens stay upright)
      if (cell.type !== "void") {
        const occupants = state.players.filter(pl => pl.alive && pl.pos && pl.pos.r === r && pl.pos.c === c);
        if (occupants.length > 0) {
          const stack = document.createElement("div");
          stack.className = "token-layer";

          for (const pl of occupants) {
            const tok = document.createElement("div");
            const isAct = state.currentPlayer === pl.idx && !state.gameOver;
            tok.className = `player-token ${pl.idx === 0 ? "p1-token" : "p2-token"} ${isAct ? "active-token" : ""}`;
            tok.textContent = state.players.length > 1 ? `P${pl.idx + 1}` : "\u2665";

            if (isUnresolvedPit(cell) && pl.pitSide) {
              tok.classList.add("on-pit-ledge");
              const dr = pl.pitSide.r - r;
              const dc = pl.pitSide.c - c;
              if (dr === -1) tok.classList.add("ledge-top");
              else if (dr === 1) tok.classList.add("ledge-bottom");
              else if (dc === -1) tok.classList.add("ledge-left");
              else if (dc === 1) tok.classList.add("ledge-right");
              tok.title = `${pl.name} is on the far ledge of this Pit Trap \u2014 retreating back across costs -2 HP`;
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
   14. FATE CARD PIP GENERATOR & MODALS (INCLUDING DM JOKERS & BLOOD HARVEST)
   ============================================================================ */
function buildFateCardFaceHtml(val, suit) {
  const sym = suitSymbol(suit);
  const dCls = suit === "D" ? "diamonds" : "";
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
          ? "Your <strong>Magic Shield (K\u2660)</strong> will absorb the hit and shatter (0 HP lost)."
          : `Your <strong>Magic Shield (K\u2660)</strong> absorbs the first pit, then you suffer <strong>-${hpLoss} HP</strong> (${p.hp - hpLoss}/5 HP remaining).`)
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
    const isGood = state.gameOver.result !== "lose" && state.gameOver.result !== "dm";
    const title =
      state.gameOver.result === "win" ? "VICTORY!" :
      state.gameOver.result === "p1" ? "PLAYER 1 (\u2665) WINS!" :
      state.gameOver.result === "p2" ? "PLAYER 2 (\u2666) WINS!" :
      state.gameOver.result === "dm" ? "DUNGEON MASTER WINS!" :
      "EXPEDITION FAILED";
    box.innerHTML = `
      <h2>${title}</h2>
      <div class="outcome-box show ${isGood ? "good" : "bad"}">${state.gameOver.reason}</div>
      <div class="modal-actions">
        ${net.role !== "guest" ? `<button class="btn primary" id="m-play-again">New Expedition</button>` : ""}
        <button class="btn" id="m-back-lobby">Return to Lobby</button>
      </div>
    `;
    const againBtn = document.getElementById("m-play-again");
    if (againBtn) {
      againBtn.onclick = () => {
        state = createNewGame(lobbyConfig);
        if (net.role === "host") broadcastHostState();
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

  // 3. Pending Modals
  const pend = state.pending;
  if (!pend || pend.type === "SCROLL_TARGET" || pend.type === "DM_TARGET") {
    clearFateTimers();
    overlay.classList.add("hidden");
    return;
  }

  const canAct = canLocalAct(pend.playerIdx);
  const actor = pend.playerIdx < 2 ? state.players[pend.playerIdx] : { name: "Dungeon Master", suit: "J" };
  overlay.classList.remove("hidden");

  // DM RED JOKER REACTION
  if (pend.type === "DM_RED_JOKER_PROMPT") {
    clearFateTimers();
    const fc = pend.fateCheck;
    const roller = state.players[fc.playerIdx];
    box.innerHTML = `
      <h2>\uD83C\uDCCF DM Reaction \u2014 Wicked Fate (Red Joker)</h2>
      <p><strong>${roller.name} (${suitSymbol(roller.suit)})</strong> finished <em>${fc.title}</em>:</p>
      <div class="fate-stage">
        <div class="fate-drawn-row">${fc.drawn.map(v => `<div class="fate-card-3d revealed">${buildFateCardFaceHtml(v, roller.suit)}</div>`).join("")}</div>
      </div>
      <div class="outcome-box show ${fc.isSuccess ? "good" : "bad"}">${fc.outcomeText}</div>
      <div class="modal-actions">
        ${!canAct ? `<p style="margin:0;">Waiting for the Dungeon Master (Red Joker ready)...</p>` : `
          <button class="btn" id="m-rj-pass">Let Fate Stand</button>
          <button class="btn joker-btn" id="m-rj-use">Slam Red Joker \u2014 Force Redraw!</button>
        `}
      </div>
    `;
    if (canAct) {
      document.getElementById("m-rj-pass").onclick = () =>
        dispatchAction({ type: "DM_RED_JOKER_PASS", actorIdx: getLocalActorIdx() });
      document.getElementById("m-rj-use").onclick = () =>
        dispatchAction({ type: "DM_RED_JOKER_USE", actorIdx: getLocalActorIdx() });
    }
    return;
  }

  // DM BLOOD HARVEST (RECHARGE 1 SPENT JOKER ON KILL IN 1v1v1)
  if (pend.type === "DM_BLOOD_HARVEST") {
    clearFateTimers();
    const dm = state.dm;
    box.innerHTML = `
      <h2>\uD83C\uDCCF Blood Harvest \u2014 Recharge 1 Joker</h2>
      <p><strong>${pend.victimName}</strong> has been eliminated! Choose 1 spent Joker to replenish (max cap 1 each):</p>
      ${!canAct ? `<p>Waiting for the Dungeon Master to claim Blood Harvest...</p>` : `
        <div class="shop-list">
          <button class="shop-btn" id="m-bh-red" ${dm.redJoker >= 1 ? "disabled" : ""}>
            <strong>Red Joker \u2014 Wicked Fate (${dm.redJoker}/1)</strong>
            <small>${dm.redJoker >= 1 ? "Already at max cap (1/1)" : "Recharge to force a Fate Check redraw."}</small>
          </button>
          <button class="shop-btn" id="m-bh-black" ${dm.blackJoker >= 1 ? "disabled" : ""}>
            <strong>Black Joker \u2014 Cataclysm (${dm.blackJoker}/1)</strong>
            <small>${dm.blackJoker >= 1 ? "Already at max cap (1/1)" : "Recharge to swap any 2 rooms on the board."}</small>
          </button>
        </div>
      `}
    `;
    if (canAct) {
      const rBtn = document.getElementById("m-bh-red");
      const bBtn = document.getElementById("m-bh-black");
      if (rBtn) rBtn.onclick = () => dispatchAction({ type: "DM_BLOOD_HARVEST_PICK", joker: "red", actorIdx: getLocalActorIdx() });
      if (bBtn) bBtn.onclick = () => dispatchAction({ type: "DM_BLOOD_HARVEST_PICK", joker: "black", actorIdx: getLocalActorIdx() });
    }
    return;
  }

  // FATE CHECK MODAL
  if (pend.type === "FATE_CHECK") {
    const fateKey = `${pend.checkId}_${pend.attempt}`;
    const needsAnim = clientFx.animatedFateKey !== fateKey;

    if (needsAnim) {
      clearFateTimers();
      clientFx.animatedFateKey = fateKey;
      clientFx.fateAnimDone = false;
      AudioEngine.playShuffleBurst();

      box.innerHTML = `
        <h2>${pend.title}${pend.dmReacted ? " (Wicked Fate Redraw!)" : ""}</h2>
        <p style="margin-bottom:4px;font-size:14px;color:var(--muted);">${actor.name} (${suitSymbol(actor.suit)}) \u2014 Shuffling 5-card Fate Deck...</p>
        <div id="fate-stage" class="fate-stage">
          <div class="fate-shuffle-deck">
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
            <div class="shuffle-dummy"></div>
          </div>
          <div class="shuffle-caption">Shuffling Fate Deck (6\u201310)</div>
        </div>
        <div id="fate-outcome" class="outcome-box ${pend.isSuccess ? "good" : "bad"}">${pend.outcomeText}</div>
        <div id="fate-actions" class="modal-actions" style="visibility:hidden;">
          ${!canAct ? `<p style="margin:0;">Waiting for ${actor.name}...</p>` : `
            ${pend.canRetry ? `<button class="btn gold" id="m-fate-retry">Drink Retry Potion (Redraw)</button>` : ""}
            <button class="btn primary" id="m-fate-ok">Confirm Outcome</button>
          `}
        </div>
      `;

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
      box.innerHTML = `
        <h2>${pend.title}${pend.dmReacted ? " (Wicked Fate Redraw!)" : ""}</h2>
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
          ${state.players[0].alive ? `<button class="btn primary" id="m-hs-0">Heal Player 1 (${state.players[0].hp}/5 HP)</button>` : ""}
          ${state.players[1].alive ? `<button class="btn primary" id="m-hs-1">Heal Player 2 (${state.players[1].hp}/5 HP)</button>` : ""}
          <button class="btn" id="m-hs-cancel">Cancel</button>
        </div>
      `}
    `;
    if (canAct) {
      const b0 = document.getElementById("m-hs-0");
      const b1 = document.getElementById("m-hs-1");
      if (b0) b0.onclick = () => dispatchAction({ type: "HEALTH_SCROLL_APPLY", targetIdx: 0, actorIdx: getLocalActorIdx() });
      if (b1) b1.onclick = () => dispatchAction({ type: "HEALTH_SCROLL_APPLY", targetIdx: 1, actorIdx: getLocalActorIdx() });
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
   15. AUDIO, FULLSCREEN, HOTSEAT VIEW & LOBBY WIRING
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
    opt.textContent = `[${code}] ${goals.map(g => g.label).join(" \u2022 ")}`;
    select.appendChild(opt);
  }
  select.onchange = () => { lobbyConfig.goalPreset = select.value; };

  document.querySelectorAll(".mode-btn").forEach(btn => {
    btn.onclick = () => {
      AudioEngine.unlock();
      document.querySelectorAll(".mode-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      lobbyConfig.mode = btn.dataset.mode;
      if (!isDmMode(lobbyConfig.mode)) {
        lobbyConfig.hostSeat = 0;
        const hrs = document.getElementById("host-role-select");
        if (hrs) hrs.value = "0";
      }
      updateLobbyVisibility();
      if (lobbyConfig.conn === "host" && lobbyConfig.mode !== "solo") {
        if (!net.peer) initHostRoom();
        else {
          if (!isDmMode(lobbyConfig.mode) && net.mySeat === 2) reassignHostSeat(0);
          renderHostRoster();
        }
      }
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
  document.getElementById("dm-goal-scale-select").onchange = (e) => {
    lobbyConfig.dmGoalScale = e.target.value;
  };
  document.getElementById("host-role-select").onchange = (e) => {
    lobbyConfig.hostSeat = Number(e.target.value);
    if (net.role === "host") reassignHostSeat(lobbyConfig.hostSeat);
  };
  document.getElementById("join-role-select").onchange = (e) => {
    lobbyConfig.joinPreferredSeat = e.target.value;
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
    const neededGuests = getRequiredSeats(lobbyConfig.mode).length - 1;
    if (lobbyConfig.mode !== "solo" && lobbyConfig.conn === "host" && net.conns.length < neededGuests) {
      alert(`Waiting for ${neededGuests - net.conns.length} more player(s) to join your Room Code before starting.`);
      return;
    }
    if (lobbyConfig.mode === "solo" || lobbyConfig.conn === "local") {
      cleanupPeer();
      net.role = "local";
      net.mySeat = 0;
    }
    prevSnapshot = null;
    clientFx.hotseatView = "auto";
    state = createNewGame(lobbyConfig);
    if (net.role === "host") broadcastHostState();
    showScreen("game-screen");
    syncAndRender();
  };

  // Player controls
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

  // DM Turn controls
  document.getElementById("btn-dm-shift").onclick = () =>
    dispatchAction({ type: "DM_START_ACTION", dmAction: "shift", actorIdx: getLocalActorIdx() });
  document.getElementById("btn-dm-prowl").onclick = () =>
    dispatchAction({ type: "DM_START_ACTION", dmAction: "prowl", actorIdx: getLocalActorIdx() });
  document.getElementById("btn-dm-rearm").onclick = () =>
    dispatchAction({ type: "DM_START_ACTION", dmAction: "rearm", actorIdx: getLocalActorIdx() });
  document.getElementById("btn-dm-cataclysm").onclick = () =>
    dispatchAction({ type: "DM_START_ACTION", dmAction: "cataclysm", actorIdx: getLocalActorIdx() });
  document.getElementById("btn-dm-pass").onclick = () =>
    dispatchAction({ type: "DM_PASS", actorIdx: getLocalActorIdx() });

  // Hotseat testing view switcher
  document.querySelectorAll(".hs-view-btn").forEach(btn => {
    btn.onclick = () => {
      clientFx.hotseatView = btn.dataset.hsView;
      renderAll();
    };
  });

  // Audio & Fullscreen toggles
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
  const isDM = isDmMode(lobbyConfig.mode);
  document.getElementById("mp-options").classList.toggle("hidden", !isMP);
  document.getElementById("dm-goal-scale-row").classList.toggle("hidden", !(lobbyConfig.mode === "dm_pve" && lobbyConfig.conn !== "join"));
  document.getElementById("pve-first-row").classList.toggle("hidden", !(isCoopMode(lobbyConfig.mode) && lobbyConfig.conn !== "join"));
  document.getElementById("host-room-box").classList.toggle("hidden", !(isMP && lobbyConfig.conn === "host"));
  document.getElementById("host-role-wrap").classList.toggle("hidden", !(isDM && lobbyConfig.conn === "host"));
  document.getElementById("host-roster").classList.toggle("hidden", !(isMP && lobbyConfig.conn === "host"));
  document.getElementById("join-room-box").classList.toggle("hidden", !(isMP && lobbyConfig.conn === "join"));
  document.getElementById("join-role-wrap").classList.toggle("hidden", !(isDM && lobbyConfig.conn === "join"));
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
