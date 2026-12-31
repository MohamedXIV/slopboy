'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Card, Chip } from '@heroui/react';
import {
  V2_DEVICE_SHOWCASE,
  getV2HardwareProfile,
  type V2DevicePalette,
  type V2DeviceShell,
  type V2DeviceShowcaseSpec,
  type V2HardwareProfile,
} from '@slopboy/hardware/v2';
import { V2ActionLink } from './V2RouteControls';

interface DeviceEntry {
  readonly spec: V2DeviceShowcaseSpec;
  readonly profile: Readonly<V2HardwareProfile>;
}

function drawPixelScene(
  canvas: HTMLCanvasElement,
  profile: Readonly<V2HardwareProfile>,
  palette: V2DevicePalette,
): void {
  const { width, height } = profile.display;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  const colors = palette.colors;
  const pick = (index: number): string => colors[Math.max(0, Math.min(colors.length - 1, index))];
  const rect = (x: number, y: number, w: number, h: number, idx: number): void => {
    ctx.fillStyle = pick(idx);
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };

  if (profile.family === 'vertical-slab') {
    // 160x144, 4 shades (0 lightest -> 3 darkest)
    rect(0, 0, width, height, 0);
    // Dithered sky band
    for (let y = 12; y < 56; y += 2) {
      for (let x = (y % 4 === 0 ? 0 : 2); x < width; x += 4) {
        rect(x, y, 2, 1, 1);
      }
    }
    // Sun & clouds
    rect(116, 18, 22, 22, 1);
    rect(120, 22, 14, 14, 0);
    rect(18, 24, 28, 6, 1);
    rect(24, 20, 16, 4, 1);
    // Layered mountains
    for (let i = 0; i < 48; i++) {
      rect(6 + i, 96 - i, 96 - i * 2, 1, 2);
    }
    for (let i = 0; i < 36; i++) {
      rect(74 + i, 96 - i, 72 - i * 2, 1, 3);
    }
    // Ground & pixel hero
    rect(0, 96, width, 48, 3);
    rect(0, 96, width, 4, 2);
    for (let x = 8; x < width; x += 16) {
      rect(x, 106, 8, 3, 2);
    }
    // Adventurer sprite
    rect(36, 78, 8, 8, 3);
    rect(38, 80, 4, 3, 0);
    rect(34, 86, 12, 10, 2);
    rect(36, 88, 8, 6, 3);
    // Top HUD bar
    rect(0, 0, width, 12, 3);
    rect(6, 4, 24, 4, 0);
    rect(36, 4, 14, 4, 1);
    rect(132, 4, 22, 4, 0);
    return;
  }

  if (profile.family === 'compact-slab') {
    // 128x128, 16 colors — arcade jewel skyline + starship
    rect(0, 0, width, height, 0);
    rect(0, 0, width, 48, 1);
    rect(0, 48, width, 24, 2);
    // Stars
    const stars = [
      [14, 12, 5], [38, 22, 8], [62, 10, 12], [94, 18, 5], [112, 28, 15],
      [24, 36, 12], [82, 34, 8], [106, 10, 14],
    ];
    for (const [sx, sy, sc] of stars) rect(sx, sy, 2, 2, sc);
    // Planet
    rect(86, 18, 20, 20, 6);
    rect(90, 20, 12, 6, 7);
    rect(88, 26, 16, 4, 8);
    // City skyline
    const towers = [
      [4, 62, 16, 44, 11], [22, 50, 18, 56, 13], [44, 58, 14, 48, 14],
      [62, 44, 20, 62, 10], [86, 54, 16, 52, 13], [104, 60, 20, 46, 11],
    ];
    for (const [tx, ty, tw, th, tc] of towers) {
      rect(tx, ty, tw, th, tc);
      for (let wy = ty + 4; wy < ty + th - 6; wy += 8) {
        rect(tx + 3, wy, 3, 4, 8);
        if (tw > 14) rect(tx + tw - 6, wy, 3, 4, 12);
      }
    }
    // Neon ground + arcade fighter
    rect(0, 104, width, 24, 0);
    rect(0, 104, width, 2, 12);
    rect(54, 72, 16, 6, 5);
    rect(58, 68, 8, 4, 12);
    rect(50, 76, 6, 4, 6);
    rect(68, 76, 6, 4, 6);
    rect(59, 78, 6, 6, 8);
    // 16-color palette bar at bottom
    const sw = width / 16;
    for (let i = 0; i < 16; i++) rect(i * sw, 118, sw, 10, i);
    return;
  }

  if (profile.family === 'wide-slab') {
    // 240x160, 16 colors — widescreen 3:2 platformer vista
    rect(0, 0, width, 54, 1);
    rect(0, 54, width, 34, 2);
    rect(0, 88, width, 32, 3);
    // Sun & clouds
    rect(188, 16, 26, 26, 8);
    rect(192, 20, 18, 18, 5);
    rect(24, 22, 40, 8, 5);
    rect(34, 16, 20, 6, 5);
    rect(112, 30, 34, 7, 4);
    // Distant hills
    for (let i = 0; i < 38; i++) {
      rect(0 + i, 120 - i, 92 - i * 2, 1, 11);
      rect(110 + i, 120 - i, 100 - i * 2, 1, 10);
    }
    // Floating platforms
    rect(48, 86, 44, 8, 7);
    rect(48, 86, 44, 3, 9);
    rect(122, 70, 54, 8, 7);
    rect(122, 70, 54, 3, 9);
    // Coins
    rect(134, 56, 6, 8, 8);
    rect(146, 56, 6, 8, 8);
    rect(158, 56, 6, 8, 8);
    // Ground & waterfall
    rect(0, 118, width, 42, 0);
    rect(0, 118, width, 6, 9);
    rect(0, 124, width, 16, 11);
    rect(184, 118, 28, 32, 12);
    rect(190, 118, 8, 32, 5);
    // Hero runner
    rect(62, 70, 10, 8, 6);
    rect(64, 72, 6, 4, 5);
    rect(60, 78, 14, 8, 13);
    // 16-color strip
    const sw = width / 16;
    for (let i = 0; i < 16; i++) rect(i * sw, 150, sw, 10, i);
    return;
  }

  // folding-slab: 256x192, 32 colors — twilight crystal citadel
  const skyBands = [0, 1, 2, 29, 30, 9, 10, 16, 17];
  const bandH = Math.ceil(118 / skyBands.length);
  skyBands.forEach((cIdx, i) => rect(0, i * bandH, width, bandH + 1, cIdx));

  // Moon & stars
  rect(196, 20, 26, 26, 19);
  rect(200, 24, 18, 18, 7);
  const nightStars = [[20, 16], [52, 28], [88, 14], [134, 24], [164, 12], [234, 34]];
  for (const [sx, sy] of nightStars) rect(sx, sy, 2, 2, 7);

  // Far mountain range
  for (let i = 0; i < 42; i++) {
    rect(8 + i, 128 - i, 110 - i * 2, 1, 25);
    rect(128 + i, 128 - i, 116 - i * 2, 1, 26);
  }

  // Citadel towers & glowing crystal spire
  rect(96, 62, 64, 68, 2);
  rect(104, 70, 48, 60, 3);
  rect(82, 76, 20, 54, 1);
  rect(154, 76, 20, 54, 1);
  // Battlements
  for (let x = 96; x < 160; x += 12) rect(x, 56, 8, 6, 4);
  // Central crystal spire
  for (let i = 0; i < 24; i++) {
    rect(116 + Math.floor(i / 2), 56 - i, 24 - i, 1, i < 12 ? 27 : 28);
  }
  rect(126, 36, 4, 16, 7);
  // Warm arched windows & torches
  rect(114, 84, 8, 14, 18);
  rect(134, 84, 8, 14, 18);
  rect(122, 108, 12, 22, 0);
  rect(114, 110, 4, 8, 17);
  rect(138, 110, 4, 8, 17);

  // Emerald foreground & bridge
  rect(0, 128, width, 64, 20);
  rect(0, 128, width, 8, 22);
  rect(0, 136, width, 8, 21);
  rect(0, 144, width, 28, 25);
  // Bridge & reflection
  rect(106, 130, 44, 16, 15);
  rect(110, 134, 36, 8, 16);
  rect(120, 150, 16, 4, 28);
  rect(114, 158, 28, 3, 27);
  // 32-color full ramp at bottom
  const sw = width / 32;
  for (let i = 0; i < 32; i++) rect(i * sw, 180, sw + 0.5, 12, i);
}

