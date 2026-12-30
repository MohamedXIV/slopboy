import kaplay from 'kaplay';

export interface NeonDriftHostContext {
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
type EnemyKind = 'scout' | 'interceptor' | 'cruiser' | 'boss';

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  friendly: boolean;
  colorIdx: number;
  size: number;
}

interface Enemy {
  x: number;
  y: number;
  baseY: number;
  vx: number;
  hp: number;
  maxHp: number;
  kind: EnemyKind;
  phase: number;
  fireCd: number;
  hitFlash: number;
}

interface Pickup {
  x: number;
  y: number;
  kind: 'spread' | 'shield' | 'star';
  life: number;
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

interface Star {
  x: number;
  y: number;
  speed: number;
  layer: number;
}

// Exact Cobalt CRT 16-color palette (maps 1:1 to Slopboy 2000 Wide indices 0..15)
const PAL16: readonly [number, number, number][] = [
  [11, 16, 33],    // 0: Deep Space
  [22, 34, 66],    // 1: Midnight Indigo
  [34, 58, 107],   // 2: Navy Mid
  [53, 92, 156],   // 3: Steel Blue
  [92, 139, 214],  // 4: Sky Blue
  [158, 197, 254], // 5: Ice Blue
  [232, 241, 255], // 6: Pure White
  [255, 77, 109],  // 7: Crimson Neon
  [255, 143, 163], // 8: Rose Pink
  [255, 183, 3],   // 9: Gold Amber
  [251, 133, 0],   // 10: Flame Orange
  [138, 201, 38],  // 11: Acid Lime
  [46, 196, 182],  // 12: Cyan Teal
  [0, 187, 249],   // 13: Electric Cyan
  [155, 93, 229],  // 14: Hyper Violet
  [241, 91, 181],  // 15: Magenta Pop
];

const W = 240;
const H = 160;
const HUD_H = 16;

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
  Q: ['010', '101', '101', '111', '011'],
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
  '+': ['000', '010', '111', '010', '000'],
  '!': ['010', '010', '010', '000', '010'],
  '/': ['001', '001', '010', '100', '100'],
  ' ': ['000', '000', '000', '000', '000'],
};

