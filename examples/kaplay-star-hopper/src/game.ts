import kaplay from 'kaplay';

export interface StarHopperHostContext {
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
  };
}

export default function createStarHopper(
  kInit: typeof kaplay,
  canvas: HTMLCanvasElement,
  host?: StarHopperHostContext,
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

  const ink = [40, 72, 62];
  const muted = [100, 132, 104];
  const mid = [170, 194, 130];

  // Floor & ceiling rails
  k.add([k.rect(160, 12), k.pos(0, 132), k.color(muted[0], muted[1], muted[2])]);
  k.add([k.rect(160, 8), k.pos(0, 0), k.color(muted[0], muted[1], muted[2])]);

  // Hopper ship
  const ship = k.add([k.rect(10, 10), k.pos(24, 68), k.color(ink[0], ink[1], ink[2])]);

  // Drifting star beacons & meteors
  const stars = [
    k.add([k.rect(6, 6), k.pos(110, 36), k.color(mid[0], mid[1], mid[2])]),
    k.add([k.rect(6, 6), k.pos(150, 96), k.color(mid[0], mid[1], mid[2])]),
  ];
  const meteors = [
    k.add([k.rect(9, 9), k.pos(140, 56), k.color(muted[0], muted[1], muted[2])]),
    k.add([k.rect(9, 9), k.pos(180, 104), k.color(muted[0], muted[1], muted[2])]),
  ];

  let held = new Set<string>();
  let score = 0;
  let highScore = 0;
  let updates = 0;
  let inputPackets = 0;
  let paused = false;
  let dashCooldown = 0;

  if (host?.storage) {
    const raw = host.storage.load();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed.highScore === 'number') {
          highScore = parsed.highScore;
        }
      } catch {
        // Ignore corrupt save
      }
    }
  }

  const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

  k.onUpdate(() => {
    if (paused) return;
    updates++;
    const dt = Math.min(k.dt(), 0.05);
    if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - dt);

    const boost = held.has('B') ? 1.45 : 1;
    const speed = 78 * boost;
    const dx = (Number(held.has('RIGHT')) - Number(held.has('LEFT'))) * speed * dt;
    const dy = (Number(held.has('DOWN')) - Number(held.has('UP'))) * speed * dt;

    if (held.has('A') && dashCooldown === 0) {
      ship.pos.y = clamp(ship.pos.y - 16, 10, 120);
      dashCooldown = 0.28;
      host?.audio?.playTone(520, 55, 'triangle', 0.16);
    }

    ship.pos.x = clamp(ship.pos.x + dx, 4, 144);
    ship.pos.y = clamp(ship.pos.y + dy, 10, 120);

    for (const star of stars) {
      star.pos.x -= 48 * dt;
      if (star.pos.x < -8) {
        star.pos.x = 166;
        star.pos.y = 18 + Math.random() * 98;
      }
      if (Math.hypot(ship.pos.x - star.pos.x, ship.pos.y - star.pos.y) < 10) {
        score += 50;
        star.pos.x = 166;
        star.pos.y = 18 + Math.random() * 98;
        host?.audio?.playTone(880, 65, 'square', 0.18);
        if (score > highScore && host?.storage) {
          highScore = score;
          host.storage.save(JSON.stringify({ highScore }));
        }
      }
    }

    for (const meteor of meteors) {
      meteor.pos.x -= 64 * dt;
      if (meteor.pos.x < -10) {
        meteor.pos.x = 172;
        meteor.pos.y = 16 + Math.random() * 100;
      }
      if (Math.hypot(ship.pos.x - meteor.pos.x, ship.pos.y - meteor.pos.y) < 9) {
        score = Math.max(0, score - 25);
        meteor.pos.x = 176;
        meteor.pos.y = 16 + Math.random() * 100;
        host?.audio?.playTone(180, 95, 'sawtooth', 0.18);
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
      return ship.pos.x;
    },
    getPlayerY() {
      return ship.pos.y;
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
      paused = true;
    },
    resume() {
      paused = false;
    },
    restart() {
      paused = false;
      held.clear();
      ship.pos.x = 24;
      ship.pos.y = 68;
      score = 0;
      dashCooldown = 0;
    },
    stop() {
      k.quit();
    },
  };
}