function DeviceChassis({
  entry,
  shell,
  palette,
  interactive = true,
}: {
  entry: DeviceEntry;
  shell: V2DeviceShell;
  palette: V2DevicePalette;
  interactive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { spec, profile } = entry;

  useEffect(() => {
    if (canvasRef.current) {
      drawPixelScene(canvasRef.current, profile, palette);
    }
  }, [profile, palette]);

  const shellVars = {
    '--shell-base': shell.base,
    '--shell-shadow': shell.shadow,
    '--shell-ink': shell.ink,
    '--shell-button': shell.button,
    '--shell-accent': shell.accent,
  } as CSSProperties;

  const screenNode = (
    <div className="sb-chassis-bezel">
      <div className="sb-chassis-bezel-top">
        <span className="sb-chassis-led" aria-hidden="true" />
        <span className="sb-chassis-bezel-label">
          {profile.display.width}×{profile.display.height} · {profile.display.indexedColors}C
        </span>
      </div>
      <div
        className="sb-chassis-screen-wrap"
        style={{ aspectRatio: `${profile.display.width} / ${profile.display.height}` }}
      >
        <canvas
          ref={canvasRef}
          className="sb-chassis-canvas"
          aria-label={`${spec.name} live ${profile.display.width} by ${profile.display.height} ${palette.name} preview`}
        />
      </div>
      <div className="sb-chassis-brand-row">
        <span>{spec.name.toUpperCase()}</span>
        <span>{spec.aspectRatio}</span>
      </div>
    </div>
  );

  if (profile.family === 'wide-slab') {
    return (
      <div className={`sb-chassis sb-chassis--wide-slab${interactive ? '' : ' is-mini'}`} style={shellVars}>
        <div className="sb-wide-shoulders" aria-hidden="true">
          <span />
          <span />
        </div>
        <div className="sb-wide-body">
          <div className="sb-wide-wing sb-wide-wing--left" aria-hidden="true">
            <div className="sb-dpad"><i /><i /></div>
            <div className="sb-pill-stack">
              <span />
              <span />
            </div>
          </div>
          <div className="sb-wide-center">{screenNode}</div>
          <div className="sb-wide-wing sb-wide-wing--right" aria-hidden="true">
            <div className="sb-ab-cluster">
              <span className="sb-btn-b" />
              <span className="sb-btn-a" />
            </div>
            <div className="sb-speaker-dots">
              <i /><i /><i /><i /><i /><i />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (profile.family === 'folding-slab') {
    return (
      <div className={`sb-chassis sb-chassis--folding-slab${interactive ? '' : ' is-mini'}`} style={shellVars}>
        <div className="sb-fold-lid">{screenNode}</div>
        <div className="sb-fold-hinge" aria-hidden="true">
          <span className="sb-hinge-cap" />
          <span className="sb-hinge-bar" />
          <span className="sb-hinge-cap" />
        </div>
        <div className="sb-fold-deck" aria-hidden="true">
          <div className="sb-fold-speaker-grid">
            <i /><i /><i /><i />
            <i /><i /><i /><i />
          </div>
          <div className="sb-chassis-controls">
            <div className="sb-dpad"><i /><i /></div>
            <div className="sb-ab-cluster">
              <span className="sb-btn-b" />
              <span className="sb-btn-a" />
            </div>
          </div>
          <div className="sb-micro-pills">
            <span />
            <span />
          </div>
        </div>
      </div>
    );
  }

  if (profile.family === 'compact-slab') {
    return (
      <div className={`sb-chassis sb-chassis--compact-slab${interactive ? '' : ' is-mini'}`} style={shellVars}>
        <div className="sb-pocket-notch" aria-hidden="true" />
        {screenNode}
        <div className="sb-chassis-controls sb-chassis-controls--compact" aria-hidden="true">
          <div className="sb-dpad sb-dpad--sm"><i /><i /></div>
          <div className="sb-micro-pills sb-micro-pills--inline">
            <span />
            <span />
          </div>
          <div className="sb-ab-cluster sb-ab-cluster--sm">
            <span className="sb-btn-b" />
            <span className="sb-btn-a" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`sb-chassis sb-chassis--vertical-slab${interactive ? '' : ' is-mini'}`} style={shellVars}>
      {screenNode}
      <div className="sb-chassis-controls" aria-hidden="true">
        <div className="sb-dpad"><i /><i /></div>
        <div className="sb-ab-cluster">
          <span className="sb-btn-b" />
          <span className="sb-btn-a" />
        </div>
      </div>
      <div className="sb-chassis-footer" aria-hidden="true">
        <div className="sb-micro-pills">
          <span />
          <span />
        </div>
        <div className="sb-speaker-vents">
          <i /><i /><i /><i />
        </div>
      </div>
    </div>
  );
}

export function V2DeviceShowcase() {
  const entries = useMemo<DeviceEntry[]>(() => {
    const list: DeviceEntry[] = [];
    for (const spec of V2_DEVICE_SHOWCASE) {
      const profile = getV2HardwareProfile(spec.id);
      if (profile) list.push({ spec, profile });
    }
    return list;
  }, []);

  const [selectedId, setSelectedId] = useState<string>(entries[0]?.spec.id ?? 'slopboy-1000');
  const [shellByDevice, setShellByDevice] = useState<Record<string, string>>(() =>
    Object.fromEntries(entries.map(e => [e.spec.id, e.spec.defaultShellId])),
  );
  const [paletteByDevice, setPaletteByDevice] = useState<Record<string, string>>(() =>
    Object.fromEntries(entries.map(e => [e.spec.id, e.spec.defaultPaletteId])),
  );

  const activeEntry = entries.find(e => e.spec.id === selectedId) ?? entries[0];
  if (!activeEntry) return null;

  const activeShell =
    activeEntry.spec.shells.find(s => s.id === shellByDevice[activeEntry.spec.id]) ??
    activeEntry.spec.shells[0];
  const activePalette =
    activeEntry.spec.palettes.find(p => p.id === paletteByDevice[activeEntry.spec.id]) ??
    activeEntry.spec.palettes[0];

  return (
    <div className="sb-showcase">
      <section className="sb-devices-section" aria-labelledby="active-lineup-heading">
        <div className="sb-devices-section-head">
          <h2 id="active-lineup-heading">Active hardware lineup</h2>
          <span>{entries.length} playable generations</span>
        </div>

        <div className="sb-device-tabs" role="tablist" aria-label="Select a Slopboy hardware generation">
          {entries.map(({ spec, profile }) => {
            const isSelected = spec.id === activeEntry.spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`sb-device-tab${isSelected ? ' is-active' : ''}`}
                onClick={() => setSelectedId(spec.id)}
              >
                <span className="sb-device-tab-gen">{spec.generation}</span>
                <strong>{spec.name}</strong>
                <span className="sb-device-tab-meta">
                  {profile.display.width}×{profile.display.height} · {profile.display.indexedColors} colors
                </span>
              </button>
            );
          })}
        </div>

        <Card className="sb-device-featured">
          <Card.Content className="sb-device-featured-body">
            <div className="sb-device-featured-top">
              <span className="sb-devices-kicker">
                {activeEntry.spec.generation} · {activeEntry.spec.formFactor.toUpperCase()}
              </span>
              <div className="sb-device-badges">
                <Chip color="success" variant="soft">Active Profile</Chip>
                <Chip variant="secondary">{activeEntry.profile.id}</Chip>
              </div>
            </div>

            <div className="sb-stage-grid">
              <div className="sb-stage-visual">
                <DeviceChassis
                  entry={activeEntry}
                  shell={activeShell}
                  palette={activePalette}
                />
                <p className="sb-stage-caption">
                  Live {activeEntry.profile.display.width}×{activeEntry.profile.display.height} canvas · {activePalette.name} ({activeEntry.profile.display.indexedColors} indexed colors)
                </p>
              </div>

              <div className="sb-stage-info">
                <h3>{activeEntry.spec.name}</h3>
                <p className="sb-stage-tagline">{activeEntry.spec.tagline}</p>
                <p className="sb-device-desc">{activeEntry.spec.description}</p>

                <div className="sb-customizer-group">
                  <div className="sb-customizer-label">
                    <span>SHELL FINISH</span>
                    <strong>{activeShell.name}</strong>
                  </div>
                  <div className="sb-shell-swatches" role="radiogroup" aria-label="Shell finish">
                    {activeEntry.spec.shells.map(shell => {
                      const chosen = shell.id === activeShell.id;
                      return (
                        <button
                          key={shell.id}
                          type="button"
                          role="radio"
                          aria-checked={chosen}
                          aria-label={shell.name}
                          title={shell.name}
                          className={`sb-shell-swatch${chosen ? ' is-selected' : ''}`}
                          onClick={() =>
                            setShellByDevice(prev => ({ ...prev, [activeEntry.spec.id]: shell.id }))
                          }
                        >
                          <span style={{ background: shell.base }} />
                          <i style={{ background: shell.button }} />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="sb-customizer-group">
                  <div className="sb-customizer-label">
                    <span>INDEXED PALETTE ({activePalette.colors.length} COLORS)</span>
                    <strong>{activePalette.name}</strong>
                  </div>
                  <div className="sb-palette-pills">
                    {activeEntry.spec.palettes.map(pal => {
                      const chosen = pal.id === activePalette.id;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          className={`sb-palette-pill${chosen ? ' is-selected' : ''}`}
                          onClick={() =>
                            setPaletteByDevice(prev => ({ ...prev, [activeEntry.spec.id]: pal.id }))
                          }
                        >
                          {pal.name}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className={`sb-color-ramp sb-color-ramp--${activePalette.colors.length}`}
                    aria-label={`${activePalette.name} color swatches`}
                  >
                    {activePalette.colors.map((hex, index) => (
                      <span
                        key={`${hex}-${index}`}
                        className="sb-color-tile"
                        style={{ backgroundColor: hex }}
                        title={`#${index.toString().padStart(2, '0')} · ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                <dl className="sb-device-specs">
                  <div>
                    <dt>LOGICAL DISPLAY</dt>
                    <dd>
                      {activeEntry.profile.display.width} × {activeEntry.profile.display.height} ({activeEntry.spec.aspectRatio})
                    </dd>
                  </div>
                  <div>
                    <dt>COLOR DEPTH</dt>
                    <dd>{activeEntry.profile.display.indexedColors} indexed colors</dd>
                  </div>
                  <div>
                    <dt>FORM FACTOR</dt>
                    <dd>{activeEntry.spec.formFactor}</dd>
                  </div>
                  <div>
                    <dt>CONTROLS</dt>
                    <dd>D-Pad · A / B · Start / Select</dd>
                  </div>
                  <div>
                    <dt>CONSTRAINTS</dt>
                    <dd>Display &amp; input contract only (no CPU/RAM/FPS caps)</dd>
                  </div>
                </dl>

                <div className="sb-device-actions">
                  <V2ActionLink
                    href={`/library?devices=${encodeURIComponent(activeEntry.spec.id)}`}
                    variant="primary"
                    size="md"
                  >
                    Play in library <span aria-hidden="true">↗</span>
                  </V2ActionLink>
                  <V2ActionLink href="/ai" variant="secondary" size="md">
                    Build a game for {activeEntry.spec.name} <span aria-hidden="true">↗</span>
                  </V2ActionLink>
                </div>
              </div>
            </div>
          </Card.Content>
        </Card>
      </section>

      <section className="sb-devices-section" aria-labelledby="compare-generations-heading">
        <div className="sb-devices-section-head">
          <h2 id="compare-generations-heading">Compare all generations</h2>
          <span>Click any handheld to inspect</span>
        </div>

        <div className="sb-compare-grid">
          {entries.map(entry => {
            const { spec, profile } = entry;
            const shell =
              spec.shells.find(s => s.id === shellByDevice[spec.id]) ?? spec.shells[0];
            const palette =
              spec.palettes.find(p => p.id === paletteByDevice[spec.id]) ?? spec.palettes[0];
            const isSelected = spec.id === activeEntry.spec.id;

            return (
              <button
                key={spec.id}
                type="button"
                className={`sb-compare-card${isSelected ? ' is-selected' : ''}`}
                onClick={() => setSelectedId(spec.id)}
              >
                <div className="sb-compare-card-top">
                  <span className="sb-devices-kicker">{spec.generation}</span>
                  <span className="sb-compare-ratio">{spec.aspectRatio}</span>
                </div>
                <div className="sb-compare-mini-stage">
                  <DeviceChassis entry={entry} shell={shell} palette={palette} interactive={false} />
                </div>
                <div className="sb-compare-meta">
                  <strong>{spec.name}</strong>
                  <span>{spec.formFactor}</span>
                </div>
                <div className="sb-compare-specs-row">
                  <span>{profile.display.width}×{profile.display.height}</span>
                  <span>{profile.display.indexedColors} colors</span>
                </div>
                <div className="sb-compare-strip" aria-hidden="true">
                  {palette.colors.map((hex, i) => (
                    <i key={`${spec.id}-${i}`} style={{ backgroundColor: hex }} />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
