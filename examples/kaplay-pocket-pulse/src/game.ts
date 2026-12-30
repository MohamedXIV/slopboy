import kaplay from 'kaplay';

export interface PocketPulseHostContext {
  storage: {
    load(): string | null;
    save(value: string): void;
    erase(): void;
  };
  audio?: {
    playTone(
      freq: number,
      durationMs?: number,
      wave?: 'square' | 'triangle' | 'sine' | 'sawtooth',
      gain?: number,
    ): void;
    playSfx?(id: string, options?: { gain?: number; pitch?: number }): void;
  };
}

type GameMode = 'title' | 'playing' | 'paused' | 'gameover';
type HazardKind = 'drone' | 'mine' | 'seeker';

interface PulseOrb {
  x: number;
  y: number;
  golden: boolean;
  life: number;
  bob: number;
}

interface Hazard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: HazardKind;
  r: number;
  phase: number;
}

interface LaserSweep {
  axis: 'h' | 'v';
  pos: number;
  warn: number;
  active: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  colorIdx: number;
  size: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
}

const W = 128;
const H = 128;
const ARENA_TOP = 16;
const ARENA_PAD = 6;

// Matches Slopboy Pocket default 'Arcade 16' indexed palette
const PAL16: readonly (readonly [number, number, number])[] = [
  [20, 16, 32],    // 0: deep void
  [43, 35, 66],    // 1: dark plum
  [74, 64, 104],   // 2: muted indigo
  [123, 114, 156], // 3: lavender gray
  [199, 198, 216], // 4: cool silver
  [246, 245, 240], // 5: crisp white
  [217, 59, 88],   // 6: crimson danger
  [255, 122, 89],  // 7: coral orange
  [255, 209, 102], // 8: gold amber
  [123, 211, 137], // 9: mint green
  [41, 148, 107],  // 10: emerald
  [27, 89, 84],    // 11: deep teal
  [57, 167, 255],  // 12: electric cyan
  [59, 91, 219],   // 13: royal blue
  [155, 93, 229],  // 14: neon violet
  [247, 143, 179], // 15: bubblegum pink
];

const FONT_3X5: Record<string, readonly string[]> = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['110', '101', '101', '101', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '001'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '6': ['011', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '110'],
  ':': ['000', '010', '000', '010', '000'],
  '-': ['000', '000', '111', '000', '000'],
  '!': ['010', '010', '010', '000', '010'],
  '/': ['001', '001', '010', '100', '100'],
  ' ': ['000', '000', '000', '000', '000'],
};

