import kaplay from 'kaplay';

export interface PrismRealmHostContext {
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
type FoeKind = 'slime' | 'golem' | 'guardian';

interface Foe {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  kind: FoeKind;
  speed: number;
  phase: number;
  hitFlash: number;
  fireCd: number;
}

interface Shard {
  x: number;
  y: number;
  colorIdx: number;
  collected: boolean;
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
  colorIdx: number;
  size: number;
}

// Exact Studio 32 indexed palette (maps 1:1 to Slopboy Fold SP indices 0..31)
const PAL32: readonly [number, number, number][] = [
  [18, 20, 28],    // 0: Deep Night
  [36, 40, 56],    // 1: Dark Slate
  [61, 67, 92],    // 2: Stone Slate
  [93, 101, 133],  // 3: Mid Stone
  [136, 146, 176], // 4: Mist Grey
  [188, 198, 222], // 5: Silver Light
  [230, 236, 248], // 6: Snow
  [255, 255, 255], // 7: Pure White
  [74, 24, 41],    // 8: Wine Dark
  [133, 34, 54],   // 9: Crimson Dark
  [201, 56, 74],   // 10: Ruby Red
  [242, 99, 99],   // 11: Coral Red
  [255, 155, 133], // 12: Peach
  [255, 210, 184], // 13: Skin Cream
  [89, 39, 24],    // 14: Bark Dark
  [156, 69, 35],   // 15: Wood Mid
  [217, 114, 43],  // 16: Ochre
  [247, 168, 59],  // 17: Amber Gold
  [255, 224, 102], // 18: Sun Yellow
  [247, 244, 178], // 19: Pale Cream
  [22, 59, 45],    // 20: Pine Shadow
  [36, 102, 68],   // 21: Forest Green
  [66, 158, 90],   // 22: Meadow Green
  [133, 214, 107], // 23: Bright Leaf
  [200, 240, 156], // 24: Lime Glow
  [23, 56, 84],    // 25: Deep Sea
  [34, 98, 140],   // 26: Sapphire
  [59, 153, 201],  // 27: Sky Water
  [116, 204, 240], // 28: Crystal Cyan
  [56, 37, 94],    // 29: Royal Purple
  [107, 63, 160],  // 30: Amethyst
  [199, 125, 255], // 31: Prism Violet
];

const W = 256;
const H = 192;
const HUD_H = 18;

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
  '/': ['001', '001', '010', '100', '100'],
  '-': ['000', '000', '111', '000', '000'],
  '!': ['010', '010', '010', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

const ZONE_NAMES = ['SUNLIT MEADOW', 'SAPPHIRE CROSSING', 'CRYSTAL SANCTUM'] as const;

export default function createPrismRealmGame(
  kaplayFactory: typeof kaplay,
  canvas: HTMLCanvasElement,
  hostContext?: PrismRealmHostContext,
) {
  const k = kaplayFactory({
    canvas,
    width: W,
    height: H,
    background: PAL32[20],
    global: false,
    crisp: true,
    touchToMouse: false,
    texFilter: 'nearest',
    debug: false,
  });

  const col = (idx: number) => {
    const [r, g, b] = PAL32[Math.max(0, Math.min(PAL32.length - 1, idx))];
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

  let zone = 0;
  let px = 42;
  let py = 104;
  let fx = 1;
  let fy = 0;
  let hp = 5;
  const maxHp = 5;
  let slashTimer = 0;
  let slashCd = 0;
  let dashTimer = 0;
  let dashCd = 0;
  let invulnTimer = 0;
  let portalOpen = false;

  const foes: Foe[] = [];
  const shards: Shard[] = [];
  const orbs: Orb[] = [];
  const sparks: Spark[] = [];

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

  const burst = (x: number, y: number, colorIdx: number, count: number, spd = 70) => {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const v = spd * (0.4 + Math.random() * 0.7);
      sparks.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        life: 0.24 + Math.random() * 0.22,
        colorIdx,
        size: i % 2 === 0 ? 3 : 2,
      });
    }
  };

