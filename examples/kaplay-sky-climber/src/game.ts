import kaplay from 'kaplay';

export interface SkyClimberHostContext {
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

type GameMode = 'title' | 'playing' | 'paused' | 'stageclear' | 'victory' | 'gameover';

interface Platform {
  x: number;
  y: number;
  w: number;
  h: number;
  baseX: number;
  baseY: number;
  moveX: number;
  moveY: number;
  speed: number;
  phase: number;
  spring?: boolean;
  dx: number;
  dy: number;
}

interface Coin {
  x: number;
  y: number;
  kind: 'coin' | 'gem';
  collected: boolean;
}

interface Drone {
  x: number;
  y: number;
  baseX: number;
  range: number;
  speed: number;
  phase: number;
}

interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  shade: 0 | 1 | 2 | 3;
}

interface Trail {
  x: number;
  y: number;
  life: number;
}

interface StageSpec {
  name: string;
  width: number;
  spawnX: number;
  spawnY: number;
  checkpointX: number;
  checkpointY: number;
  goalX: number;
  goalY: number;
  platforms: readonly Omit<Platform, 'baseX' | 'baseY' | 'dx' | 'dy'>[];
  coins: readonly Omit<Coin, 'collected'>[];
  drones: readonly Omit<Drone, 'x'>[];
}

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
  '!': ['010', '010', '010', '000', '010'],
  '/': ['001', '001', '010', '100', '100'],
  '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

