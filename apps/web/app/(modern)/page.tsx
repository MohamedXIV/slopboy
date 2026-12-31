import Link from 'next/link';
import { V2ActionLink } from '../../components/v2/V2RouteControls';
import { V2_DEVICE_1000, V2_DEVICE_FAMILIES } from '@slopboy/hardware/v2';
import { getCachedPublicCatalog } from '@/server/catalog-cache';
import { BUNDLED_KAPLAY_GAMES } from '../../components/v2/bundled-kaplay-games';
import {
  DEVICE_CATALOG,
  getDeviceMeta,
  getEngineMeta,
  normalizeDeviceId,
  normalizeEngineId,
} from '../../components/v2/library-devices';
import V2CartridgeArt from '../../components/v2/V2CartridgeArt';
import '../v2/v2-hub.css';

interface HomeFeaturedGame {
  readonly id: string;
  readonly title: string;
  readonly genre: string;
  readonly description: string;
  readonly href: string;
  readonly primaryDevice: ReturnType<typeof normalizeDeviceId>;
  readonly engineId: ReturnType<typeof normalizeEngineId>;
  readonly playCount: number;
  readonly averageRating: number;
  readonly ratingCount: number;
}

export default async function V2LabHome() {
  const cached = await getCachedPublicCatalog(24);
  const dbGames: HomeFeaturedGame[] = (cached?.games ?? []).map(item => ({
    id: item.id,
    title: item.title,
    genre: item.genre,
    description: item.description ?? '',
    href: `/play/${item.id}`,
    primaryDevice: normalizeDeviceId(item.deviceProfile),
    engineId: normalizeEngineId(item.engineId),
    playCount: item.playCount,
    averageRating: item.averageRating,
    ratingCount: item.ratingCount,
  }));

  const dbIds = new Set(dbGames.map(g => g.id));
  const bundledGames: HomeFeaturedGame[] = BUNDLED_KAPLAY_GAMES.filter(
    g => !dbIds.has(g.gameId),
  ).map(g => ({
    id: g.gameId,
    title: g.title,
    genre: g.genre,
    description: g.description,
    href: g.playHref,
    primaryDevice: g.primaryDevice,
    engineId: g.engineId,
    playCount: 0,
    averageRating: 0,
    ratingCount: 0,
  }));

  const allGames = [...dbGames, ...bundledGames];
  const topPlayed = [...allGames]
    .sort(
      (a, b) =>
        b.playCount - a.playCount ||
        b.averageRating - a.averageRating ||
        b.ratingCount - a.ratingCount,
    )
    .slice(0, 6);

  return (
    <main className="v2-hub">
      <section className="v2-hub-hero">
        <div className="v2-hub-copy">
          <p className="v2-hub-kicker">SMALL DEVICES · INFINITE WORLDS</p>
          <h1>
            A pocket full
            <br />
            of <em>possibility.</em>
          </h1>
          <p>
            Original collectible handhelds, crisp display contracts, and a unified cartridge library
            playable in 2D, 2.5D, and full WebGL2 3D.
          </p>
          <div className="v2-hub-cta-row">
            <V2ActionLink className="v2-hub-cta" variant="primary" size="lg" href="/library">
              Open game library <span aria-hidden="true">↗</span>
            </V2ActionLink>
            <V2ActionLink variant="secondary" size="lg" href="/ai">
              Make a game with AI <span aria-hidden="true">↗</span>
            </V2ActionLink>
          </div>
          <div className="v2-hub-status">
            <span className="v2-dot" /> PLAY AS A GUEST · {allGames.length} CARTRIDGES READY ·{' '}
            {DEVICE_CATALOG.length} HANDHELD GENERATIONS
          </div>
        </div>
        <div className="v2-hub-product" aria-label="Original slab-shaped handheld concept">
          <span className="v2-product-caption">CONCEPT 001 / VERTICAL SLAB</span>
          <div className="v2-hub-device">
            <div className="v2-hub-brand">
              SLOPBOY <small>1000</small>
              <i />
            </div>
            <div className="v2-hub-bezel">
              <div className="v2-hub-lcd">
                <b>
                  HELLO
                  <br />
                  FUTURE_
                </b>
                <span className="v2-hub-sun" />
                <span className="v2-hub-hill" />
              </div>
              <div className="v2-hub-label">INDEXED · 4 SHADES</div>
            </div>
            <div className="v2-hub-buttons">
              <div className="v2-hub-cross">
                <i />
                <i />
              </div>
              <div className="v2-hub-faces">
                <i />
                <i />
              </div>
            </div>
            <div className="v2-hub-micro">
              <span>SELECT　 START</span>
              <span>▥ ▥ ▥ ▥</span>
            </div>
          </div>
          <span className="v2-product-foot">NOT EMULATION. A NEW LITTLE UNIVERSE.</span>
        </div>
      </section>

      <section className="v2-hub-library" aria-labelledby="home-top-games">
        <div className="v2-hub-section-inner">
          <div className="v2-hub-section-head">
            <div>
              <p className="v2-hub-kicker">DISCOVER GAMES · MOST PLAYED &amp; FEATURED</p>
              <h2 id="home-top-games">Jump straight into a cartridge.</h2>
            </div>
            <div className="v2-hub-head-actions">
              <V2ActionLink variant="secondary" href="/library?sort=most-played">
                Top played <span aria-hidden="true">↗</span>
              </V2ActionLink>
              <V2ActionLink variant="secondary" href="/library">
                Browse the library <span aria-hidden="true">↗</span>
              </V2ActionLink>
            </div>
          </div>

          <div className="v2-hub-game-grid">
            {topPlayed.map((game, index) => {
              const deviceMeta = getDeviceMeta(game.primaryDevice);
              const engineMeta = getEngineMeta(game.engineId);
              return (
                <article key={game.id} className="v2-hub-game-card">
                  <Link
                    href={game.href}
                    className="v2-hub-game-art"
                    aria-label={`Play ${game.title}`}
                  >
                    <V2CartridgeArt
                      id={game.id}
                      title={game.title}
                      genre={game.genre}
                      deviceLabel={`${deviceMeta.shortLabel} · ${deviceMeta.colors}C`}
                      index={index}
                    />
                  </Link>
                  <div className="v2-hub-game-body">
                    <div className="v2-hub-game-top">
                      <h3>
                        <Link href={game.href}>{game.title}</Link>
                      </h3>
                      <div className="v2-hub-game-tags">
                        {engineMeta.showCardTag && (
                          <span className="v2-hub-engine-pill">{engineMeta.label}</span>
                        )}
                        <span className="v2-hub-genre-pill">{game.genre}</span>
                      </div>
                    </div>
                    <p>{game.description}</p>
                    <div className="v2-hub-game-meta">
                      <span>{deviceMeta.name}</span>
                      {game.playCount > 0 && (
                        <span>{game.playCount.toLocaleString()} plays</span>
                      )}
                      {game.ratingCount > 0 && (
                        <span>★ {game.averageRating.toFixed(1)}</span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section className="v2-hub-devices" aria-labelledby="home-devices-heading">
        <div className="v2-hub-section-inner">
          <div className="v2-hub-section-head">
            <div>
              <p className="v2-hub-kicker">HANDHELD GENERATIONS · HARDWARE CONTRACTS</p>
              <h2 id="home-devices-heading">Four consoles, one cartridge ecosystem.</h2>
            </div>
            <V2ActionLink variant="secondary" href="/devices">
              Inspect all devices <span aria-hidden="true">↗</span>
            </V2ActionLink>
          </div>

          <div className="v2-hub-device-grid">
            {DEVICE_CATALOG.map(device => (
              <article key={device.id} className="v2-hub-device-card">
                <div className="v2-hub-device-card-top">
                  <span className="v2-hub-device-gen">{device.generation}</span>
                  <span className="v2-hub-device-spec">
                    {device.resolution} · {device.colors} COLORS
                  </span>
                </div>
                <h3>{device.name}</h3>
                <p>
                  {device.id === 'slopboy-1000'
                    ? 'The original 4-shade vertical slab that defines the Slopboy display & input contract.'
                    : device.id === 'slopboy-pocket'
                      ? 'Compact 1:1 square 16-color pocket handheld built for crisp arcade sessions.'
                      : device.id === 'slopboy-wide'
                        ? 'Widescreen 240×160 landscape handheld with L/R shoulder bumpers and 16-color palettes.'
                        : 'Clamshell 32-color Fold SP with hinged 3D screen and high-detail adventure canvas.'}
                </p>
                <div className="v2-hub-device-actions">
                  <V2ActionLink
                    variant="secondary"
                    size="sm"
                    href={`/library?devices=${encodeURIComponent(device.id)}`}
                  >
                    Play {device.shortLabel} games <span aria-hidden="true">↗</span>
                  </V2ActionLink>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="v2-hub-concepts">
        <div>
          <p className="v2-hub-kicker">GEN 01 · SLOPBOY 1000 CONTRACT</p>
          <h2>
            {V2_DEVICE_1000.display.width} × {V2_DEVICE_1000.display.height}
          </h2>
          <p>
            Each handheld generation targets a versioned fantasy display. Slopboy 1000 starts at 4
            indexed shades; newer generations expand resolution and color depth while keeping the
            sandboxed runtime contract clean.
          </p>
          <div className="v2-hub-section-action v2-hub-cta-row">
            <V2ActionLink variant="secondary" size="sm" href="/devices">
              View devices locker <span aria-hidden="true">↗</span>
            </V2ActionLink>
            <V2ActionLink variant="secondary" size="sm" href="/labs/kaplay">
              Engine lab <span aria-hidden="true">↗</span>
            </V2ActionLink>
          </div>
        </div>
        <div className="v2-family-list">
          {V2_DEVICE_FAMILIES.map(family => (
            <div key={family.id}>
              <span>{family.name}</span>
              <small>{family.status === 'active' ? 'Playable profile' : 'Concept only'}</small>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