export default function createNeonDriftGame(
  kaplayFactory: typeof kaplay,
  canvas: HTMLCanvasElement,
  hostContext?: NeonDriftHostContext,
) {
  const k = kaplayFactory({
    canvas,
    width: W,
    height: H,
    background: PAL16[0],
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
  let waveKills = 0;
  let waveTarget = 8;
  let spawnTimer = 0.5;
  let bossActive = false;

  // Player state
  let px = 34;
  let py = 86;
  let hp = 4;
  let maxHp = 4;
  let shield = 0;
  let spreadTimer = 0;
  let fireCd = 0;
  let dashTimer = 0;
  let dashCd = 0;
  let invulnTimer = 0;
  let shakeTimer = 0;
  let combo = 1;
  let comboTimer = 0;

  const bullets: Bullet[] = [];
  const enemies: Enemy[] = [];
  const pickups: Pickup[] = [];
  const particles: Particle[] = [];
  const stars: Star[] = [];

  for (let i = 0; i < 42; i++) {
    const layer = i % 3;
    stars.push({
      x: (i * 37) % W,
      y: HUD_H + 4 + ((i * 53) % (H - HUD_H - 8)),
      speed: layer === 0 ? 18 : layer === 1 ? 42 : 84,
      layer,
    });
  }

  let held = new Set<string>();
  let prevHeld = new Set<string>();

  const loadHighScore = () => {
    try {
      const raw = hostContext?.storage.load();
      if (!raw) return;
      const parsed = JSON.parse(raw) as { highScore?: unknown };
      if (typeof parsed.highScore === 'number' && Number.isFinite(parsed.highScore)) {
        highScore = Math.max(0, Math.floor(parsed.highScore));
        lastSavedHighScore = highScore;
      }
    } catch {
      // Ignore malformed save
    }
  };
  loadHighScore();

  const persistHighScore = (force = false) => {
    if (score > highScore) highScore = score;
    if (highScore <= lastSavedHighScore) return;
    const now = performance.now();
    if (!force && now - lastSaveMs < MIN_SAVE_INTERVAL_MS) return;
    lastSavedHighScore = highScore;
    lastSaveMs = now;
    try {
      hostContext?.storage.save(JSON.stringify({ highScore }));
    } catch {
      // Respect host rate limits gracefully
    }
  };

  const sfx = (id: string, pitch = 1, gain = 0.28) => {
    if (hostContext?.audio?.playSfx) {
      hostContext.audio.playSfx(id, { pitch, gain });
    }
  };

  const emitBurst = (x: number, y: number, colorIdx: number, count: number, speed = 75) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = speed * (0.4 + Math.random() * 0.8);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.28 + Math.random() * 0.24,
        maxLife: 0.52,
        colorIdx,
        size: i % 3 === 0 ? 3 : 2,
      });
    }
  };

  const resetRun = () => {
    score = 0;
    wave = 1;
    waveKills = 0;
    waveTarget = 8;
    spawnTimer = 0.4;
    bossActive = false;
    px = 34;
    py = 86;
    hp = maxHp;
    shield = 1;
    spreadTimer = 0;
    fireCd = 0;
    dashTimer = 0;
    dashCd = 0;
    invulnTimer = 0.8;
    shakeTimer = 0;
    combo = 1;
    comboTimer = 0;
    bullets.length = 0;
    enemies.length = 0;
    pickups.length = 0;
    particles.length = 0;
    mode = 'playing';
    paused = false;
    sfx('ui_select', 1.0, 0.3);
  };

  const spawnEnemy = () => {
    if (bossActive) return;
    if (wave % 3 === 0 && waveKills >= waveTarget - 1 && !enemies.some(e => e.kind === 'boss')) {
      bossActive = true;
      enemies.push({
        x: W + 24,
        y: 86,
        baseY: 86,
        vx: -26,
        hp: 18 + wave * 4,
        maxHp: 18 + wave * 4,
        kind: 'boss',
        phase: 0,
        fireCd: 1.0,
        hitFlash: 0,
      });
      sfx('boss_warn', 1.0, 0.34);
      return;
    }
    const roll = Math.random();
    const kind: EnemyKind =
      roll < 0.45 ? 'scout' : roll < 0.8 ? 'interceptor' : 'cruiser';
    const y = HUD_H + 16 + Math.random() * (H - HUD_H - 32);
    enemies.push({
      x: W + 14,
      y,
      baseY: y,
      vx: kind === 'scout' ? -(66 + wave * 5) : kind === 'interceptor' ? -(52 + wave * 4) : -(34 + wave * 3),
      hp: kind === 'cruiser' ? 4 : kind === 'interceptor' ? 2 : 1,
      maxHp: kind === 'cruiser' ? 4 : kind === 'interceptor' ? 2 : 1,
      kind,
      phase: Math.random() * Math.PI * 2,
      fireCd: kind === 'cruiser' ? 1.1 : 1.7,
      hitFlash: 0,
    });
  };

  const damagePlayer = () => {
    if (invulnTimer > 0 || dashTimer > 0) return;
    if (shield > 0) {
      shield--;
      invulnTimer = 0.9;
      shakeTimer = 0.16;
      emitBurst(px, py, 13, 10, 90);
      sfx('hit', 1.25, 0.3);
      return;
    }
    hp--;
    combo = 1;
    invulnTimer = 1.1;
    shakeTimer = 0.24;
    emitBurst(px, py, 7, 14, 100);
    sfx('hit', 0.85, 0.34);
    if (hp <= 0) {
      mode = 'gameover';
      persistHighScore(true);
      sfx('gameover', 1.0, 0.34);
    }
  };

  const drawText = (text: string, x: number, y: number, colorIdx: number, scale = 1) => {
    const upper = text.toUpperCase();
    const c = col(colorIdx);
    let cx = Math.round(x);
    for (let i = 0; i < upper.length; i++) {
      const glyph = FONT_3X5[upper[i]] ?? FONT_3X5[' '];
      for (let row = 0; row < 5; row++) {
        for (let bit = 0; bit < 3; bit++) {
          if (glyph[row][bit] === '1') {
            k.drawRect({
              pos: k.vec2(cx + bit * scale, Math.round(y) + row * scale),
              width: scale,
              height: scale,
              color: c,
            });
          }
        }
      }
      cx += 4 * scale;
    }
  };

  const justPressed = (btn: string) => held.has(btn) && !prevHeld.has(btn);

  k.onUpdate(() => {
    if (stopped) return;
    const dt = Math.min(k.dt(), 0.05);
    ticks++;
    if (held.size > 0) activeInputTicks++;

    // Always animate parallax stars
    const speedMult = mode === 'playing' && !paused ? (dashTimer > 0 ? 2.4 : 1.0) : 0.45;
    for (const s of stars) {
      s.x -= s.speed * speedMult * dt;
      if (s.x < 0) {
        s.x += W;
        s.y = HUD_H + 4 + ((Math.floor(ticks * 13 + s.y * 7)) % (H - HUD_H - 8));
      }
    }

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

    if (justPressed('START')) {
      paused = !paused;
      mode = paused ? 'paused' : 'playing';
      sfx('pause', paused ? 0.85 : 1.15, 0.22);
      prevHeld = new Set(held);
      return;
    }

    if (paused) {
      prevHeld = new Set(held);
      return;
    }

    // Cooldowns
    if (fireCd > 0) fireCd -= dt;
    if (dashTimer > 0) dashTimer -= dt;
    if (dashCd > 0) dashCd -= dt;
    if (invulnTimer > 0) invulnTimer -= dt;
    if (shakeTimer > 0) shakeTimer -= dt;
    if (spreadTimer > 0) spreadTimer -= dt;
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) combo = 1;
    }

    // Movement (8-way)
    let mx = 0;
    let my = 0;
    if (held.has('LEFT')) mx -= 1;
    if (held.has('RIGHT')) mx += 1;
    if (held.has('UP')) my -= 1;
    if (held.has('DOWN')) my += 1;
    if (mx !== 0 && my !== 0) {
      mx *= 0.7071;
      my *= 0.7071;
    }

    if (justPressed('B') && dashCd <= 0) {
      dashTimer = 0.16;
      dashCd = 0.85;
      emitBurst(px - 6, py, 13, 8, 60);
      sfx('dash', 1.15, 0.28);
    }

    const moveSpeed = dashTimer > 0 ? 230 : 112;
    px = Math.max(12, Math.min(W - 36, px + mx * moveSpeed * dt));
    py = Math.max(HUD_H + 10, Math.min(H - 12, py + my * moveSpeed * dt));

    // Engine trail
    if (ticks % 2 === 0) {
      particles.push({
        x: px - 8,
        y: py + (Math.random() * 4 - 2),
        vx: -70 - Math.random() * 35,
        vy: (Math.random() - 0.5) * 14,
        life: 0.18,
        maxLife: 0.18,
        colorIdx: dashTimer > 0 ? 13 : ticks % 4 === 0 ? 9 : 10,
        size: 2,
      });
    }

    // Fire plasma laser (A)
    if (held.has('A') && fireCd <= 0) {
      fireCd = spreadTimer > 0 ? 0.13 : 0.15;
      bullets.push({ x: px + 9, y: py, vx: 255, vy: 0, friendly: true, colorIdx: 13, size: 3 });
      if (spreadTimer > 0) {
        bullets.push({ x: px + 7, y: py - 3, vx: 240, vy: -46, friendly: true, colorIdx: 15, size: 2 });
        bullets.push({ x: px + 7, y: py + 3, vx: 240, vy: 46, friendly: true, colorIdx: 15, size: 2 });
      }
      sfx('laser', spreadTimer > 0 ? 1.2 : 1.0, 0.22);
    }

    // Spawn enemies
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnEnemy();
      spawnTimer = Math.max(0.42, 1.22 - wave * 0.08);
    }

    // Update bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < -10 || b.x > W + 10 || b.y < HUD_H - 4 || b.y > H + 10) {
        bullets.splice(i, 1);
        continue;
      }
      if (!b.friendly) {
        if (Math.abs(b.x - px) < 7 && Math.abs(b.y - py) < 6) {
          bullets.splice(i, 1);
          damagePlayer();
        }
      }
    }

    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.phase += dt * 3.4;
      if (e.hitFlash > 0) e.hitFlash -= dt;

      if (e.kind === 'boss') {
        if (e.x > W - 44) e.x += e.vx * dt;
        e.y = 88 + Math.sin(e.phase * 0.7) * 44;
        e.fireCd -= dt;
        if (e.fireCd <= 0) {
          e.fireCd = 0.85;
          for (const vy of [-52, 0, 52]) {
            bullets.push({ x: e.x - 14, y: e.y, vx: -118, vy, friendly: false, colorIdx: 7, size: 3 });
          }
          sfx('laser', 0.65, 0.2);
        }
      } else {
        e.x += e.vx * dt;
        if (e.kind === 'interceptor') {
          e.y = Math.max(HUD_H + 10, Math.min(H - 12, e.baseY + Math.sin(e.phase) * 24));
        }
        e.fireCd -= dt;
        if (e.kind === 'cruiser' && e.fireCd <= 0 && e.x < W - 16) {
          e.fireCd = 1.35;
          bullets.push({ x: e.x - 8, y: e.y, vx: -115, vy: 0, friendly: false, colorIdx: 10, size: 3 });
        }
      }

      if (e.x < -28) {
        enemies.splice(i, 1);
        continue;
      }

      const hitW = e.kind === 'boss' ? 16 : e.kind === 'cruiser' ? 10 : 8;
      const hitH = e.kind === 'boss' ? 18 : e.kind === 'cruiser' ? 9 : 7;

      // Check player bullets
      let destroyed = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (!b.friendly) continue;
        if (Math.abs(b.x - e.x) < hitW && Math.abs(b.y - e.y) < hitH) {
          bullets.splice(j, 1);
          e.hp--;
          e.hitFlash = 0.08;
          emitBurst(b.x, b.y, 9, 4, 48);
          if (e.hp <= 0) {
            destroyed = true;
            break;
          } else {
            sfx('hit', 1.35, 0.18);
          }
        }
      }

      if (destroyed) {
        const pts = (e.kind === 'boss' ? 500 : e.kind === 'cruiser' ? 120 : e.kind === 'interceptor' ? 75 : 40) * combo;
        score += pts;
        combo = Math.min(5, combo + 1);
        comboTimer = 2.4;
        persistHighScore();
        emitBurst(e.x, e.y, e.kind === 'boss' ? 15 : 10, e.kind === 'boss' ? 22 : 11, e.kind === 'boss' ? 120 : 85);
        sfx('explosion', e.kind === 'boss' ? 0.75 : 1.05, 0.32);

        if (e.kind === 'boss') {
          bossActive = false;
          wave++;
          waveKills = 0;
          waveTarget = 8 + wave * 2;
          pickups.push({ x: e.x, y: e.y, kind: 'shield', life: 8 });
          sfx('level_up', 1.0, 0.32);
        } else {
          waveKills++;
          if (Math.random() < 0.24) {
            const pKind = Math.random() < 0.45 ? 'spread' : Math.random() < 0.75 ? 'star' : 'shield';
            pickups.push({ x: e.x, y: e.y, kind: pKind, life: 7 });
          }
          if (waveKills >= waveTarget && wave % 3 !== 0) {
            wave++;
            waveKills = 0;
            waveTarget = 8 + wave * 2;
            sfx('level_up', 1.1, 0.28);
          }
        }
        enemies.splice(i, 1);
        continue;
      }

      // Check player collision
      if (Math.abs(e.x - px) < hitW + 4 && Math.abs(e.y - py) < hitH + 3) {
        damagePlayer();
      }
    }

    // Update pickups
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.x -= 36 * dt;
      p.life -= dt;
      if (p.life <= 0 || p.x < -12) {
        pickups.splice(i, 1);
        continue;
      }
      if (Math.abs(p.x - px) < 11 && Math.abs(p.y - py) < 11) {
        if (p.kind === 'spread') {
          spreadTimer = 9;
          sfx('powerup', 1.15, 0.3);
        } else if (p.kind === 'shield') {
          shield = Math.min(2, shield + 1);
          sfx('powerup', 0.95, 0.3);
        } else {
          score += 150 * combo;
          persistHighScore();
          sfx('gem', 1.2, 0.28);
        }
        emitBurst(p.x, p.y, 11, 8, 65);
        pickups.splice(i, 1);
      }
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    prevHeld = new Set(held);
  });

  k.onDraw(() => {
    const ox = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;
    const oy = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;

    // Deep space horizon bands
    k.drawRect({ pos: k.vec2(0, 0), width: W, height: H, color: col(0) });
    k.drawRect({ pos: k.vec2(0, H - 34), width: W, height: 18, color: col(1) });
    k.drawRect({ pos: k.vec2(0, H - 16), width: W, height: 16, color: col(2) });

    // Synthwave horizon grid line
    k.drawRect({ pos: k.vec2(0, H - 16), width: W, height: 1, color: col(14) });

    // Parallax stars
    for (const s of stars) {
      const cIdx = s.layer === 0 ? 3 : s.layer === 1 ? 5 : 6;
      const sz = s.layer === 2 ? 2 : 1;
      k.drawRect({ pos: k.vec2(Math.round(s.x) + ox, Math.round(s.y) + oy), width: sz, height: sz, color: col(cIdx) });
    }

    if (mode === 'title') {
      drawText('NEON DRIFT', 56, 36, 13, 3);
      drawText('NEON DRIFT', 55, 35, 6, 3);
      drawText('SLOPBOY 2000 WIDE · 16 COLORS', 38, 60, 15, 1);
      drawText('A: PLASMA  B: PHASE DASH', 48, 82, 9, 1);
      if (Math.floor(ticks / 22) % 2 === 0) {
        drawText('PRESS A OR START', 64, 108, 11, 2);
      }
      drawText(`BEST ${highScore}`, 90, 132, 5, 1);
      return;
    }

    // Pickups
    for (const p of pickups) {
      const cIdx = p.kind === 'spread' ? 15 : p.kind === 'shield' ? 12 : 9;
      k.drawRect({ pos: k.vec2(Math.round(p.x - 4) + ox, Math.round(p.y - 4) + oy), width: 8, height: 8, color: col(cIdx) });
      k.drawRect({ pos: k.vec2(Math.round(p.x - 2) + ox, Math.round(p.y - 2) + oy), width: 4, height: 4, color: col(6) });
    }

    // Bullets
    for (const b of bullets) {
      k.drawRect({
        pos: k.vec2(Math.round(b.x - b.size) + ox, Math.round(b.y - 1) + oy),
        width: b.size * 2,
        height: 2,
        color: col(b.colorIdx),
      });
    }

    // Enemies
    for (const e of enemies) {
      const ex = Math.round(e.x) + ox;
      const ey = Math.round(e.y) + oy;
      const flash = e.hitFlash > 0;
      if (e.kind === 'boss') {
        k.drawRect({ pos: k.vec2(ex - 16, ey - 16), width: 32, height: 32, color: col(flash ? 6 : 14) });
        k.drawRect({ pos: k.vec2(ex - 12, ey - 12), width: 24, height: 24, color: col(flash ? 9 : 1) });
        k.drawRect({ pos: k.vec2(ex - 8, ey - 6), width: 14, height: 12, color: col(7) });
        k.drawRect({ pos: k.vec2(ex - 4, ey - 3), width: 6, height: 6, color: col(9) });
        // Boss HP bar
        const ratio = Math.max(0, e.hp / e.maxHp);
        k.drawRect({ pos: k.vec2(ex - 16, ey - 22), width: 32, height: 3, color: col(1) });
        k.drawRect({ pos: k.vec2(ex - 16, ey - 22), width: Math.round(32 * ratio), height: 3, color: col(7) });
      } else if (e.kind === 'cruiser') {
        k.drawRect({ pos: k.vec2(ex - 9, ey - 7), width: 18, height: 14, color: col(flash ? 6 : 10) });
        k.drawRect({ pos: k.vec2(ex - 5, ey - 4), width: 8, height: 8, color: col(7) });
        k.drawRect({ pos: k.vec2(ex - 2, ey - 2), width: 4, height: 4, color: col(9) });
      } else if (e.kind === 'interceptor') {
        k.drawRect({ pos: k.vec2(ex - 7, ey - 5), width: 14, height: 10, color: col(flash ? 6 : 15) });
        k.drawRect({ pos: k.vec2(ex - 4, ey - 2), width: 8, height: 4, color: col(6) });
      } else {
        k.drawRect({ pos: k.vec2(ex - 6, ey - 4), width: 12, height: 8, color: col(flash ? 6 : 7) });
        k.drawRect({ pos: k.vec2(ex - 3, ey - 2), width: 4, height: 4, color: col(9) });
      }
    }

    // Player Starfighter
    if (invulnTimer <= 0 || Math.floor(ticks / 3) % 2 === 0) {
      const sx = Math.round(px) + ox;
      const sy = Math.round(py) + oy;
      // Shield halo
      if (shield > 0) {
        k.drawRect({ pos: k.vec2(sx - 10, sy - 8), width: 22, height: 1, color: col(12) });
        k.drawRect({ pos: k.vec2(sx - 10, sy + 7), width: 22, height: 1, color: col(12) });
      }
      // Wings & fuselage
      k.drawRect({ pos: k.vec2(sx - 8, sy - 6), width: 9, height: 12, color: col(dashTimer > 0 ? 13 : 4) });
      k.drawRect({ pos: k.vec2(sx - 6, sy - 3), width: 15, height: 6, color: col(6) });
      k.drawRect({ pos: k.vec2(sx + 6, sy - 1), width: 5, height: 2, color: col(13) });
      k.drawRect({ pos: k.vec2(sx, sy - 2), width: 5, height: 4, color: col(15) });
    }

    // Particles
    for (const pt of particles) {
      k.drawRect({
        pos: k.vec2(Math.round(pt.x) + ox, Math.round(pt.y) + oy),
        width: pt.size,
        height: pt.size,
        color: col(pt.colorIdx),
      });
    }

    // Top HUD Bar
    k.drawRect({ pos: k.vec2(0, 0), width: W, height: HUD_H, color: col(1) });
    k.drawRect({ pos: k.vec2(0, HUD_H - 1), width: W, height: 1, color: col(3) });
    drawText(`SC ${score}`, 6, 5, 6, 1);
    drawText(`W${wave}`, 84, 5, 13, 1);
    if (combo > 1) drawText(`X${combo}`, 108, 5, 9, 1);
    if (spreadTimer > 0) drawText('SPREAD', 132, 5, 15, 1);

    // HP & Shield pips
    for (let i = 0; i < maxHp; i++) {
      k.drawRect({ pos: k.vec2(W - 46 + i * 7, 5), width: 5, height: 5, color: col(i < hp ? 7 : 2) });
    }
    if (shield > 0) {
      k.drawRect({ pos: k.vec2(W - 14, 5), width: 8, height: 5, color: col(12) });
    }

    if (mode === 'paused') {
      k.drawRect({ pos: k.vec2(72, 62), width: 96, height: 34, color: col(1) });
      k.drawRect({ pos: k.vec2(72, 62), width: 96, height: 2, color: col(13) });
      drawText('PAUSED', 96, 74, 6, 2);
    }

    if (mode === 'gameover') {
      k.drawRect({ pos: k.vec2(48, 44), width: 144, height: 70, color: col(1) });
      k.drawRect({ pos: k.vec2(48, 44), width: 144, height: 2, color: col(7) });
      drawText('GAME OVER', 84, 54, 7, 2);
      drawText(`SCORE ${score}  BEST ${highScore}`, 66, 76, 6, 1);
      drawText('PRESS A OR START', 76, 94, 11, 1);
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