const STAGES: readonly StageSpec[] = [
  {
    name: 'WINDY RIDGE',
    width: 340,
    spawnX: 16,
    spawnY: 106,
    checkpointX: 170,
    checkpointY: 82,
    goalX: 308,
    goalY: 60,
    platforms: [
      { x: 0, y: 122, w: 64, h: 22, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 76, y: 108, w: 36, h: 10, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 122, y: 96, w: 28, h: 8, moveX: 0, moveY: 12, speed: 2.1, phase: 0 },
      { x: 158, y: 96, w: 46, h: 12, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 218, y: 86, w: 30, h: 8, moveX: 14, moveY: 0, speed: 2.0, phase: 1.2 },
      { x: 266, y: 98, w: 18, h: 8, moveX: 0, moveY: 0, speed: 0, phase: 0, spring: true },
      { x: 294, y: 78, w: 46, h: 66, moveX: 0, moveY: 0, speed: 0, phase: 0 },
    ],
    coins: [
      { x: 46, y: 106, kind: 'coin' },
      { x: 86, y: 92, kind: 'coin' },
      { x: 98, y: 92, kind: 'coin' },
      { x: 132, y: 72, kind: 'coin' },
      { x: 228, y: 68, kind: 'coin' },
      { x: 272, y: 50, kind: 'gem' },
    ],
    drones: [
      { baseX: 182, y: 74, range: 18, speed: 2.1, phase: 0 },
    ],
  },
  {
    name: 'IRON BRIDGES',
    width: 360,
    spawnX: 14,
    spawnY: 104,
    checkpointX: 182,
    checkpointY: 74,
    goalX: 326,
    goalY: 50,
    platforms: [
      { x: 0, y: 120, w: 50, h: 24, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 64, y: 110, w: 26, h: 8, moveX: 12, moveY: 0, speed: 2.3, phase: 0 },
      { x: 112, y: 94, w: 24, h: 8, moveX: 0, moveY: 0, speed: 0, phase: 0, spring: true },
      { x: 112, y: 46, w: 26, h: 8, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 164, y: 88, w: 44, h: 12, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 224, y: 82, w: 26, h: 8, moveX: 0, moveY: 16, speed: 2.4, phase: 0.7 },
      { x: 266, y: 72, w: 28, h: 8, moveX: 12, moveY: 0, speed: 2.5, phase: 2.0 },
      { x: 312, y: 68, w: 48, h: 76, moveX: 0, moveY: 0, speed: 0, phase: 0 },
    ],
    coins: [
      { x: 74, y: 92, kind: 'coin' },
      { x: 121, y: 30, kind: 'gem' },
      { x: 148, y: 74, kind: 'coin' },
      { x: 234, y: 54, kind: 'coin' },
      { x: 276, y: 54, kind: 'coin' },
      { x: 290, y: 54, kind: 'coin' },
    ],
    drones: [
      { baseX: 102, y: 76, range: 18, speed: 2.5, phase: 0.4 },
      { baseX: 248, y: 62, range: 20, speed: 2.6, phase: 1.9 },
    ],
  },
  {
    name: 'CLOUD CITADEL',
    width: 380,
    spawnX: 14,
    spawnY: 104,
    checkpointX: 192,
    checkpointY: 76,
    goalX: 344,
    goalY: 42,
    platforms: [
      { x: 0, y: 120, w: 46, h: 24, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 64, y: 104, w: 22, h: 8, moveX: 0, moveY: 14, speed: 2.5, phase: 0 },
      { x: 108, y: 92, w: 24, h: 8, moveX: 14, moveY: 0, speed: 2.7, phase: 1.1 },
      { x: 150, y: 108, w: 18, h: 8, moveX: 0, moveY: 0, speed: 0, phase: 0, spring: true },
      { x: 176, y: 90, w: 40, h: 10, moveX: 0, moveY: 0, speed: 0, phase: 0 },
      { x: 232, y: 78, w: 24, h: 8, moveX: 14, moveY: 0, speed: 2.8, phase: 0.3 },
      { x: 274, y: 88, w: 20, h: 8, moveX: 0, moveY: 0, speed: 0, phase: 0, spring: true },
      { x: 300, y: 64, w: 22, h: 8, moveX: 0, moveY: 12, speed: 2.6, phase: 1.6 },
      { x: 332, y: 60, w: 48, h: 84, moveX: 0, moveY: 0, speed: 0, phase: 0 },
    ],
    coins: [
      { x: 72, y: 78, kind: 'coin' },
      { x: 118, y: 74, kind: 'coin' },
      { x: 156, y: 60, kind: 'gem' },
      { x: 242, y: 60, kind: 'coin' },
      { x: 280, y: 40, kind: 'gem' },
      { x: 308, y: 42, kind: 'coin' },
    ],
    drones: [
      { baseX: 90, y: 74, range: 16, speed: 2.6, phase: 0 },
      { baseX: 214, y: 64, range: 18, speed: 2.8, phase: 1.4 },
      { baseX: 296, y: 48, range: 16, speed: 3.0, phase: 2.5 },
    ],
  },
];