  const loadZone = (z: number) => {
    zone = z;
    px = 34;
    py = 104;
    fx = 1;
    fy = 0;
    portalOpen = false;
    foes.length = 0;
    shards.length = 0;
    orbs.length = 0;

    if (z === 0) {
      shards.push(
        { x: 96, y: 56, colorIdx: 28, collected: false },
        { x: 164, y: 146, colorIdx: 18, collected: false },
        { x: 204, y: 62, colorIdx: 31, collected: false },
      );
      foes.push(
        { x: 120, y: 90, hp: 2, maxHp: 2, kind: 'slime', speed: 28, phase: 0, hitFlash: 0, fireCd: 2 },
        { x: 170, y: 128, hp: 2, maxHp: 2, kind: 'slime', speed: 30, phase: 1.5, hitFlash: 0, fireCd: 2 },
        { x: 196, y: 78, hp: 3, maxHp: 3, kind: 'golem', speed: 20, phase: 0.8, hitFlash: 0, fireCd: 2.2 },
      );
    } else if (z === 1) {
      shards.push(
        { x: 84, y: 152, colorIdx: 28, collected: false },
        { x: 156, y: 52, colorIdx: 24, collected: false },
        { x: 210, y: 138, colorIdx: 17, collected: false },
      );
      foes.push(
        { x: 112, y: 64, hp: 3, maxHp: 3, kind: 'slime', speed: 34, phase: 0, hitFlash: 0, fireCd: 1.8 },
        { x: 166, y: 108, hp: 4, maxHp: 4, kind: 'golem', speed: 24, phase: 1.2, hitFlash: 0, fireCd: 1.8 },
        { x: 194, y: 72, hp: 4, maxHp: 4, kind: 'golem', speed: 24, phase: 2.4, hitFlash: 0, fireCd: 2.1 },
      );
    } else {
      shards.push(
        { x: 74, y: 52, colorIdx: 28, collected: false },
        { x: 74, y: 154, colorIdx: 31, collected: false },
      );
      foes.push({
        x: 184,
        y: 104,
        hp: 14,
        maxHp: 14,
        kind: 'guardian',
        speed: 26,
        phase: 0,
        hitFlash: 0,
        fireCd: 1.1,
      });
      sfx('boss_warn', 1.0, 0.34);
    }
  };

