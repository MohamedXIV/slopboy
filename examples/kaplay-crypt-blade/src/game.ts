import kaplay from 'kaplay';

export interface CryptBladeHostContext {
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

type GameMode = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';
type EnemyKind = 'slime' | 'skull' | 'boss';

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Enemy {
  id: number;
  room: number;
  kind: EnemyKind;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  timer: number;
  phase: number;
  hitFlash: number;
  knockX: number;
  knockY: number;
}

interface Pickup {
  id: number;
  room: number;
  kind: 'gem' | 'key' | 'chest' | 'heart';
  x: number;
  y: number;
  collected: boolean;
}

interface SpikeTile {
  room: number;
  x: number;
  y: number;
  w: number;
  h: number;
  offset: number;
}

interface Orb {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  shade: 0 | 1 | 2 | 3;
}

interface Ghost {
  x: number;
  y: number;
  life: number;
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

const ROOM_PILLARS: readonly (readonly RectBox[])[] = [
  [
    { x: 42, y: 52, w: 14, h: 14 },
    { x: 104, y: 92, w: 14, h: 14 },
  ],
  [
    { x: 34, y: 66, w: 12, h: 28 },
    { x: 114, y: 66, w: 12, h: 28 },
  ],
  [
    { x: 74, y: 40, w: 12, h: 18 },
    { x: 74, y: 96, w: 12, h: 18 },
  ],
  [
    { x: 30, y: 44, w: 10, h: 10 },
    { x: 120, y: 44, w: 10, h: 10 },
    { x: 30, y: 106, w: 10, h: 10 },
    { x: 120, y: 106, w: 10, h: 10 },
  ],
];

const ROOM_NAMES = ['COURTYARD', 'VAULT', 'GAUNTLET', 'SANCTUM'] as const;

export default function createCryptBlade(
  kInit: typeof kaplay,
  canvas: HTMLCanvasElement,
  host?: CryptBladeHostContext,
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

  let score = 0;
  let highScore = 0;
  let room = 0;
  let hasKey = false;
  let bossGateOpen = false;
  let bossAlerted = false;
  let bannerText = '';
  let bannerTimer = 0;

  let px = 76;
  let py = 86;
  const pw = 10;
  const ph = 10;
  let faceX = 0;
  let faceY = -1;
  let hp = 5;
  const maxHp = 5;
  let invuln = 0;
  let slashTimer = 0;
  let slashCooldown = 0;
  let dashTimer = 0;
  let dashCooldown = 0;
  let dashDirX = 0;
  let dashDirY = -1;
  let shakeTimer = 0;
  let walkPhase = 0;

  let enemies: Enemy[] = [];
  let pickups: Pickup[] = [];
  let spikes: SpikeTile[] = [];
  let orbs: Orb[] = [];
  let sparks: Spark[] = [];
  let ghosts: Ghost[] = [];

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

  const showBanner = (text: string, duration = 1.6): void => {
    bannerText = text;
    bannerTimer = duration;
  };

  const spawnSparks = (x: number, y: number, count: number, shade: 0 | 1 | 2 | 3 = 3): void => {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      const spd = 24 + Math.random() * 44;
      sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.25 + Math.random() * 0.18,
        maxLife: 0.43,
        shade,
      });
    }
  };

  const resetRun = (): void => {
    score = 0;
    room = 0;
    hasKey = false;
    bossGateOpen = false;
    bossAlerted = false;
    px = 75;
    py = 90;
    faceX = 0;
    faceY = -1;
    hp = maxHp;
    invuln = 0;
    slashTimer = 0;
    slashCooldown = 0;
    dashTimer = 0;
    dashCooldown = 0;
    shakeTimer = 0;
    orbs = [];
    sparks = [];
    ghosts = [];
    showBanner('FIND THE KEY', 1.8);

    enemies = [
      { id: 1, room: 0, kind: 'slime', x: 34, y: 38, w: 10, h: 9, vx: 0, vy: 0, hp: 2, maxHp: 2, alive: true, timer: 0.6, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 2, room: 0, kind: 'slime', x: 118, y: 46, w: 10, h: 9, vx: 0, vy: 0, hp: 2, maxHp: 2, alive: true, timer: 1.1, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 3, room: 1, kind: 'skull', x: 56, y: 46, w: 10, h: 10, vx: 38, vy: 18, hp: 3, maxHp: 3, alive: true, timer: 0, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 4, room: 1, kind: 'skull', x: 96, y: 94, w: 10, h: 10, vx: -36, vy: -20, hp: 3, maxHp: 3, alive: true, timer: 0, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 5, room: 2, kind: 'slime', x: 98, y: 46, w: 10, h: 9, vx: 0, vy: 0, hp: 2, maxHp: 2, alive: true, timer: 0.4, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 6, room: 2, kind: 'skull', x: 112, y: 98, w: 10, h: 10, vx: -42, vy: 22, hp: 3, maxHp: 3, alive: true, timer: 0, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 7, room: 2, kind: 'skull', x: 46, y: 44, w: 10, h: 10, vx: 36, vy: 28, hp: 3, maxHp: 3, alive: true, timer: 0, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
      { id: 8, room: 3, kind: 'boss', x: 98, y: 68, w: 18, h: 18, vx: 0, vy: 0, hp: 10, maxHp: 10, alive: true, timer: 1.2, phase: 0, hitFlash: 0, knockX: 0, knockY: 0 },
    ];

    pickups = [
      { id: 1, room: 0, kind: 'gem', x: 24, y: 112, collected: false },
      { id: 2, room: 0, kind: 'gem', x: 128, y: 34, collected: false },
      { id: 3, room: 1, kind: 'key', x: 76, y: 38, collected: false },
      { id: 4, room: 1, kind: 'chest', x: 74, y: 74, collected: false },
      { id: 5, room: 2, kind: 'gem', x: 76, y: 74, collected: false },
      { id: 6, room: 2, kind: 'heart', x: 124, y: 38, collected: false },
    ];

    spikes = [
      { room: 2, x: 46, y: 72, w: 14, h: 14, offset: 0 },
      { room: 2, x: 100, y: 72, w: 14, h: 14, offset: 1.4 },
    ];
  };

  resetRun();

  const overlaps = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean =>
    ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

  const justPressed = (btn: string): boolean => held.has(btn) && !prevHeld.has(btn);

  const clampToRoom = (x: number, y: number, w: number, h: number, allowDoors: boolean): { x: number; y: number } => {
    let nx = x;
    let ny = y;
    const minX = 12;
    const maxX = 148 - w;
    const minY = 24;
    const maxY = 132 - h;

    const inVertDoor = ny + h * 0.5 > 68 && ny + h * 0.5 < 92;
    const inHorizDoor = nx + w * 0.5 > 68 && nx + w * 0.5 < 92;

    if (!allowDoors) {
      nx = Math.max(minX, Math.min(maxX, nx));
      ny = Math.max(minY, Math.min(maxY, ny));
    } else {
      const canNorth = room === 0 && inHorizDoor;
      const canSouth = room === 1 && inHorizDoor;
      const canEast = (room === 0 || (room === 2 && bossGateOpen)) && inVertDoor;
      const canWest = (room === 2 || room === 3) && inVertDoor;

      if (!canNorth && ny < minY) ny = minY;
      if (!canSouth && ny > maxY) ny = maxY;
      if (!canWest && nx < minX) nx = minX;
      if (!canEast && nx > maxX) nx = maxX;
    }

    const pillars = ROOM_PILLARS[room];
    for (const p of pillars) {
      if (overlaps(nx, ny, w, h, p.x, p.y, p.w, p.h)) {
        const overlapLeft = nx + w - p.x;
        const overlapRight = p.x + p.w - nx;
        const overlapTop = ny + h - p.y;
        const overlapBottom = p.y + p.h - ny;
        const minOverlap = Math.min(overlapLeft, overlapRight, overlapTop, overlapBottom);
        if (minOverlap === overlapLeft) nx = p.x - w;
        else if (minOverlap === overlapRight) nx = p.x + p.w;
        else if (minOverlap === overlapTop) ny = p.y - h;
        else ny = p.y + p.h;
      }
    }
    return { x: nx, y: ny };
  };

  const hurtPlayer = (fromX: number, fromY: number): void => {
    if (invuln > 0 || dashTimer > 0 || mode !== 'playing') return;
    hp -= 1;
    invuln = 0.95;
    shakeTimer = 0.22;
    const dx = px + pw * 0.5 - fromX;
    const dy = py + ph * 0.5 - fromY;
    const len = Math.hypot(dx, dy) || 1;
    const pushed = clampToRoom(px + (dx / len) * 10, py + (dy / len) * 10, pw, ph, false);
    px = pushed.x;
    py = pushed.y;
    spawnSparks(px + pw * 0.5, py + ph * 0.5, 6, 3);
    if (hp <= 0) {
      hp = 0;
      persistHighScore();
      mode = 'gameover';
      sfx('gameover', 0.32, 1);
    } else {
      sfx('hurt', 0.3, 1);
    }
  };

  const getSlashBox = (): RectBox => {
    const cx = px + pw * 0.5;
    const cy = py + ph * 0.5;
    if (Math.abs(faceX) >= Math.abs(faceY)) {
      return faceX >= 0
        ? { x: px + pw - 1, y: cy - 9, w: 14, h: 18 }
        : { x: px - 13, y: cy - 9, w: 14, h: 18 };
    }
    return faceY >= 0
      ? { x: cx - 9, y: py + ph - 1, w: 18, h: 14 }
      : { x: cx - 9, y: py - 13, w: 18, h: 14 };
  };

  const enterRoom = (nextRoom: number, nextX: number, nextY: number): void => {
    room = nextRoom;
    px = nextX;
    py = nextY;
    orbs = [];
    ghosts = [];
    showBanner(ROOM_NAMES[room], 1.2);
    if (room === 3 && !bossAlerted) {
      bossAlerted = true;
      showBanner('CRYPT WARDEN!', 1.8);
      sfx('boss_warn', 0.34, 1);
    } else {
      sfx('step', 0.18, 0.9);
    }
  };

  const updatePlaying = (dt: number): void => {
    if (justPressed('START')) {
      mode = 'paused';
      sfx('pause', 0.24, 1);
      return;
    }

    if (invuln > 0) invuln = Math.max(0, invuln - dt);
    if (slashTimer > 0) slashTimer = Math.max(0, slashTimer - dt);
    if (slashCooldown > 0) slashCooldown = Math.max(0, slashCooldown - dt);
    if (dashTimer > 0) dashTimer = Math.max(0, dashTimer - dt);
    if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

    const mx = Number(held.has('RIGHT')) - Number(held.has('LEFT'));
    const my = Number(held.has('DOWN')) - Number(held.has('UP'));
    if (mx !== 0 || my !== 0) {
      const mlen = Math.hypot(mx, my);
      faceX = mx / mlen;
      faceY = my / mlen;
      walkPhase += dt * 11;
    }

    if (justPressed('B') && dashCooldown === 0) {
      dashTimer = 0.13;
      dashCooldown = 0.52;
      dashDirX = faceX;
      dashDirY = faceY;
      sfx('dash', 0.26, 1.05);
      spawnSparks(px + pw * 0.5, py + ph * 0.5, 4, 2);
    }

    if (justPressed('A') && slashCooldown === 0) {
      slashTimer = 0.16;
      slashCooldown = 0.25;
      sfx('sword', 0.28, 0.96 + Math.random() * 0.12);
    }

    let vx = 0;
    let vy = 0;
    if (dashTimer > 0) {
      vx = dashDirX * 195;
      vy = dashDirY * 195;
      if (updates % 2 === 0) {
        ghosts.push({ x: px, y: py, life: 0.18 });
      }
    } else if (mx !== 0 || my !== 0) {
      const mlen = Math.hypot(mx, my);
      const speed = slashTimer > 0 ? 48 : 74;
      vx = (mx / mlen) * speed;
      vy = (my / mlen) * speed;
    }

    const moved = clampToRoom(px + vx * dt, py + vy * dt, pw, ph, true);
    px = moved.x;
    py = moved.y;

    if (room === 2 && !bossGateOpen && hasKey && px + pw >= 145 && py + ph * 0.5 > 64 && py + ph * 0.5 < 96) {
      bossGateOpen = true;
      score += 150;
      persistHighScore();
      shakeTimer = 0.16;
      sfx('key', 0.32, 1.1);
      showBanner('SANCTUM OPEN!', 1.5);
      spawnSparks(148, 80, 10, 0);
    }

    if (room === 0 && py < 16) {
      enterRoom(1, 75, 118);
    } else if (room === 1 && py > 130) {
      enterRoom(0, 75, 28);
    } else if (room === 0 && px > 146) {
      enterRoom(2, 16, 75);
    } else if (room === 2 && px < 8) {
      enterRoom(0, 134, 75);
    } else if (room === 2 && bossGateOpen && px > 146) {
      enterRoom(3, 16, 75);
    } else if (room === 3 && px < 8) {
      enterRoom(2, 134, 75);
    }

    const slashBox = slashTimer > 0 ? getSlashBox() : null;

    if (slashBox) {
      for (let i = orbs.length - 1; i >= 0; i--) {
        const orb = orbs[i];
        if (overlaps(slashBox.x, slashBox.y, slashBox.w, slashBox.h, orb.x - 3, orb.y - 3, 6, 6)) {
          orbs.splice(i, 1);
          score += 25;
          persistHighScore();
          sfx('shield', 0.24, 1.15);
          spawnSparks(orb.x, orb.y, 5, 0);
        }
      }
    }

    for (const item of pickups) {
      if (item.collected || item.room !== room) continue;
      const touchPlayer = overlaps(px, py, pw, ph, item.x - 2, item.y - 2, 12, 12);
      const hitChest = item.kind === 'chest' && slashBox !== null && overlaps(slashBox.x, slashBox.y, slashBox.w, slashBox.h, item.x, item.y, 12, 10);
      if (touchPlayer || hitChest) {
        item.collected = true;
        spawnSparks(item.x + 4, item.y + 4, 8, 0);
        if (item.kind === 'gem') {
          score += 100;
          sfx('gem', 0.28, 1.05);
        } else if (item.kind === 'key') {
          hasKey = true;
          score += 200;
          showBanner('GOT CRYPT KEY!', 1.6);
          sfx('key', 0.32, 1);
        } else if (item.kind === 'chest') {
          score += 250;
          hp = Math.min(maxHp, hp + 1);
          showBanner('TREASURE +250', 1.4);
          sfx('chest', 0.32, 1);
        } else if (item.kind === 'heart') {
          hp = Math.min(maxHp, hp + 2);
          score += 50;
          showBanner('HP RESTORED', 1.2);
          sfx('heal', 0.3, 1);
        }
        persistHighScore();
      }
    }

    for (const sp of spikes) {
      if (sp.room !== room) continue;
      const cycle = (elapsed + sp.offset) % 2.8;
      if (cycle > 1.75 && overlaps(px + 2, py + 2, pw - 4, ph - 4, sp.x + 1, sp.y + 1, sp.w - 2, sp.h - 2)) {
        hurtPlayer(sp.x + sp.w * 0.5, sp.y + sp.h * 0.5);
      }
    }

    for (const e of enemies) {
      if (!e.alive || e.room !== room) continue;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);

      if (Math.hypot(e.knockX, e.knockY) > 4) {
        const kPos = clampToRoom(e.x + e.knockX * dt, e.y + e.knockY * dt, e.w, e.h, false);
        e.x = kPos.x;
        e.y = kPos.y;
        e.knockX *= Math.pow(0.06, dt);
        e.knockY *= Math.pow(0.06, dt);
      } else if (e.kind === 'slime') {
        e.timer -= dt;
        if (e.timer <= 0) {
          const dx = px - e.x;
          const dy = py - e.y;
          const dist = Math.hypot(dx, dy) || 1;
          e.vx = (dx / dist) * 56;
          e.vy = (dy / dist) * 56;
          e.timer = 0.85 + Math.random() * 0.45;
        }
        const nPos = clampToRoom(e.x + e.vx * dt, e.y + e.vy * dt, e.w, e.h, false);
        e.x = nPos.x;
        e.y = nPos.y;
        e.vx *= Math.pow(0.12, dt);
        e.vy *= Math.pow(0.12, dt);
      } else if (e.kind === 'skull') {
        const nextX = e.x + e.vx * dt;
        const nextY = e.y + e.vy * dt;
        if (nextX < 14 || nextX > 146 - e.w) e.vx = -e.vx;
        if (nextY < 26 || nextY > 130 - e.h) e.vy = -e.vy;
        const nPos = clampToRoom(e.x + e.vx * dt, e.y + e.vy * dt, e.w, e.h, false);
        e.x = nPos.x;
        e.y = nPos.y;
      } else if (e.kind === 'boss') {
        e.timer -= dt;
        const dx = px + pw * 0.5 - (e.x + e.w * 0.5);
        const dy = py + ph * 0.5 - (e.y + e.h * 0.5);
        const dist = Math.hypot(dx, dy) || 1;
        if (e.phase === 0) {
          e.vx = (dx / dist) * 32;
          e.vy = (dy / dist) * 32;
          if (e.timer <= 0) {
            e.phase = 1;
            e.timer = 0.45;
            e.vx = 0;
            e.vy = 0;
            sfx('boss_warn', 0.2, 1.35);
          }
        } else if (e.phase === 1) {
          if (e.timer <= 0) {
            e.phase = 2;
            e.timer = 0.52;
            e.vx = (dx / dist) * 112;
            e.vy = (dy / dist) * 112;
            sfx('dash', 0.26, 0.72);
          }
        } else if (e.phase === 2) {
          if (e.timer <= 0) {
            e.phase = 0;
            e.timer = 1.45;
            const bx = e.x + e.w * 0.5;
            const by = e.y + e.h * 0.5;
            const baseAngle = e.hp <= 5 ? Math.PI * 0.25 : 0;
            const count = e.hp <= 5 ? 6 : 4;
            for (let i = 0; i < count; i++) {
              const a = baseAngle + (Math.PI * 2 * i) / count;
              orbs.push({ x: bx, y: by, vx: Math.cos(a) * 64, vy: Math.sin(a) * 64, life: 2.4 });
            }
            sfx('shoot', 0.24, 0.8);
          }
        }
        const nPos = clampToRoom(e.x + e.vx * dt, e.y + e.vy * dt, e.w, e.h, false);
        e.x = nPos.x;
        e.y = nPos.y;
      }

      if (slashBox && e.hitFlash === 0 && overlaps(slashBox.x, slashBox.y, slashBox.w, slashBox.h, e.x, e.y, e.w, e.h)) {
        e.hp -= 1;
        e.hitFlash = 0.22;
        shakeTimer = 0.1;
        const kdx = e.x + e.w * 0.5 - (px + pw * 0.5);
        const kdy = e.y + e.h * 0.5 - (py + ph * 0.5);
        const klen = Math.hypot(kdx, kdy) || 1;
        const kb = e.kind === 'boss' ? 75 : 130;
        e.knockX = (kdx / klen) * kb;
        e.knockY = (kdy / klen) * kb;
        spawnSparks(e.x + e.w * 0.5, e.y + e.h * 0.5, 6, 3);

        if (e.hp <= 0) {
          e.alive = false;
          const reward = e.kind === 'boss' ? 1000 : e.kind === 'skull' ? 150 : 100;
          score += reward;
          persistHighScore();
          spawnSparks(e.x + e.w * 0.5, e.y + e.h * 0.5, 14, 0);
          if (e.kind === 'boss') {
            orbs = [];
            shakeTimer = 0.35;
            sfx('explosion', 0.34, 0.9);
            sfx('win', 0.34, 1);
            mode = 'victory';
            return;
          } else {
            sfx('explosion', 0.26, 1.15);
          }
        } else {
          sfx('hit', 0.28, e.kind === 'boss' ? 0.85 : 1.05);
        }
      }

      if (e.alive && overlaps(px + 1, py + 1, pw - 2, ph - 2, e.x + 1, e.y + 1, e.w - 2, e.h - 2)) {
        hurtPlayer(e.x + e.w * 0.5, e.y + e.h * 0.5);
      }
    }

    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.life -= dt;
      if (o.life <= 0 || o.x < 12 || o.x > 148 || o.y < 24 || o.y > 132) {
        orbs.splice(i, 1);
        continue;
      }
      if (overlaps(px + 1, py + 1, pw - 2, ph - 2, o.x - 2, o.y - 2, 4, 4)) {
        orbs.splice(i, 1);
        hurtPlayer(o.x, o.y);
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0) sparks.splice(i, 1);
    }
    for (let i = ghosts.length - 1; i >= 0; i--) {
      ghosts[i].life -= dt;
      if (ghosts[i].life <= 0) ghosts.splice(i, 1);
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

  const drawHeart = (x: number, y: number, filled: boolean): void => {
    const c = filled ? S0 : S2;
    k.drawRect({ pos: k.vec2(x + 1, y), width: 2, height: 1, color: c });
    k.drawRect({ pos: k.vec2(x + 4, y), width: 2, height: 1, color: c });
    k.drawRect({ pos: k.vec2(x, y + 1), width: 7, height: 2, color: c });
    k.drawRect({ pos: k.vec2(x + 1, y + 3), width: 5, height: 1, color: c });
    k.drawRect({ pos: k.vec2(x + 2, y + 4), width: 3, height: 1, color: c });
    k.drawRect({ pos: k.vec2(x + 3, y + 5), width: 1, height: 1, color: c });
  };

  const drawRoomScene = (ox: number, oy: number): void => {
    k.drawRect({ pos: k.vec2(ox, 14 + oy), width: 160, height: 130, color: S0 });
    for (let gx = 16; gx < 144; gx += 16) {
      for (let gy = 28; gy < 128; gy += 16) {
        if (((gx + gy) / 16) % 2 === 0) {
          k.drawRect({ pos: k.vec2(gx + ox, gy + oy), width: 14, height: 14, color: S1 });
        }
      }
    }

    k.drawRect({ pos: k.vec2(ox, 14 + oy), width: 160, height: 10, color: S3 });
    k.drawRect({ pos: k.vec2(ox, 132 + oy), width: 160, height: 12, color: S3 });
    k.drawRect({ pos: k.vec2(ox, 14 + oy), width: 12, height: 130, color: S3 });
    k.drawRect({ pos: k.vec2(148 + ox, 14 + oy), width: 12, height: 130, color: S3 });

    k.drawRect({ pos: k.vec2(10 + ox, 22 + oy), width: 140, height: 2, color: S2 });
    k.drawRect({ pos: k.vec2(10 + ox, 132 + oy), width: 140, height: 2, color: S2 });
    k.drawRect({ pos: k.vec2(10 + ox, 24 + oy), width: 2, height: 108, color: S2 });
    k.drawRect({ pos: k.vec2(148 + ox, 24 + oy), width: 2, height: 108, color: S2 });

    const flicker = Math.floor(elapsed * 9) % 2;
    const torchCoords: readonly [number, number][] = [
      [30, 17],
      [126, 17],
    ];
    for (const [tx, ty] of torchCoords) {
      k.drawRect({ pos: k.vec2(tx + ox, ty + 3 + oy), width: 4, height: 3, color: S2 });
      k.drawRect({ pos: k.vec2(tx + 1 + ox, ty + flicker + oy), width: 2, height: 3 - flicker, color: S0 });
    }

    if (room === 0) {
      k.drawRect({ pos: k.vec2(68 + ox, 14 + oy), width: 24, height: 10, color: S0 });
      k.drawRect({ pos: k.vec2(148 + ox, 68 + oy), width: 12, height: 24, color: S0 });
    } else if (room === 1) {
      k.drawRect({ pos: k.vec2(68 + ox, 132 + oy), width: 24, height: 12, color: S0 });
    } else if (room === 2) {
      k.drawRect({ pos: k.vec2(ox, 68 + oy), width: 12, height: 24, color: S0 });
      if (bossGateOpen) {
        k.drawRect({ pos: k.vec2(148 + ox, 68 + oy), width: 12, height: 24, color: S0 });
      } else {
        k.drawRect({ pos: k.vec2(148 + ox, 68 + oy), width: 12, height: 24, color: S1 });
        for (let by = 70; by < 90; by += 5) {
          k.drawRect({ pos: k.vec2(149 + ox, by + oy), width: 10, height: 2, color: S3 });
        }
        k.drawRect({ pos: k.vec2(152 + ox, 77 + oy), width: 4, height: 6, color: S3 });
      }
    } else if (room === 3) {
      k.drawRect({ pos: k.vec2(ox, 68 + oy), width: 12, height: 24, color: S0 });
    }

    for (const p of ROOM_PILLARS[room]) {
      k.drawRect({ pos: k.vec2(p.x + ox, p.y + oy), width: p.w, height: p.h, color: S3 });
      k.drawRect({ pos: k.vec2(p.x + 1 + ox, p.y + 1 + oy), width: p.w - 2, height: p.h - 4, color: S2 });
      k.drawRect({ pos: k.vec2(p.x + 2 + ox, p.y + 2 + oy), width: p.w - 4, height: 2, color: S1 });
    }

    for (const sp of spikes) {
      if (sp.room !== room) continue;
      const cycle = (elapsed + sp.offset) % 2.8;
      k.drawRect({ pos: k.vec2(sp.x + ox, sp.y + oy), width: sp.w, height: sp.h, color: S2 });
      if (cycle > 1.75) {
        for (let sx = 2; sx <= 10; sx += 4) {
          for (let sy = 2; sy <= 10; sy += 4) {
            k.drawRect({ pos: k.vec2(sp.x + sx + ox, sp.y + sy + oy), width: 2, height: 2, color: S0 });
          }
        }
      } else if (cycle > 1.25) {
        k.drawRect({ pos: k.vec2(sp.x + 2 + ox, sp.y + 2 + oy), width: sp.w - 4, height: sp.h - 4, color: S3 });
      }
    }

    const bob = Math.round(Math.sin(elapsed * 5) * 1.5);
    for (const item of pickups) {
      if (item.collected || item.room !== room) continue;
      const ix = Math.round(item.x + ox);
      const iy = Math.round(item.y + oy + (item.kind === 'chest' ? 0 : bob));
      if (item.kind === 'gem') {
        k.drawRect({ pos: k.vec2(ix + 2, iy), width: 4, height: 8, color: S3 });
        k.drawRect({ pos: k.vec2(ix, iy + 2), width: 8, height: 4, color: S3 });
        k.drawRect({ pos: k.vec2(ix + 2, iy + 2), width: 4, height: 4, color: S1 });
        k.drawRect({ pos: k.vec2(ix + 3, iy + 2), width: 2, height: 2, color: S0 });
      } else if (item.kind === 'key') {
        k.drawRect({ pos: k.vec2(ix, iy + 1), width: 5, height: 5, color: S3 });
        k.drawRect({ pos: k.vec2(ix + 1, iy + 2), width: 3, height: 3, color: S0 });
        k.drawRect({ pos: k.vec2(ix + 5, iy + 3), width: 6, height: 2, color: S3 });
        k.drawRect({ pos: k.vec2(ix + 8, iy + 5), width: 2, height: 2, color: S3 });
      } else if (item.kind === 'chest') {
        k.drawRect({ pos: k.vec2(ix, iy), width: 12, height: 10, color: S3 });
        k.drawRect({ pos: k.vec2(ix + 1, iy + 1), width: 10, height: 3, color: S2 });
        k.drawRect({ pos: k.vec2(ix + 1, iy + 5), width: 10, height: 4, color: S1 });
        k.drawRect({ pos: k.vec2(ix + 5, iy + 3), width: 2, height: 3, color: S0 });
      } else if (item.kind === 'heart') {
        k.drawRect({ pos: k.vec2(ix, iy), width: 9, height: 8, color: S3 });
        drawHeart(ix + 1, iy + 1, true);
      }
    }

    for (const g of ghosts) {
      k.drawRect({ pos: k.vec2(Math.round(g.x + ox), Math.round(g.y + oy)), width: pw, height: ph, color: S1 });
    }

    for (const e of enemies) {
      if (!e.alive || e.room !== room) continue;
      const ex = Math.round(e.x + ox);
      const ey = Math.round(e.y + oy);
      const flash = e.hitFlash > 0 && Math.floor(elapsed * 28) % 2 === 0;
      if (e.kind === 'slime') {
        const squish = Math.round(Math.sin(elapsed * 8 + e.id));
        k.drawRect({ pos: k.vec2(ex, ey + 2 - squish), width: e.w, height: e.h - 2 + squish, color: flash ? S0 : S2 });
        k.drawRect({ pos: k.vec2(ex + 1, ey + 1 - squish), width: e.w - 2, height: 2, color: flash ? S1 : S3 });
        k.drawRect({ pos: k.vec2(ex + 2, ey + 4), width: 2, height: 2, color: S0 });
        k.drawRect({ pos: k.vec2(ex + 6, ey + 4), width: 2, height: 2, color: S0 });
      } else if (e.kind === 'skull') {
        k.drawRect({ pos: k.vec2(ex + 1, ey), width: 8, height: 7, color: flash ? S0 : S3 });
        k.drawRect({ pos: k.vec2(ex + 2, ey + 7), width: 6, height: 3, color: flash ? S0 : S3 });
        k.drawRect({ pos: k.vec2(ex + 2, ey + 2), width: 2, height: 2, color: S0 });
        k.drawRect({ pos: k.vec2(ex + 6, ey + 2), width: 2, height: 2, color: S0 });
        k.drawRect({ pos: k.vec2(ex + 4, ey + 5), width: 2, height: 1, color: S1 });
      } else {
        const pulse = e.phase === 1 && Math.floor(elapsed * 20) % 2 === 0;
        k.drawRect({ pos: k.vec2(ex, ey), width: e.w, height: e.h, color: flash || pulse ? S0 : S3 });
        k.drawRect({ pos: k.vec2(ex + 2, ey + 2), width: e.w - 4, height: e.h - 4, color: flash ? S1 : S2 });
        k.drawRect({ pos: k.vec2(ex + 2, ey - 3), width: 3, height: 3, color: S3 });
        k.drawRect({ pos: k.vec2(ex + e.w - 5, ey - 3), width: 3, height: 3, color: S3 });
        k.drawRect({ pos: k.vec2(ex + 4, ey + 6), width: 3, height: 3, color: S0 });
        k.drawRect({ pos: k.vec2(ex + e.w - 7, ey + 6), width: 3, height: 3, color: S0 });
        k.drawRect({ pos: k.vec2(ex + 6, ey + 12), width: 6, height: 2, color: S3 });
      }
    }

    for (const o of orbs) {
      k.drawCircle({ pos: k.vec2(Math.round(o.x + ox), Math.round(o.y + oy)), radius: 3, color: S3 });
      k.drawCircle({ pos: k.vec2(Math.round(o.x + ox), Math.round(o.y + oy)), radius: 1, color: S0 });
    }

    const blinkHide = invuln > 0 && Math.floor(elapsed * 20) % 2 === 0;
    if (!blinkHide) {
      const rx = Math.round(px + ox);
      const ry = Math.round(py + oy + Math.sin(walkPhase) * 0.6);
      k.drawRect({ pos: k.vec2(rx + 1, ry + ph - 1), width: pw - 2, height: 2, color: S2 });
      k.drawRect({ pos: k.vec2(rx, ry), width: pw, height: ph, color: S3 });
      k.drawRect({ pos: k.vec2(rx + 2, ry + 1), width: pw - 4, height: 4, color: S1 });
      const vxOff = Math.round(faceX * 2);
      const vyOff = Math.round(faceY * 1.5);
      k.drawRect({ pos: k.vec2(rx + 3 + vxOff, ry + 3 + vyOff), width: 4, height: 2, color: S0 });
    }

    if (slashTimer > 0) {
      const box = getSlashBox();
      k.drawRect({ pos: k.vec2(Math.round(box.x + ox), Math.round(box.y + oy)), width: box.w, height: box.h, color: S1 });
      k.drawRect({ pos: k.vec2(Math.round(box.x + 2 + ox), Math.round(box.y + 2 + oy)), width: Math.max(2, box.w - 4), height: Math.max(2, box.h - 4), color: S0 });
      k.drawRect({ pos: k.vec2(Math.round(box.x + ox), Math.round(box.y + oy)), width: box.w, height: 2, color: S3 });
    }

    for (const s of sparks) {
      k.drawRect({ pos: k.vec2(Math.round(s.x + ox), Math.round(s.y + oy)), width: 2, height: 2, color: SHADES[s.shade] });
    }
  };

  const drawHud = (): void => {
    k.drawRect({ pos: k.vec2(0, 0), width: 160, height: 14, color: S3 });
    for (let i = 0; i < maxHp; i++) {
      drawHeart(4 + i * 9, 4, i < hp);
    }
    if (hasKey) {
      drawText('KEY', 56, 4, 0, 1);
    } else {
      drawText('R' + String(room + 1), 58, 4, 1, 1);
    }
    drawText(String(score).padStart(5, '0'), 134, 4, 0, 1);

    if (room === 3) {
      const boss = enemies.find((e) => e.kind === 'boss');
      if (boss && boss.alive) {
        k.drawRect({ pos: k.vec2(26, 134), width: 108, height: 8, color: S3 });
        k.drawRect({ pos: k.vec2(28, 136), width: 104, height: 4, color: S2 });
        const fill = Math.round((boss.hp / boss.maxHp) * 104);
        k.drawRect({ pos: k.vec2(28, 136), width: fill, height: 4, color: S0 });
      }
    }

    if (bannerTimer > 0 && mode === 'playing') {
      k.drawRect({ pos: k.vec2(30, 16), width: 100, height: 11, color: S3 });
      k.drawRect({ pos: k.vec2(31, 17), width: 98, height: 9, color: S0 });
      drawCentered(bannerText, 19, 3, 1);
    }
  };

  k.onDraw(() => {
    if (mode === 'title') {
      k.drawRect({ pos: k.vec2(0, 0), width: 160, height: 144, color: S3 });
      k.drawRect({ pos: k.vec2(6, 6), width: 148, height: 132, color: S2 });
      k.drawRect({ pos: k.vec2(10, 10), width: 140, height: 124, color: S0 });

      k.drawRect({ pos: k.vec2(78, 22), width: 4, height: 22, color: S3 });
      k.drawRect({ pos: k.vec2(72, 36), width: 16, height: 3, color: S3 });
      k.drawRect({ pos: k.vec2(79, 24), width: 2, height: 12, color: S1 });

      drawCentered('CRYPT BLADE', 52, 3, 2);
      drawCentered('4-ROOM DUNGEON', 68, 2, 1);
      drawCentered('A:SLASH  B:DASH', 84, 3, 1);
      drawCentered('BEST ' + String(highScore), 96, 2, 1);
      if (Math.floor(elapsed * 2.5) % 2 === 0) {
        drawCentered('PRESS START OR A', 114, 3, 1);
      }
      return;
    }

    const ox = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;
    const oy = shakeTimer > 0 ? Math.round((Math.random() - 0.5) * 4) : 0;

    drawRoomScene(ox, oy);
    drawHud();

    if (mode === 'paused') {
      k.drawRect({ pos: k.vec2(32, 50), width: 96, height: 42, color: S3 });
      k.drawRect({ pos: k.vec2(34, 52), width: 92, height: 38, color: S0 });
      drawCentered('PAUSED', 60, 3, 2);
      drawCentered('START TO RESUME', 78, 2, 1);
    } else if (mode === 'victory') {
      k.drawRect({ pos: k.vec2(18, 36), width: 124, height: 70, color: S3 });
      k.drawRect({ pos: k.vec2(20, 38), width: 120, height: 66, color: S0 });
      drawCentered('VICTORY!', 46, 3, 2);
      drawCentered('WARDEN DEFEATED', 62, 2, 1);
      drawCentered('SCORE ' + String(score), 74, 3, 1);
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