export default function createPocketPulseGame(
  kaplayFactory: typeof kaplay,
  canvas: HTMLCanvasElement,
  hostContext?: PocketPulseHostContext,
) {
  const k = kaplayFactory({
    canvas,
    width: W,
    height: H,
    background: [PAL16[0][0], PAL16[0][1], PAL16[0][2]],
    global: false,
    crisp: true,
    touchToMouse: false,
    texFilter: 'nearest',
    debug: false,
  });

  const col = (idx: number) => {
    const [r, g, b] = PAL16[Math.max(0, Math.min(PAL16.length - 1, idx))];
    return k.rgb(r, g, b);
  };

  let mode: GameMode = 'title';
  let paused = false;
  let stopped = false;
  let ticks = 0;
  let inputPackets = 0;
  let activeInputTicks = 0;
  let inputCount = 0;

  let score = 0;
  let highScore = 0;
  let lastSavedHighScore = 0;
  let lastSaveMs = -Infinity;
  const MIN_SAVE_INTERVAL_MS = 600;

  let wave = 1;
  let orbsCollected = 0;
  let waveQuota = 5;
  let combo = 1;
  let comboTimer = 0;

  // Player state
  let px = W / 2;
  let py = 72;
  let vx = 0;
  let vy = 0;
  let faceX = 1;
  let faceY = 0;
  let hp = 3;
  let novaCharge = 3; // 0..4, 4 = ready!
  let blinkTimer = 0;
  let blinkCd = 0;
  let invulnTimer = 0;
  let shakeTimer = 0;
  let flashTimer = 0;

  let orbs: PulseOrb[] = [];
  let hazards: Hazard[] = [];
  let lasers: LaserSweep[] = [];
  let particles: Particle[] = [];
  let shockwaves: Shockwave[] = [];
  let laserCd = 4.2;

  let held = new Set<string>();
  let prevHeld = new Set<string>();

  const isDown = (btn: string) => held.has(btn);
  const justPressed = (btn: string) => held.has(btn) && !prevHeld.has(btn);

  function sfx(id: string, pitch = 1, gain = 0.22) {
    if (hostContext?.audio?.playSfx) {
      hostContext.audio.playSfx(id, { pitch, gain });
    } else if (hostContext?.audio?.playTone) {
      hostContext.audio.playTone(440 * pitch, 65, 'square', gain);
    }
  }

  function loadHighScore() {
    try {
      const raw = hostContext?.storage?.load();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.highScore === 'number' && Number.isFinite(parsed.highScore)) {
          highScore = Math.max(0, Math.floor(parsed.highScore));
          lastSavedHighScore = highScore;
        }
      }
    } catch {
      // Ignore corrupt save
    }
  }

  function persistHighScore(force = false) {
    if (highScore <= lastSavedHighScore) return;
    const now = ticks * (1000 / 60);
    if (!force && now - lastSaveMs < MIN_SAVE_INTERVAL_MS) return;
    lastSaveMs = now;
    lastSavedHighScore = highScore;
    try {
      hostContext?.storage?.save(JSON.stringify({ highScore, wave }));
    } catch {
      // Ignore storage errors
    }
  }

  function burst(x: number, y: number, colorIdx: number, count: number, speed = 42) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const spd = speed * (0.4 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.28 + Math.random() * 0.24,
        maxLife: 0.52,
        colorIdx,
        size: Math.random() > 0.5 ? 2 : 1,
      });
    }
  }

  function spawnOrb(golden = false) {
    let ox = 20 + Math.random() * (W - 40);
    let oy = ARENA_TOP + 12 + Math.random() * (H - ARENA_TOP - 24);
    for (let tries = 0; tries < 6; tries++) {
      const dx = ox - px;
      const dy = oy - py;
      if (dx * dx + dy * dy > 28 * 28) break;
      ox = 20 + Math.random() * (W - 40);
      oy = ARENA_TOP + 12 + Math.random() * (H - ARENA_TOP - 24);
    }
    orbs.push({
      x: ox,
      y: oy,
      golden,
      life: golden ? 6.5 : 16,
      bob: Math.random() * Math.PI * 2,
    });
  }

  function spawnHazard(kind: HazardKind) {
    const edge = Math.floor(Math.random() * 4);
    let hx = W / 2;
    let hy = ARENA_TOP + 8;
    if (edge === 0) {
      hx = 12 + Math.random() * (W - 24);
      hy = ARENA_TOP + 5;
    } else if (edge === 1) {
      hx = W - 8;
      hy = ARENA_TOP + 10 + Math.random() * (H - ARENA_TOP - 20);
    } else if (edge === 2) {
      hx = 12 + Math.random() * (W - 24);
      hy = H - 8;
    } else {
      hx = 8;
      hy = ARENA_TOP + 10 + Math.random() * (H - ARENA_TOP - 20);
    }

    const ang = Math.atan2(py - hy, px - hx) + (Math.random() - 0.5) * 0.7;
    const baseSpeed = kind === 'mine' ? 24 + wave * 2.5 : kind === 'seeker' ? 28 + wave * 2 : 34 + wave * 3;
    hazards.push({
      x: hx,
      y: hy,
      vx: Math.cos(ang) * baseSpeed,
      vy: Math.sin(ang) * baseSpeed,
      kind,
      r: kind === 'mine' ? 5 : 4,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function setupWave(nextWave: number) {
    wave = nextWave;
    orbsCollected = 0;
    waveQuota = 4 + Math.min(8, wave);
    laserCd = Math.max(2.2, 4.4 - wave * 0.25);

    const desiredHazards = Math.min(9, 2 + wave);
    while (hazards.length < desiredHazards) {
      const roll = Math.random();
      const kind: HazardKind =
        wave >= 3 && roll > 0.68 ? 'seeker' : wave >= 2 && roll > 0.35 ? 'mine' : 'drone';
      spawnHazard(kind);
    }
    if (orbs.length < 2) spawnOrb(false);
    if (wave >= 2) spawnOrb(true);
  }

  function resetRun() {
    mode = 'playing';
    paused = false;
    score = 0;
    wave = 1;
    orbsCollected = 0;
    waveQuota = 5;
    combo = 1;
    comboTimer = 0;
    px = W / 2;
    py = 72;
    vx = 0;
    vy = 0;
    faceX = 1;
    faceY = 0;
    hp = 3;
    novaCharge = 4;
    blinkTimer = 0;
    blinkCd = 0;
    invulnTimer = 1.0;
    shakeTimer = 0;
    flashTimer = 0;
    orbs = [];
    hazards = [];
    lasers = [];
    particles = [];
    shockwaves = [];
    setupWave(1);
    spawnOrb(false);
    sfx('ui_select', 1.1, 0.24);
  }

  function triggerNova() {
    if (novaCharge < 4) return;
    novaCharge = 0;
    shakeTimer = 0.22;
    flashTimer = 0.14;
    invulnTimer = Math.max(invulnTimer, 0.5);
    shockwaves.push({ x: px, y: py, r: 6, maxR: 54, life: 0.32 });
    burst(px, py, 12, 16, 62);
    sfx('powerup', 1.15, 0.28);

    let cleared = 0;
    hazards = hazards.filter((h) => {
      const dx = h.x - px;
      const dy = h.y - py;
      if (dx * dx + dy * dy <= 54 * 54) {
        cleared++;
        burst(h.x, h.y, 7, 8, 44);
        score += 35 * combo;
        return false;
      }
      return true;
    });

    if (cleared > 0) {
      sfx('explosion', 1.05, 0.24);
      if (score > highScore) {
        highScore = score;
        persistHighScore();
      }
    }
  }

  function hurtPlayer() {
    if (invulnTimer > 0 || blinkTimer > 0) return;
    hp--;
    combo = 1;
    comboTimer = 0;
    invulnTimer = 1.25;
    shakeTimer = 0.24;
    burst(px, py, 6, 12, 48);
    if (hp <= 0) {
      mode = 'gameover';
      if (score > highScore) highScore = score;
      persistHighScore(true);
      sfx('gameover', 1.0, 0.28);
    } else {
      sfx('hurt', 1.0, 0.26);
    }
  }

  function drawText(text: string, x: number, y: number, colorIdx: number, scale = 1) {
    const upper = text.toUpperCase();
    let cx = Math.round(x);
    const cy = Math.round(y);
    const c = col(colorIdx);
    for (let i = 0; i < upper.length; i++) {
      const glyph = FONT_3X5[upper[i]] ?? FONT_3X5[' '];
      for (let row = 0; row < glyph.length; row++) {
        const line = glyph[row];
        for (let colIdx = 0; colIdx < line.length; colIdx++) {
          if (line[colIdx] === '1') {
            k.drawRect({
              pos: k.vec2(cx + colIdx * scale, cy + row * scale),
              width: scale,
              height: scale,
              color: c,
            });
          }
        }
      }
      cx += 4 * scale;
    }
  }

  loadHighScore();

  k.onUpdate(() => {
    if (stopped) return;
    const dt = Math.min(k.dt(), 0.05);
    ticks++;
    if (held.size > 0) activeInputTicks++;

    if (mode === 'title') {
      if (justPressed('A') || justPressed('START')) {
        resetRun();
      }
      prevHeld = new Set(held);
      return;
    }

    if (mode === 'gameover') {
      if (justPressed('A') || justPressed('START')) {
        resetRun();
      }
      prevHeld = new Set(held);
      return;
    }

    if (justPressed('START') || justPressed('SELECT')) {
      paused = !paused;
      mode = paused ? 'paused' : 'playing';
      sfx('pause', paused ? 0.9 : 1.15, 0.2);
      prevHeld = new Set(held);
      return;
    }

    if (paused) {
      prevHeld = new Set(held);
      return;
    }

    // Timers
    if (blinkTimer > 0) blinkTimer = Math.max(0, blinkTimer - dt);
    if (blinkCd > 0) blinkCd = Math.max(0, blinkCd - dt);
    if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - dt);
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    if (flashTimer > 0) flashTimer = Math.max(0, flashTimer - dt);
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 1;
    }

    // Movement
    let mx = 0;
    let my = 0;
    if (isDown('LEFT')) mx -= 1;
    if (isDown('RIGHT')) mx += 1;
    if (isDown('UP')) my -= 1;
    if (isDown('DOWN')) my += 1;

    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      mx /= len;
      my /= len;
      faceX = mx;
      faceY = my;
    }

    // B: Phase Blink dash
    if (justPressed('B') && blinkCd <= 0) {
      blinkTimer = 0.16;
      blinkCd = 0.72;
      vx = faceX * 195;
      vy = faceY * 195;
      burst(px, py, 14, 7, 36);
      sfx('dash', 1.25, 0.24);
    }

    // A: Nova Pulse shockwave
    if (justPressed('A') && novaCharge >= 4) {
      triggerNova();
    }

    if (blinkTimer > 0) {
      px += vx * dt;
      py += vy * dt;
    } else {
      const speed = 72;
      px += mx * speed * dt;
      py += my * speed * dt;
    }

    px = Math.max(ARENA_PAD + 4, Math.min(W - ARENA_PAD - 4, px));
    py = Math.max(ARENA_TOP + ARENA_PAD + 4, Math.min(H - ARENA_PAD - 4, py));

    // Update shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const sw = shockwaves[i];
      sw.life -= dt;
      sw.r += (sw.maxR / 0.32) * dt;
      if (sw.life <= 0) shockwaves.splice(i, 1);
    }

    // Update orbs
    for (let i = orbs.length - 1; i >= 0; i--) {
      const orb = orbs[i];
      orb.life -= dt;
      orb.bob += dt * 6;
      const dx = orb.x - px;
      const dy = orb.y - py;
      if (dx * dx + dy * dy <= 9 * 9) {
        orbs.splice(i, 1);
        const pts = (orb.golden ? 120 : 40) * combo;
        score += pts;
        combo = Math.min(8, combo + 1);
        comboTimer = 3.6;
        novaCharge = Math.min(4, novaCharge + (orb.golden ? 2 : 1));
        orbsCollected++;
        burst(orb.x, orb.y, orb.golden ? 8 : 9, orb.golden ? 12 : 8, 42);
        sfx(orb.golden ? 'gem' : 'coin', 0.95 + combo * 0.06, 0.24);

        if (score > highScore) {
          highScore = score;
          persistHighScore();
        }

        if (orbsCollected >= waveQuota) {
          score += 150 * wave;
          if (score > highScore) {
            highScore = score;
            persistHighScore();
          }
          sfx('level_up', 1.0, 0.28);
          setupWave(wave + 1);
        } else {
          spawnOrb(false);
        }
        continue;
      }
      if (orb.life <= 0) {
        orbs.splice(i, 1);
        if (!orb.golden && orbs.length === 0) spawnOrb(false);
      }
    }

    if (orbs.length === 0) spawnOrb(false);

    // Laser sweeps on wave >= 2
    if (wave >= 2) {
      laserCd -= dt;
      if (laserCd <= 0) {
        laserCd = Math.max(2.0, 4.4 - wave * 0.22);
        const axis: 'h' | 'v' = Math.random() > 0.5 ? 'h' : 'v';
        const pos =
          axis === 'h'
            ? ARENA_TOP + 12 + Math.random() * (H - ARENA_TOP - 24)
            : 14 + Math.random() * (W - 28);
        lasers.push({ axis, pos, warn: 0.95, active: 0.34 });
      }
    }

    for (let i = lasers.length - 1; i >= 0; i--) {
      const l = lasers[i];
      if (l.warn > 0) {
        l.warn -= dt;
      } else {
        l.active -= dt;
        const dist = l.axis === 'h' ? Math.abs(py - l.pos) : Math.abs(px - l.pos);
        if (dist <= 4.5) hurtPlayer();
        if (l.active <= 0) lasers.splice(i, 1);
      }
    }

    // Update hazards
    for (const h of hazards) {
      h.phase += dt * 5;
      if (h.kind === 'seeker') {
        const ang = Math.atan2(py - h.y, px - h.x);
        const spd = 28 + Math.min(28, wave * 2.4);
        h.vx += (Math.cos(ang) * spd - h.vx) * dt * 2.1;
        h.vy += (Math.sin(ang) * spd - h.vy) * dt * 2.1;
      }
      h.x += h.vx * dt;
      h.y += h.vy * dt;

      if (h.x < ARENA_PAD + h.r || h.x > W - ARENA_PAD - h.r) {
        h.vx = -h.vx;
        h.x = Math.max(ARENA_PAD + h.r, Math.min(W - ARENA_PAD - h.r, h.x));
      }
      if (h.y < ARENA_TOP + ARENA_PAD + h.r || h.y > H - ARENA_PAD - h.r) {
        h.vy = -h.vy;
        h.y = Math.max(ARENA_TOP + ARENA_PAD + h.r, Math.min(H - ARENA_PAD - h.r, h.y));
      }

      const dx = h.x - px;
      const dy = h.y - py;
      const hitDist = h.r + 3.5;
      if (dx * dx + dy * dy <= hitDist * hitDist) {
        hurtPlayer();
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      if (p.life <= 0) particles.splice(i, 1);
    }

    prevHeld = new Set(held);
  });

  k.onDraw(() => {
    const ox = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;
    const oy = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 3) : 0;

    // Background & Cyber Grid
    k.drawRect({ pos: k.vec2(0, 0), width: W, height: H, color: col(flashTimer > 0 ? 2 : 0) });

    for (let gx = 16; gx < W; gx += 16) {
      k.drawRect({ pos: k.vec2(gx + ox, ARENA_TOP + oy), width: 1, height: H - ARENA_TOP, color: col(1) });
    }
    for (let gy = ARENA_TOP + 16; gy < H; gy += 16) {
      k.drawRect({ pos: k.vec2(ox, gy + oy), width: W, height: 1, color: col(1) });
    }

    // Arena frame
    k.drawRect({ pos: k.vec2(ARENA_PAD - 2 + ox, ARENA_TOP + ARENA_PAD - 2 + oy), width: W - (ARENA_PAD - 2) * 2, height: 1, color: col(13) });
    k.drawRect({ pos: k.vec2(ARENA_PAD - 2 + ox, H - ARENA_PAD + 1 + oy), width: W - (ARENA_PAD - 2) * 2, height: 1, color: col(13) });
    k.drawRect({ pos: k.vec2(ARENA_PAD - 2 + ox, ARENA_TOP + ARENA_PAD - 2 + oy), width: 1, height: H - ARENA_TOP - (ARENA_PAD - 2) * 2, color: col(13) });
    k.drawRect({ pos: k.vec2(W - ARENA_PAD + 1 + ox, ARENA_TOP + ARENA_PAD - 2 + oy), width: 1, height: H - ARENA_TOP - (ARENA_PAD - 2) * 2, color: col(13) });

    // Top HUD bar
    k.drawRect({ pos: k.vec2(0, 0), width: W, height: ARENA_TOP, color: col(1) });
    k.drawRect({ pos: k.vec2(0, ARENA_TOP - 1), width: W, height: 1, color: col(14) });

    if (mode === 'title') {
      drawText('POCKET', 28, 28, 12, 2);
      drawText('PULSE', 34, 44, 15, 2);
      drawText('SLOPBOY POCKET 16C', 28, 62, 8, 1);
      drawText('A:NOVA  B:BLINK', 34, 78, 9, 1);
      drawText(`BEST ${highScore}`, 46, 92, 4, 1);
      if (Math.floor(ticks / 22) % 2 === 0) {
        drawText('PRESS A OR START', 32, 108, 5, 1);
      }
      return;
    }

    // HUD: Score, Wave, HP, Nova pips
    drawText(`${score}`, 4, 3, 5, 1);
    drawText(`W${wave}`, 48, 3, 12, 1);
    if (combo > 1) drawText(`X${combo}`, 66, 3, 8, 1);

    // HP hearts (top right)
    for (let i = 0; i < 3; i++) {
      k.drawRect({
        pos: k.vec2(W - 22 + i * 6, 4),
        width: 4,
        height: 4,
        color: col(i < hp ? 6 : 2),
      });
    }

    // Nova charge bar along bottom of HUD
    for (let i = 0; i < 4; i++) {
      const charged = i < novaCharge;
      const readyPulse = novaCharge >= 4 && Math.floor(ticks / 8) % 2 === 0;
      k.drawRect({
        pos: k.vec2(4 + i * 9, 10),
        width: 7,
        height: 3,
        color: col(readyPulse ? 5 : charged ? 12 : 2),
      });
    }

    // Lasers
    for (const l of lasers) {
      if (l.warn > 0) {
        const blink = Math.floor(l.warn * 14) % 2 === 0;
        const c = col(blink ? 8 : 6);
        if (l.axis === 'h') {
          k.drawRect({ pos: k.vec2(ARENA_PAD + ox, l.pos + oy), width: W - ARENA_PAD * 2, height: 1, color: c });
        } else {
          k.drawRect({ pos: k.vec2(l.pos + ox, ARENA_TOP + ARENA_PAD + oy), width: 1, height: H - ARENA_TOP - ARENA_PAD * 2, color: c });
        }
      } else {
        if (l.axis === 'h') {
          k.drawRect({ pos: k.vec2(ARENA_PAD + ox, l.pos - 2 + oy), width: W - ARENA_PAD * 2, height: 5, color: col(6) });
          k.drawRect({ pos: k.vec2(ARENA_PAD + ox, l.pos - 1 + oy), width: W - ARENA_PAD * 2, height: 2, color: col(5) });
        } else {
          k.drawRect({ pos: k.vec2(l.pos - 2 + ox, ARENA_TOP + ARENA_PAD + oy), width: 5, height: H - ARENA_TOP - ARENA_PAD * 2, color: col(6) });
          k.drawRect({ pos: k.vec2(l.pos - 1 + ox, ARENA_TOP + ARENA_PAD + oy), width: 2, height: H - ARENA_TOP - ARENA_PAD * 2, color: col(5) });
        }
      }
    }

    // Shockwaves
    for (const sw of shockwaves) {
      const segs = 16;
      for (let i = 0; i < segs; i++) {
        const a = (Math.PI * 2 * i) / segs;
        k.drawRect({
          pos: k.vec2(sw.x + Math.cos(a) * sw.r + ox, sw.y + Math.sin(a) * sw.r + oy),
          width: 2,
          height: 2,
          color: col(i % 2 === 0 ? 12 : 5),
        });
      }
    }

    // Pulse Orbs
    for (const orb of orbs) {
      const dy = Math.round(Math.sin(orb.bob) * 1.5);
      const outer = orb.golden ? 8 : 9;
      const inner = orb.golden ? 5 : 12;
      k.drawRect({ pos: k.vec2(orb.x - 3 + ox, orb.y - 3 + dy + oy), width: 6, height: 6, color: col(outer) });
      k.drawRect({ pos: k.vec2(orb.x - 1 + ox, orb.y - 1 + dy + oy), width: 2, height: 2, color: col(inner) });
    }

    // Hazards
    for (const h of hazards) {
      const hx = Math.round(h.x + ox);
      const hy = Math.round(h.y + oy);
      if (h.kind === 'mine') {
        k.drawRect({ pos: k.vec2(hx - 4, hy - 4), width: 8, height: 8, color: col(6) });
        k.drawRect({ pos: k.vec2(hx - 2, hy - 2), width: 4, height: 4, color: col(7) });
        k.drawRect({ pos: k.vec2(hx - 1, hy - 1), width: 2, height: 2, color: col(8) });
      } else if (h.kind === 'seeker') {
        k.drawRect({ pos: k.vec2(hx - 3, hy - 3), width: 6, height: 6, color: col(14) });
        k.drawRect({ pos: k.vec2(hx - 1, hy - 1), width: 2, height: 2, color: col(15) });
      } else {
        k.drawRect({ pos: k.vec2(hx - 3, hy - 3), width: 6, height: 6, color: col(7) });
        k.drawRect({ pos: k.vec2(hx - 1, hy - 1), width: 2, height: 2, color: col(5) });
      }
    }

    // Player spark
    const hideBlink = invulnTimer > 0 && Math.floor(ticks / 4) % 2 === 0;
    if (!hideBlink) {
      const rx = Math.round(px + ox);
      const ry = Math.round(py + oy);
      const shellCol = blinkTimer > 0 ? 15 : novaCharge >= 4 ? 12 : 9;
      k.drawRect({ pos: k.vec2(rx - 4, ry - 4), width: 8, height: 8, color: col(shellCol) });
      k.drawRect({ pos: k.vec2(rx - 2, ry - 2), width: 4, height: 4, color: col(5) });
      k.drawRect({
        pos: k.vec2(rx + Math.round(faceX * 3) - 1, ry + Math.round(faceY * 3) - 1),
        width: 2,
        height: 2,
        color: col(8),
      });
    }

    // Particles
    for (const p of particles) {
      k.drawRect({
        pos: k.vec2(Math.round(p.x + ox), Math.round(p.y + oy)),
        width: p.size,
        height: p.size,
        color: col(p.colorIdx),
      });
    }

    if (mode === 'paused') {
      k.drawRect({ pos: k.vec2(26, 48), width: 76, height: 30, color: col(1) });
      k.drawRect({ pos: k.vec2(26, 48), width: 76, height: 2, color: col(12) });
      drawText('PAUSED', 42, 56, 5, 2);
      drawText('START TO RESUME', 34, 70, 9, 1);
    } else if (mode === 'gameover') {
      k.drawRect({ pos: k.vec2(18, 42), width: 92, height: 46, color: col(1) });
      k.drawRect({ pos: k.vec2(18, 42), width: 92, height: 2, color: col(6) });
      drawText('GAME OVER', 28, 49, 6, 2);
      drawText(`SCORE ${score}`, 38, 66, 5, 1);
      drawText(`BEST ${highScore}`, 42, 74, 8, 1);
      drawText('A OR START', 44, 81, 12, 1);
    }
  });

  return {
    setInput(down: string[]) {
      inputPackets++;
      inputCount = down.length;
      held = new Set(down);
    },
    getPlayerX: () => Math.round(px),
    getTicks: () => ticks,
    getInputPackets: () => inputPackets,
    getActiveInputTicks: () => activeInputTicks,
    getInputCount: () => inputCount,
    getAssetProgress: () => 1,
    getScore: () => score,
    getHighScore: () => highScore,
    pause() {
      paused = true;
      if (mode === 'playing') mode = 'paused';
    },
    resume() {
      paused = false;
      if (mode === 'paused') mode = 'playing';
    },
    restart() {
      resetRun();
    },
    stop() {
      stopped = true;
      persistHighScore(true);
      try {
        k.quit();
      } catch {
        // Ignore teardown errors
      }
    },
  };
}