  const resetRun = () => {
    score = 0;
    hp = maxHp;
    slashTimer = 0;
    slashCd = 0;
    dashTimer = 0;
    dashCd = 0;
    invulnTimer = 0.6;
    sparks.length = 0;
    loadZone(0);
    mode = 'playing';
    paused = false;
    sfx('ui_select', 1.05, 0.3);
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

    if (mode === 'title' || mode === 'gameover' || mode === 'victory') {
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

    if (slashTimer > 0) slashTimer -= dt;
    if (slashCd > 0) slashCd -= dt;
    if (dashTimer > 0) dashTimer -= dt;
    if (dashCd > 0) dashCd -= dt;
    if (invulnTimer > 0) invulnTimer -= dt;

    let mx = 0;
    let my = 0;
    if (held.has('LEFT')) mx -= 1;
    if (held.has('RIGHT')) mx += 1;
    if (held.has('UP')) my -= 1;
    if (held.has('DOWN')) my += 1;
    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      fx = mx / len;
      fy = my / len;
      mx = fx;
      my = fy;
    }

    if (justPressed('B') && dashCd <= 0) {
      dashTimer = 0.14;
      dashCd = 0.72;
      burst(px, py, 28, 7, 55);
      sfx('dash', 1.2, 0.28);
    }

    if (justPressed('A') && slashCd <= 0) {
      slashTimer = 0.16;
      slashCd = 0.26;
      sfx('sword', 1.05, 0.28);
      const sx = px + fx * 15;
      const sy = py + fy * 15;
      burst(sx, sy, 31, 5, 45);
      for (let i = foes.length - 1; i >= 0; i--) {
        const foe = foes[i];
        const hitR = foe.kind === 'guardian' ? 24 : 17;
        if (Math.hypot(foe.x - sx, foe.y - sy) < hitR) {
          foe.hp--;
          foe.hitFlash = 0.12;
          foe.x = Math.max(24, Math.min(W - 24, foe.x + fx * 10));
          foe.y = Math.max(HUD_H + 18, Math.min(H - 18, foe.y + fy * 10));
          burst(foe.x, foe.y, 18, 6, 65);
          if (foe.hp <= 0) {
            score += foe.kind === 'guardian' ? 600 : foe.kind === 'golem' ? 140 : 80;
            persistHighScore();
            burst(foe.x, foe.y, foe.kind === 'guardian' ? 31 : 28, foe.kind === 'guardian' ? 24 : 12, 95);
            sfx('explosion', foe.kind === 'guardian' ? 0.8 : 1.15, 0.32);
            foes.splice(i, 1);
          } else {
            sfx('hit', 1.3, 0.22);
          }
        }
      }
    }

    const spd = dashTimer > 0 ? 225 : 86;
    px = Math.max(14, Math.min(W - 14, px + mx * spd * dt));
    py = Math.max(HUD_H + 12, Math.min(H - 14, py + my * spd * dt));

    // Collect shards
    for (const sh of shards) {
      if (!sh.collected && Math.hypot(sh.x - px, sh.y - py) < 13) {
        sh.collected = true;
        score += 120;
        persistHighScore();
        burst(sh.x, sh.y, sh.colorIdx, 10, 70);
        sfx('gem', 1.15, 0.28);
      }
    }

    // Unlock portal when all shards & foes cleared
    const allShards = shards.every(s => s.collected);
    if (!portalOpen && allShards && foes.length === 0) {
      if (zone < 2) {
        portalOpen = true;
        sfx('level_up', 1.1, 0.32);
      } else {
        score += 500;
        persistHighScore(true);
        mode = 'victory';
        sfx('win', 1.0, 0.34);
      }
    }

    if (portalOpen && Math.hypot(px - (W - 22), py - 104) < 16) {
      hp = Math.min(maxHp, hp + 1);
      loadZone(zone + 1);
      sfx('checkpoint', 1.1, 0.3);
      prevHeld = new Set(held);
      return;
    }

    // Update foes
    for (const foe of foes) {
      foe.phase += dt * 3;
      if (foe.hitFlash > 0) foe.hitFlash -= dt;
      const dx = px - foe.x;
      const dy = py - foe.y;
      const dist = Math.hypot(dx, dy) || 1;
      foe.x += (dx / dist) * foe.speed * dt;
      foe.y += (dy / dist) * foe.speed * dt;

      if (foe.kind === 'guardian') {
        foe.fireCd -= dt;
        if (foe.fireCd <= 0) {
          foe.fireCd = 1.15;
          for (let a = 0; a < 6; a++) {
            const ang = (Math.PI * 2 * a) / 6 + foe.phase * 0.4;
            orbs.push({ x: foe.x, y: foe.y, vx: Math.cos(ang) * 76, vy: Math.sin(ang) * 76, life: 2.6 });
          }
          sfx('laser', 0.72, 0.22);
        }
      }

      const touchR = foe.kind === 'guardian' ? 16 : 10;
      if (dist < touchR && invulnTimer <= 0 && dashTimer <= 0) {
        hp--;
        invulnTimer = 1.0;
        burst(px, py, 10, 10, 80);
        sfx('hit', 0.85, 0.32);
        if (hp <= 0) {
          mode = 'gameover';
          persistHighScore(true);
          sfx('gameover', 1.0, 0.34);
        }
      }
    }

    // Update orbs
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.life -= dt;
      if (o.life <= 0 || o.x < 4 || o.x > W - 4 || o.y < HUD_H || o.y > H - 4) {
        orbs.splice(i, 1);
        continue;
      }
      if (Math.hypot(o.x - px, o.y - py) < 8 && invulnTimer <= 0 && dashTimer <= 0) {
        orbs.splice(i, 1);
        hp--;
        invulnTimer = 1.0;
        burst(px, py, 10, 10, 80);
        sfx('hit', 0.85, 0.32);
        if (hp <= 0) {
          mode = 'gameover';
          persistHighScore(true);
          sfx('gameover', 1.0, 0.34);
        }
      }
    }