export default function createSkyClimber(
  kInit: typeof kaplay,
  canvas: HTMLCanvasElement,
  host?: SkyClimberHostContext,
) {
  const k = kInit({
    canvas,
    width: 160,
    height: 144,
    scale: 1,
    pixelDensity: 1,
    maxFPS: 60,
    global: false,
    crisp: true,
    background: [220, 233, 177],
    touchToMouse: false,
    debug: false,
    loadingScreen: false,
  });

  const S0 = k.rgb(220, 233, 177);
  const S1 = k.rgb(170, 194, 130);
  const S2 = k.rgb(100, 132, 104);
  const S3 = k.rgb(40, 72, 62);
  const SHADES = [S0, S1, S2, S3] as const;

  const sfx = (id: string, gain = 0.28, pitch = 1): void => {
    if (host?.audio?.playSfx) {
      host.audio.playSfx(id, { gain, pitch });
    } else if (host?.audio?.playTone) {
      host.audio.playTone(440 * pitch, 65, 'square', Math.min(0.3, gain));
    }
  };

  let mode: GameMode = 'title';
  let held = new Set<string>();
  let prevHeld = new Set<string>();
  let inputPackets = 0;
  let updates = 0;
  let elapsed = 0;
  let hostPaused = false;

  let stageIndex = 0;
  let score = 0;
  let highScore = 0;
  let lives = 3;
  let stageClearTimer = 0;
  let shakeTimer = 0;
  let comboCount = 0;
  let comboTimer = 0;

  let px = 16;
  let py = 106;
  const pw = 8;
  const ph = 11;
  let vx = 0;
  let vy = 0;
  let facing = 1;
  let grounded = false;
  let wasGrounded = false;
  let coyoteTimer = 0;
  let jumpBuffer = 0;
  let doubleJumpReady = true;
  let dashReady = true;
  let dashTimer = 0;
  let invuln = 0;
  let camX = 0;
  let checkpointActive = false;
  let respawnX = 16;
  let respawnY = 106;

  let platforms: Platform[] = [];
  let coins: Coin[] = [];
  let drones: Drone[] = [];
  let dust: Dust[] = [];
  let trails: Trail[] = [];

  if (host?.storage) {
    const raw = host.storage.load();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { highScore?: unknown };
        if (typeof parsed.highScore === 'number' && Number.isFinite(parsed.highScore)) {
          highScore = Math.max(0, Math.floor(parsed.highScore));
        }
      } catch {
        // Ignore corrupt save
      }
    }
  }

  let saveDirty = false;
  let saveCooldown = 0;

  const flushHighScore = (): void => {
    if (saveDirty && saveCooldown <= 0) {
      host?.storage?.save(JSON.stringify({ highScore }));
      saveDirty = false;
      saveCooldown = 0.6;
    }
  };

  const persistHighScore = (): void => {
    if (score > highScore) {
      highScore = score;
      saveDirty = true;
      flushHighScore();
    }
  };

  const spawnDust = (x: number, y: number, count: number, shade: 0 | 1 | 2 | 3 = 2): void => {
    for (let i = 0; i < count; i++) {
      dust.push({
        x,
        y,
        vx: (Math.random() - 0.5) * 48,
        vy: -10 - Math.random() * 28,
        life: 0.22 + Math.random() * 0.16,
        shade,
      });
    }
  };

  const loadStage = (idx: number): void => {
    stageIndex = idx;
    const spec = STAGES[stageIndex];
    px = spec.spawnX;
    py = spec.spawnY;
    respawnX = spec.spawnX;
    respawnY = spec.spawnY;
    checkpointActive = false;
    vx = 0;
    vy = 0;
    facing = 1;
    grounded = false;
    wasGrounded = false;
    coyoteTimer = 0;
    jumpBuffer = 0;
    doubleJumpReady = true;
    dashReady = true;
    dashTimer = 0;
    invuln = 0;
    camX = 0;
    dust = [];
    trails = [];

    platforms = spec.platforms.map((p) => ({
      ...p,
      baseX: p.x,
      baseY: p.y,
      dx: 0,
      dy: 0,
    }));
    coins = spec.coins.map((c) => ({ ...c, collected: false }));
    drones = spec.drones.map((d) => ({ ...d, x: d.baseX }));
  };

  const resetRun = (): void => {
    score = 0;
    lives = 3;
    comboCount = 0;
    comboTimer = 0;
    shakeTimer = 0;
    loadStage(0);
  };

  resetRun();

  const justPressed = (btn: string): boolean => held.has(btn) && !prevHeld.has(btn);
  const overlaps = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean =>
    ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

  const damageOrRespawn = (): void => {
    if (invuln > 0 || mode !== 'playing') return;
    lives -= 1;
    shakeTimer = 0.24;
    spawnDust(px + pw * 0.5, py + ph * 0.5, 8, 3);
    if (lives <= 0) {
      lives = 0;
      persistHighScore();
      mode = 'gameover';
      sfx('gameover', 0.32, 1);
      return;
    }
    sfx('hurt', 0.3, 1);
    px = respawnX;
    py = respawnY;
    vx = 0;
    vy = 0;
    dashTimer = 0;
    doubleJumpReady = true;
    dashReady = true;
    invuln = 1.1;
  };

  const updatePlaying = (dt: number): void => {
    if (justPressed('START')) {
      mode = 'paused';
      sfx('pause', 0.24, 1);
      return;
    }

    const spec = STAGES[stageIndex];
    if (invuln > 0) invuln = Math.max(0, invuln - dt);
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    if (comboTimer > 0) {
      comboTimer = Math.max(0, comboTimer - dt);
      if (comboTimer === 0) comboCount = 0;
    }

    for (const p of platforms) {
      const prevX = p.x;
      const prevY = p.y;
      if (p.moveX !== 0) p.x = p.baseX + Math.sin(elapsed * p.speed + p.phase) * p.moveX;
      if (p.moveY !== 0) p.y = p.baseY + Math.sin(elapsed * p.speed + p.phase) * p.moveY;
      p.dx = p.x - prevX;
      p.dy = p.y - prevY;
    }

    for (const d of drones) {
      d.x = d.baseX + Math.sin(elapsed * d.speed + d.phase) * d.range;
    }

    const moveDir = Number(held.has('RIGHT')) - Number(held.has('LEFT'));
    if (moveDir !== 0) facing = moveDir;

    if (justPressed('A')) {
      jumpBuffer = 0.11;
    } else if (jumpBuffer > 0) {
      jumpBuffer = Math.max(0, jumpBuffer - dt);
    }

    if (grounded) {
      coyoteTimer = 0.1;
      doubleJumpReady = true;
      dashReady = true;
    } else if (coyoteTimer > 0) {
      coyoteTimer = Math.max(0, coyoteTimer - dt);
    }

    if (justPressed('B') && dashReady && dashTimer === 0) {
      dashReady = false;
      dashTimer = 0.14;
      vx = facing * 192;
      vy = 0;
      sfx('dash', 0.28, 1.05);
      spawnDust(px + pw * 0.5, py + ph * 0.5, 5, 2);
    }

    if (dashTimer > 0) {
      dashTimer = Math.max(0, dashTimer - dt);
      if (updates % 2 === 0) trails.push({ x: px, y: py, life: 0.16 });
    } else {
      const accel = grounded ? 640 : 420;
      const maxSpeed = 86;
      if (moveDir !== 0) {
        vx += moveDir * accel * dt;
        vx = Math.max(-maxSpeed, Math.min(maxSpeed, vx));
      } else {
        const friction = grounded ? 620 : 180;
        if (Math.abs(vx) <= friction * dt) vx = 0;
        else vx -= Math.sign(vx) * friction * dt;
      }

      if (jumpBuffer > 0) {
        if (coyoteTimer > 0) {
          vy = -172;
          grounded = false;
          coyoteTimer = 0;
          jumpBuffer = 0;
          sfx('jump', 0.28, 1);
          spawnDust(px + pw * 0.5, py + ph, 4, 2);
        } else if (doubleJumpReady) {
          vy = -156;
          doubleJumpReady = false;
          jumpBuffer = 0;
          sfx('double_jump', 0.28, 1.08);
          spawnDust(px + pw * 0.5, py + ph, 6, 1);
        }
      }

      if (!held.has('A') && vy < -75) {
        vy *= Math.pow(0.08, dt);
      }

      vy = Math.min(240, vy + 460 * dt);
    }

    px = Math.max(2, Math.min(spec.width - pw - 2, px + vx * dt));
    for (const p of platforms) {
      if (overlaps(px, py, pw, ph, p.x, p.y, p.w, p.h)) {
        if (vx > 0) px = p.x - pw;
        else if (vx < 0) px = p.x + p.w;
        vx = 0;
      }
    }

    const prevBottom = py + ph;
    py += vy * dt;
    wasGrounded = grounded;
    grounded = false;

    for (const p of platforms) {
      if (overlaps(px, py, pw, ph, p.x, p.y, p.w, p.h)) {
        if (vy >= 0 && prevBottom <= p.y + 8) {
          py = p.y - ph;
          if (p.spring) {
            vy = -238;
            doubleJumpReady = true;
            dashReady = true;
            sfx('jump', 0.3, 1.42);
            spawnDust(px + pw * 0.5, py + ph, 7, 0);
          } else {
            if (!wasGrounded && vy > 95) {
              sfx('land', 0.22, 1);
              spawnDust(px + pw * 0.5, py + ph, 4, 2);
            }
            vy = 0;
            grounded = true;
            px = Math.max(2, Math.min(spec.width - pw - 2, px + p.dx));
          }
        } else if (vy < 0) {
          py = p.y + p.h;
          vy = 0;
        }
      }
    }

    if (py > 148) {
      damageOrRespawn();
      return;
    }

    if (!checkpointActive && overlaps(px, py, pw, ph, spec.checkpointX - 2, spec.checkpointY - 12, 12, 24)) {
      checkpointActive = true;
      respawnX = spec.checkpointX;
      respawnY = spec.checkpointY - 4;
      score += 100;
      persistHighScore();
      sfx('checkpoint', 0.3, 1);
      spawnDust(spec.checkpointX + 3, spec.checkpointY, 8, 0);
    }

    for (const c of coins) {
      if (c.collected) continue;
      if (overlaps(px, py, pw, ph, c.x - 1, c.y - 1, 9, 9)) {
        c.collected = true;
        comboCount = Math.min(6, comboCount + 1);
        comboTimer = 1.5;
        if (c.kind === 'gem') {
          score += 200;
          sfx('gem', 0.3, 1.05);
        } else {
          score += 50 + (comboCount - 1) * 10;
          sfx('coin', 0.26, Math.min(1.65, 1 + (comboCount - 1) * 0.11));
        }
        persistHighScore();
        spawnDust(c.x + 3, c.y + 3, 5, 0);
      }
    }

    for (const d of drones) {
      if (overlaps(px + 1, py + 1, pw - 2, ph - 2, d.x, d.y, 10, 8)) {
        damageOrRespawn();
        return;
      }
    }

    if (overlaps(px, py, pw, ph, spec.goalX, spec.goalY, 14, 18)) {
      score += 300 + lives * 50;
      persistHighScore();
      spawnDust(spec.goalX + 7, spec.goalY + 9, 12, 0);
      if (stageIndex + 1 < STAGES.length) {
        mode = 'stageclear';
        stageClearTimer = 1.45;
        sfx('level_up', 0.32, 1);
      } else {
        mode = 'victory';
        sfx('win', 0.34, 1);
      }
      return;
    }

    const targetCam = Math.max(0, Math.min(spec.width - 160, px - 58));
    camX += (targetCam - camX) * Math.min(1, dt * 8);

    for (let i = dust.length - 1; i >= 0; i--) {
      const p = dust[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) dust.splice(i, 1);
    }
    for (let i = trails.length - 1; i >= 0; i--) {
      trails[i].life -= dt;
      if (trails[i].life <= 0) trails.splice(i, 1);
    }
  };

  k.onUpdate(() => {
    if (hostPaused) return;
    updates++;
    const dt = Math.min(k.dt(), 0.05);
    elapsed += dt;
    if (saveCooldown > 0) saveCooldown = Math.max(0, saveCooldown - dt);
    flushHighScore();

    if (mode === 'title') {
      if (justPressed('START') || justPressed('A')) {
        resetRun();
        mode = 'playing';
        sfx('ui_select', 0.28, 1);
      }
    } else if (mode === 'paused') {
      if (justPressed('START') || justPressed('B')) {
        mode = 'playing';
        sfx('ui_select', 0.22, 1.1);
      }
    } else if (mode === 'stageclear') {
      stageClearTimer -= dt;
      if (stageClearTimer <= 0) {
        loadStage(stageIndex + 1);
        mode = 'playing';
      }
    } else if (mode === 'victory' || mode === 'gameover') {
      if (justPressed('START') || justPressed('A')) {
        resetRun();
        mode = 'playing';
        sfx('ui_select', 0.28, 1);
      }
    } else {
      updatePlaying(dt);
    }

    prevHeld = new Set(held);
  });

  const drawText = (text: string, x: number, y: number, shade: 0 | 1 | 2 | 3, scale = 1): void => {
    const upper = text.toUpperCase();
    const color = SHADES[shade];
    let cx = Math.round(x);
    const cy = Math.round(y);
    for (let i = 0; i < upper.length; i++) {
      const glyph = FONT_3X5[upper[i]] ?? FONT_3X5[' '];
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 3; col++) {
          if (glyph[row][col] === '1') {
            k.drawRect({
              pos: k.vec2(cx + col * scale, cy + row * scale),
              width: scale,
              height: scale,
              color,
            });
          }
        }
      }
      cx += 4 * scale;
    }
  };

  const drawCentered = (text: string, y: number, shade: 0 | 1 | 2 | 3, scale = 1): void => {
    const width = Math.max(0, text.length * 4 * scale - scale);
    drawText(text, Math.floor((160 - width) * 0.5), y, shade, scale);
  };

  const drawWorld = (ox: number, oy: number): void => {
    const spec = STAGES[stageIndex];

    k.drawRect({ pos: k.vec2(0, 12), width: 160, height: 132, color: S0 });

    const cloudShift = Math.floor(camX * 0.25 + elapsed * 4) % 160;
    for (let i = -1; i <= 2; i++) {
      const cx = i * 76 - (cloudShift % 76);
      k.drawRect({ pos: k.vec2(cx, 24), width: 26, height: 6, color: S1 });
      k.drawRect({ pos: k.vec2(cx + 5, 20), width: 14, height: 4, color: S1 });
      k.drawRect({ pos: k.vec2(cx + 34, 40), width: 20, height: 5, color: S1 });
    }

    const ridgeShift = Math.floor(camX * 0.4) % 64;
    for (let rx = -64; rx < 224; rx += 64) {
      const bx = rx - ridgeShift;
      k.drawRect({ pos: k.vec2(bx, 118), width: 42, height: 26, color: S1 });
      k.drawRect({ pos: k.vec2(bx + 10, 108), width: 24, height: 10, color: S1 });
      k.drawRect({ pos: k.vec2(bx + 36, 124), width: 30, height: 20, color: S1 });
    }

    const sx = (worldX: number) => Math.round(worldX - camX + ox);
    const sy = (worldY: number) => Math.round(worldY + oy);

    for (const p of platforms) {
      const x = sx(p.x);
      const y = sy(p.y);
      if (x + p.w < -4 || x > 164) continue;
      if (p.spring) {
        k.drawRect({ pos: k.vec2(x, y + 3), width: p.w, height: p.h - 3, color: S3 });
        k.drawRect({ pos: k.vec2(x + 1, y), width: p.w - 2, height: 3, color: S1 });
        k.drawRect({ pos: k.vec2(x + 3, y + 1), width: p.w - 6, height: 1, color: S0 });
      } else {
        k.drawRect({ pos: k.vec2(x, y), width: p.w, height: p.h, color: S3 });
        k.drawRect({ pos: k.vec2(x + 1, y + 1), width: p.w - 2, height: 2, color: S1 });
        if (p.h > 8) {
          k.drawRect({ pos: k.vec2(x + 1, y + 4), width: p.w - 2, height: p.h - 5, color: S2 });
        }
      }
    }

    const cpx = sx(spec.checkpointX);
    const cpy = sy(spec.checkpointY);
    k.drawRect({ pos: k.vec2(cpx, cpy - 10), width: 2, height: 24, color: S3 });
    const flagY = checkpointActive ? cpy - 10 : cpy + 2;
    k.drawRect({ pos: k.vec2(cpx + 2, flagY), width: 8, height: 5, color: checkpointActive ? S3 : S2 });
    if (checkpointActive) {
      k.drawRect({ pos: k.vec2(cpx + 4, flagY + 1), width: 3, height: 2, color: S0 });
    }

    const gx = sx(spec.goalX);
    const gy = sy(spec.goalY);
    const pulse = Math.floor(elapsed * 8) % 2;
    k.drawRect({ pos: k.vec2(gx, gy), width: 14, height: 18, color: S3 });
    k.drawRect({ pos: k.vec2(gx + 2, gy + 2), width: 10, height: 14, color: pulse ? S1 : S2 });
    k.drawRect({ pos: k.vec2(gx + 4, gy + 4), width: 6, height: 10, color: S0 });

    const bob = Math.round(Math.sin(elapsed * 6) * 1.5);
    for (const c of coins) {
      if (c.collected) continue;
      const cx = sx(c.x);
      const cy = sy(c.y + bob);
      if (cx < -10 || cx > 170) continue;
      if (c.kind === 'gem') {
        k.drawRect({ pos: k.vec2(cx + 2, cy), width: 4, height: 8, color: S3 });
        k.drawRect({ pos: k.vec2(cx, cy + 2), width: 8, height: 4, color: S3 });
        k.drawRect({ pos: k.vec2(cx + 2, cy + 2), width: 4, height: 4, color: S0 });
      } else {
        k.drawRect({ pos: k.vec2(cx + 1, cy), width: 5, height: 7, color: S3 });
        k.drawRect({ pos: k.vec2(cx + 2, cy + 1), width: 3, height: 5, color: S1 });
        k.drawRect({ pos: k.vec2(cx + 3, cy + 2), width: 1, height: 3, color: S0 });
      }
    }

    for (const d of drones) {
      const dx = sx(d.x);
      const dy = sy(d.y + Math.sin(elapsed * 7 + d.phase) * 2);
      if (dx < -14 || dx > 174) continue;
      k.drawRect({ pos: k.vec2(dx, dy + 1), width: 10, height: 7, color: S3 });
      k.drawRect({ pos: k.vec2(dx + 2, dy), width: 6, height: 1, color: S2 });
      k.drawRect({ pos: k.vec2(dx + 2, dy + 3), width: 2, height: 2, color: S0 });
      k.drawRect({ pos: k.vec2(dx + 6, dy + 3), width: 2, height: 2, color: S0 });
    }

    for (const t of trails) {
      k.drawRect({ pos: k.vec2(sx(t.x), sy(t.y)), width: pw, height: ph, color: S1 });
    }

    const blinkHide = invuln > 0 && Math.floor(elapsed * 20) % 2 === 0;
    if (!blinkHide) {
      const rx = sx(px);
      const ry = sy(py);
      const scarfX = facing >= 0 ? rx - 3 : rx + pw;
      const scarfWave = Math.round(Math.sin(elapsed * 14));
      k.drawRect({ pos: k.vec2(scarfX, ry + 4 + scarfWave), width: 3, height: 2, color: S2 });
      k.drawRect({ pos: k.vec2(rx, ry), width: pw, height: ph, color: S3 });
      k.drawRect({ pos: k.vec2(rx + 1, ry + 1), width: pw - 2, height: 3, color: S1 });
      const visorX = facing >= 0 ? rx + 4 : rx + 1;
      k.drawRect({ pos: k.vec2(visorX, ry + 2), width: 3, height: 2, color: S0 });
    }

    for (const p of dust) {
      k.drawRect({ pos: k.vec2(sx(p.x), sy(p.y)), width: 2, height: 2, color: SHADES[p.shade] });
    }

    k.drawRect({ pos: k.vec2(0, 0), width: 160, height: 12, color: S3 });
    drawText('S' + String(stageIndex + 1), 4, 3, 0, 1);
    drawText('HP:' + String(lives), 22, 3, 1, 1);
    if (dashReady) {
      k.drawRect({ pos: k.vec2(52, 4), width: 4, height: 4, color: S0 });
    }
    drawText(String(score).padStart(5, '0'), 134, 3, 0, 1);
  };

  k.onDraw(() => {
    if (mode === 'title') {
      k.drawRect({ pos: k.vec2(0, 0), width: 160, height: 144, color: S3 });
      k.drawRect({ pos: k.vec2(6, 6), width: 148, height: 132, color: S2 });
      k.drawRect({ pos: k.vec2(10, 10), width: 140, height: 124, color: S0 });

      k.drawRect({ pos: k.vec2(62, 36), width: 36, height: 8, color: S2 });
      k.drawRect({ pos: k.vec2(68, 28), width: 24, height: 8, color: S3 });
      k.drawRect({ pos: k.vec2(74, 22), width: 12, height: 6, color: S3 });
      k.drawRect({ pos: k.vec2(77, 23), width: 6, height: 3, color: S0 });

      drawCentered('SKY CLIMBER', 52, 3, 2);
      drawCentered('3-STAGE PLATFORMER', 68, 2, 1);
      drawCentered('A:2X JUMP  B:DASH', 84, 3, 1);
      drawCentered('BEST ' + String(highScore), 96, 2, 1);
      if (Math.floor(elapsed * 2.5) % 2 === 0) {
        drawCentered('PRESS START OR A', 114, 3, 1);
      }
      return;
    }

    const ox = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;
    const oy = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;
    drawWorld(ox, oy);

    if (mode === 'paused') {
      k.drawRect({ pos: k.vec2(32, 50), width: 96, height: 42, color: S3 });
      k.drawRect({ pos: k.vec2(34, 52), width: 92, height: 38, color: S0 });
      drawCentered('PAUSED', 60, 3, 2);
      drawCentered('START TO RESUME', 78, 2, 1);
    } else if (mode === 'stageclear') {
      k.drawRect({ pos: k.vec2(22, 48), width: 116, height: 42, color: S3 });
      k.drawRect({ pos: k.vec2(24, 50), width: 112, height: 38, color: S0 });
      drawCentered('STAGE CLEAR!', 58, 3, 1);
      drawCentered('NEXT: ' + STAGES[stageIndex + 1].name, 72, 2, 1);
    } else if (mode === 'victory') {
      k.drawRect({ pos: k.vec2(18, 36), width: 124, height: 70, color: S3 });
      k.drawRect({ pos: k.vec2(20, 38), width: 120, height: 66, color: S0 });
      drawCentered('SUMMIT REACHED', 48, 3, 1);
      drawCentered('ALL 3 STAGES CLEAR', 60, 2, 1);
      drawCentered('SCORE ' + String(score), 73, 3, 1);
      drawCentered('BEST  ' + String(highScore), 83, 2, 1);
      if (Math.floor(elapsed * 2.5) % 2 === 0) {
        drawCentered('START TO REPLAY', 94, 3, 1);
      }
    } else if (mode === 'gameover') {
      k.drawRect({ pos: k.vec2(20, 38), width: 120, height: 66, color: S3 });
      k.drawRect({ pos: k.vec2(22, 40), width: 116, height: 62, color: S0 });
      drawCentered('GAME OVER', 48, 3, 2);
      drawCentered('SCORE ' + String(score), 68, 3, 1);
      drawCentered('BEST  ' + String(highScore), 78, 2, 1);
      if (Math.floor(elapsed * 2.5) % 2 === 0) {
        drawCentered('START TO RETRY', 91, 3, 1);
      }
    }
  });

  return {
    setInput(keys: readonly string[]) {
      inputPackets++;
      held = new Set(keys);
    },
    getInputPackets() {
      return inputPackets;
    },
    getPlayerX() {
      return px;
    },
    getPlayerY() {
      return py;
    },
    getScore() {
      return score;
    },
    getHighScore() {
      return highScore;
    },
    getTicks() {
      return updates;
    },
    getAssetProgress() {
      return k.loadProgress();
    },
    pause() {
      hostPaused = true;
    },
    resume() {
      hostPaused = false;
    },
    restart() {
      hostPaused = false;
      held.clear();
      prevHeld.clear();
      resetRun();
      mode = 'playing';
    },
    stop() {
      k.quit();
    },
  };
}