    // Update sparks
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.life -= dt;
      if (sp.life <= 0) sparks.splice(i, 1);
    }

    prevHeld = new Set(held);
  });

  k.onDraw(() => {
    // Rich 32-color zone backdrops
    if (zone === 0) {
      k.drawRect({ pos: k.vec2(0, HUD_H), width: W, height: H - HUD_H, color: col(21) });
      // Sunlit grass patches & flowers
      for (let gx = 12; gx < W - 12; gx += 32) {
        for (let gy = HUD_H + 14; gy < H - 14; gy += 32) {
          k.drawRect({ pos: k.vec2(gx, gy), width: 16, height: 12, color: col(22) });
          k.drawRect({ pos: k.vec2(gx + 4, gy + 3), width: 3, height: 3, color: col((gx + gy) % 64 === 0 ? 18 : 23) });
        }
      }
      // Stone path
      k.drawRect({ pos: k.vec2(0, 96), width: W, height: 18, color: col(16) });
      k.drawRect({ pos: k.vec2(0, 99), width: W, height: 12, color: col(17) });
    } else if (zone === 1) {
      k.drawRect({ pos: k.vec2(0, HUD_H), width: W, height: H - HUD_H, color: col(20) });
      // Sapphire river & wooden bridge
      k.drawRect({ pos: k.vec2(106, HUD_H), width: 44, height: H - HUD_H, color: col(26) });
      k.drawRect({ pos: k.vec2(114, HUD_H), width: 28, height: H - HUD_H, color: col(27) });
      k.drawRect({ pos: k.vec2(124, HUD_H + ((ticks * 2) % 24)), width: 6, height: 12, color: col(28) });
      k.drawRect({ pos: k.vec2(100, 90), width: 56, height: 28, color: col(14) });
      k.drawRect({ pos: k.vec2(104, 93), width: 48, height: 22, color: col(15) });
    } else {
      k.drawRect({ pos: k.vec2(0, HUD_H), width: W, height: H - HUD_H, color: col(0) });
      // Crystal sanctum floor tiles
      for (let tx = 16; tx < W - 16; tx += 24) {
        for (let ty = HUD_H + 12; ty < H - 12; ty += 24) {
          k.drawRect({ pos: k.vec2(tx, ty), width: 20, height: 20, color: col((tx + ty) % 48 === 0 ? 1 : 29) });
        }
      }
      k.drawRect({ pos: k.vec2(104, 78), width: 48, height: 52, color: col(30) });
    }

    // Perimeter border walls
    k.drawRect({ pos: k.vec2(0, HUD_H), width: W, height: 6, color: col(2) });
    k.drawRect({ pos: k.vec2(0, H - 6), width: W, height: 6, color: col(2) });

    if (mode === 'title') {
      k.drawRect({ pos: k.vec2(24, 34), width: W - 48, height: 124, color: col(0) });
      k.drawRect({ pos: k.vec2(24, 34), width: W - 48, height: 3, color: col(31) });
      drawText('PRISM REALM', 58, 48, 28, 3);
      drawText('PRISM REALM', 57, 47, 7, 3);
      drawText('SLOPBOY FOLD SP · 32 COLORS', 52, 76, 31, 1);
      drawText('A: CRYSTAL SLASH  B: BLINK', 54, 98, 18, 1);
      if (Math.floor(ticks / 22) % 2 === 0) {
        drawText('PRESS A OR START', 64, 122, 24, 2);
      }
      drawText(`BEST ${highScore}`, 102, 144, 5, 1);
      return;
    }

    // Zone portal
    if (portalOpen) {
      const pulse = Math.floor(ticks / 6) % 2 === 0;
      k.drawRect({ pos: k.vec2(W - 28, 92), width: 16, height: 24, color: col(pulse ? 28 : 31) });
      k.drawRect({ pos: k.vec2(W - 24, 96), width: 8, height: 16, color: col(7) });
    }

    // Prism Shards
    for (const sh of shards) {
      if (sh.collected) continue;
      const bob = Math.round(Math.sin(ticks * 0.12 + sh.x) * 2);
      k.drawRect({ pos: k.vec2(sh.x - 4, sh.y - 5 + bob), width: 8, height: 10, color: col(sh.colorIdx) });
      k.drawRect({ pos: k.vec2(sh.x - 2, sh.y - 3 + bob), width: 4, height: 4, color: col(7) });
    }

    // Foes
    for (const foe of foes) {
      const ex = Math.round(foe.x);
      const ey = Math.round(foe.y);
      const flash = foe.hitFlash > 0;
      if (foe.kind === 'guardian') {
        k.drawRect({ pos: k.vec2(ex - 14, ey - 14), width: 28, height: 28, color: col(flash ? 7 : 30) });
        k.drawRect({ pos: k.vec2(ex - 10, ey - 10), width: 20, height: 20, color: col(flash ? 18 : 31) });
        k.drawRect({ pos: k.vec2(ex - 5, ey - 4), width: 10, height: 8, color: col(28) });
        const ratio = Math.max(0, foe.hp / foe.maxHp);
        k.drawRect({ pos: k.vec2(ex - 16, ey - 20), width: 32, height: 3, color: col(1) });
        k.drawRect({ pos: k.vec2(ex - 16, ey - 20), width: Math.round(32 * ratio), height: 3, color: col(10) });
      } else if (foe.kind === 'golem') {
        k.drawRect({ pos: k.vec2(ex - 8, ey - 8), width: 16, height: 16, color: col(flash ? 7 : 3) });
        k.drawRect({ pos: k.vec2(ex - 5, ey - 5), width: 10, height: 10, color: col(flash ? 18 : 4) });
        k.drawRect({ pos: k.vec2(ex - 3, ey - 2), width: 6, height: 3, color: col(11) });
      } else {
        k.drawRect({ pos: k.vec2(ex - 6, ey - 5), width: 12, height: 10, color: col(flash ? 7 : 10) });
        k.drawRect({ pos: k.vec2(ex - 4, ey - 3), width: 8, height: 4, color: col(11) });
        k.drawRect({ pos: k.vec2(ex - 2, ey - 2), width: 2, height: 2, color: col(7) });
      }
    }

    // Orbs
    for (const o of orbs) {
      k.drawRect({ pos: k.vec2(Math.round(o.x - 3), Math.round(o.y - 3)), width: 6, height: 6, color: col(11) });
      k.drawRect({ pos: k.vec2(Math.round(o.x - 1), Math.round(o.y - 1)), width: 2, height: 2, color: col(18) });
    }

    // Player Hero
    if (invulnTimer <= 0 || Math.floor(ticks / 3) % 2 === 0) {
      const hx = Math.round(px);
      const hy = Math.round(py);
      // Cloak & tunic
      k.drawRect({ pos: k.vec2(hx - 6, hy - 2), width: 12, height: 9, color: col(dashTimer > 0 ? 28 : 26) });
      k.drawRect({ pos: k.vec2(hx - 4, hy - 8), width: 8, height: 7, color: col(13) });
      k.drawRect({ pos: k.vec2(hx - 5, hy - 9), width: 10, height: 3, color: col(17) });
      // Crystal blade slash arc
      if (slashTimer > 0) {
        const sx = Math.round(px + fx * 14);
        const sy = Math.round(py + fy * 14);
        k.drawRect({ pos: k.vec2(sx - 7, sy - 7), width: 14, height: 14, color: col(28) });
        k.drawRect({ pos: k.vec2(sx - 4, sy - 4), width: 8, height: 8, color: col(7) });
      }
    }

    // Sparks
    for (const sp of sparks) {
      k.drawRect({ pos: k.vec2(Math.round(sp.x), Math.round(sp.y)), width: sp.size, height: sp.size, color: col(sp.colorIdx) });
    }

    // Top HUD
    k.drawRect({ pos: k.vec2(0, 0), width: W, height: HUD_H, color: col(0) });
    k.drawRect({ pos: k.vec2(0, HUD_H - 1), width: W, height: 1, color: col(30) });
    drawText(ZONE_NAMES[zone], 6, 6, 28, 1);
    drawText(`SC ${score}`, 114, 6, 18, 1);
    for (let i = 0; i < maxHp; i++) {
      k.drawRect({ pos: k.vec2(W - 44 + i * 8, 6), width: 6, height: 6, color: col(i < hp ? 10 : 2) });
    }

    if (mode === 'paused') {
      k.drawRect({ pos: k.vec2(78, 74), width: 100, height: 36, color: col(0) });
      k.drawRect({ pos: k.vec2(78, 74), width: 100, height: 2, color: col(28) });
      drawText('PAUSED', 102, 86, 7, 2);
    }

    if (mode === 'victory' || mode === 'gameover') {
      k.drawRect({ pos: k.vec2(48, 54), width: 160, height: 76, color: col(0) });
      k.drawRect({ pos: k.vec2(48, 54), width: 160, height: 2, color: col(mode === 'victory' ? 24 : 10) });
      drawText(mode === 'victory' ? 'REALM SAVED!' : 'GAME OVER', mode === 'victory' ? 76 : 92, 66, mode === 'victory' ? 24 : 10, 2);
      drawText(`SCORE ${score}  BEST ${highScore}`, 74, 90, 7, 1);
      drawText('PRESS A OR START', 84, 110, 18, 1);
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
