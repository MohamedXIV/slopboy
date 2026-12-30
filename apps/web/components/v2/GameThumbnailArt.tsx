'use client';

import { useSyncExternalStore } from 'react';
import { readCapturedThumbnail, subscribeThumbnails } from './library-ratings';

interface GameThumbnailArtProps {
  readonly id: string;
  readonly title: string;
  readonly genre?: string;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Renders an authentic pixel-art gameplay thumbnail for every cartridge:
 * - Upgrades automatically to a live captured screenshot once the user plays the game.
 * - Falls back to a handcrafted pixel-art gameplay scene matching each game's real palette & mechanics
 *   (or a genre-matched procedural pixel scene for dynamic catalog titles) instead of generic letters.
 */
export default function GameThumbnailArt({ id, title, genre }: GameThumbnailArtProps) {
  const captured = useSyncExternalStore(
    subscribeThumbnails,
    () => readCapturedThumbnail(id),
    () => null,
  );

  if (captured) {
    return (
      <img
        src={captured}
        alt={`${title} gameplay screenshot`}
        className="v2-cart-artwork v2-cart-artwork--captured"
      />
    );
  }

  // Handcrafted real-palette pixel gameplay thumbnails for built-in & showcase titles
  switch (id) {
    // Pocket Pulse — 128x128 16-color neon square arena (Slopboy Pocket)
    case 'f8a1c3d5-4e62-4b97-8c14-9e2a5f38b712':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#0d0b1e" />
          {/* Arena grid */}
          <rect x="20" y="10" width="120" height="76" fill="#181434" />
          <rect x="20" y="10" width="120" height="2" fill="#3b2f7a" />
          <rect x="20" y="84" width="120" height="2" fill="#3b2f7a" />
          <rect x="20" y="10" width="2" height="76" fill="#3b2f7a" />
          <rect x="138" y="10" width="2" height="76" fill="#3b2f7a" />
          {/* Sweeping laser beam */}
          <rect x="22" y="28" width="116" height="4" fill="#ff3b7a" />
          <rect x="22" y="29" width="116" height="2" fill="#ffd2e2" />
          {/* Nova shockwave ring */}
          <circle cx="80" cy="52" r="22" fill="none" stroke="#3bf5ff" strokeWidth="3" />
          <circle cx="80" cy="52" r="14" fill="none" stroke="#a6fff9" strokeWidth="1.5" />
          {/* Player pulse core */}
          <rect x="75" y="47" width="10" height="10" fill="#3bf5ff" />
          <rect x="77" y="49" width="6" height="6" fill="#ffffff" />
          {/* Enemy drones & combo orbs */}
          <rect x="36" y="42" width="8" height="8" fill="#ff6b35" />
          <rect x="38" y="44" width="4" height="4" fill="#ffe66d" />
          <rect x="114" y="60" width="8" height="8" fill="#ff3b7a" />
          <rect x="116" y="62" width="4" height="4" fill="#ffffff" />
          <rect x="52" y="66" width="5" height="5" fill="#7dff6b" />
          <rect x="102" y="38" width="5" height="5" fill="#ffe66d" />
          {/* HUD bar */}
          <rect x="24" y="14" width="28" height="4" fill="#3bf5ff" />
          <rect x="118" y="14" width="16" height="4" fill="#ffe66d" />
        </svg>
      );

    // Neon Drift — 240x160 16-color widescreen starfighter shooter (Slopboy 2000 Wide)
    case 'd5e2a4b8-9c13-4f76-a208-7b3e6d91c405':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#090b1a" />
          {/* Speed starfield */}
          <rect x="10" y="16" width="14" height="2" fill="#2d3b75" />
          <rect x="44" y="28" width="20" height="2" fill="#3d52a0" />
          <rect x="22" y="72" width="18" height="2" fill="#2d3b75" />
          <rect x="78" y="82" width="24" height="2" fill="#3d52a0" />
          <rect x="92" y="14" width="12" height="2" fill="#6b8cff" />
          {/* Starfighter player ship */}
          <rect x="18" y="44" width="18" height="8" fill="#2df2ff" />
          <rect x="22" y="40" width="8" height="16" fill="#189ad3" />
          <rect x="30" y="46" width="8" height="4" fill="#ffffff" />
          {/* Thruster flame */}
          <rect x="10" y="46" width="8" height="4" fill="#ff9f1c" />
          <rect x="6" y="47" width="5" height="2" fill="#ffe66d" />
          {/* Spread plasma bolts */}
          <rect x="46" y="38" width="10" height="3" fill="#ff2e97" />
          <rect x="52" y="46" width="12" height="3" fill="#3bf5ff" />
          <rect x="46" y="54" width="10" height="3" fill="#ff2e97" />
          <rect x="76" y="46" width="14" height="3" fill="#ffffff" />
          {/* Boss dreadnought */}
          <rect x="114" y="24" width="32" height="48" fill="#352459" />
          <rect x="108" y="32" width="12" height="32" fill="#5e3696" />
          <rect x="118" y="38" width="16" height="20" fill="#ff2e97" />
          <rect x="122" y="42" width="8" height="12" fill="#ffe66d" />
          {/* Boss HP bar */}
          <rect x="104" y="8" width="46" height="5" fill="#1e1738" />
          <rect x="106" y="9" width="32" height="3" fill="#ff2e97" />
          <rect x="10" y="8" width="26" height="4" fill="#2df2ff" />
        </svg>
      );

    // Prism Realm — 256x192 32-color crystal kingdom adventure (Slopboy Fold SP)
    case 'e6f9b3c4-7a28-4d51-b936-8d4c2a70e507':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          {/* Sky & mountains */}
          <rect width="160" height="40" fill="#231c4d" />
          <rect x="0" y="22" width="160" height="18" fill="#3f2d7a" />
          <polygon points="10,40 36,14 62,40" fill="#523b9e" />
          <polygon points="94,40 126,10 158,40" fill="#523b9e" />
          {/* Emerald kingdom floor */}
          <rect x="0" y="40" width="160" height="56" fill="#246a4a" />
          <rect x="0" y="40" width="160" height="6" fill="#38a169" />
          {/* Stone path */}
          <rect x="60" y="46" width="40" height="50" fill="#7c738f" />
          <rect x="64" y="46" width="32" height="50" fill="#a298b8" />
          {/* Crystal spire */}
          <polygon points="80,10 92,38 68,38" fill="#3bf5ff" />
          <polygon points="80,10 86,38 80,38" fill="#c2ffff" />
          {/* Hero + crystal blade arc */}
          <rect x="52" y="58" width="10" height="14" fill="#ffbe0b" />
          <rect x="54" y="52" width="6" height="6" fill="#ffd6a5" />
          <path d="M64 52 Q78 58 66 74" fill="none" stroke="#3bf5ff" strokeWidth="4" />
          {/* Sanctum Guardian */}
          <rect x="102" y="52" width="18" height="22" fill="#d92672" />
          <rect x="106" y="56" width="4" height="4" fill="#ffe66d" />
          <rect x="112" y="56" width="4" height="4" fill="#ffe66d" />
          {/* Hearts HUD */}
          <rect x="8" y="6" width="6" height="6" fill="#ff4d6d" />
          <rect x="16" y="6" width="6" height="6" fill="#ff4d6d" />
          <rect x="24" y="6" width="6" height="6" fill="#ff4d6d" />
        </svg>
      );

    // Crypt Blade — 160x144 4-shade dungeon (Slopboy 1000)
    case 'b4c8e1f2-3a7d-4e91-9b52-8f60a1c3d401':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#173026" />
          {/* Dungeon floor */}
          <rect x="14" y="14" width="132" height="68" fill="#8bac6f" />
          {/* Stone bricks & Sanctum gate */}
          <rect x="64" y="8" width="32" height="10" fill="#d7e894" />
          <rect x="68" y="10" width="6" height="8" fill="#173026" />
          <rect x="77" y="10" width="6" height="8" fill="#173026" />
          <rect x="86" y="10" width="6" height="8" fill="#173026" />
          {/* Pillars */}
          <rect x="28" y="26" width="12" height="12" fill="#3a6347" />
          <rect x="120" y="26" width="12" height="12" fill="#3a6347" />
          <rect x="28" y="60" width="12" height="12" fill="#3a6347" />
          <rect x="120" y="60" width="12" height="12" fill="#3a6347" />
          {/* Knight + sword slash */}
          <rect x="54" y="46" width="12" height="14" fill="#173026" />
          <rect x="56" y="48" width="8" height="4" fill="#d7e894" />
          <path d="M68 42 Q84 52 70 64" fill="none" stroke="#d7e894" strokeWidth="4" />
          {/* Crypt Warden */}
          <rect x="92" y="42" width="16" height="20" fill="#173026" />
          <rect x="95" y="46" width="3" height="3" fill="#d7e894" />
          <rect x="102" y="46" width="3" height="3" fill="#d7e894" />
        </svg>
      );

    // Sky Climber — 160x144 4-shade platformer (Slopboy 1000)
    case 'c7f3a9d1-8e25-4b6c-8a41-5e9d2c70b603':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#d7e894" />
          {/* Clouds */}
          <rect x="16" y="14" width="28" height="8" fill="#8bac6f" />
          <rect x="112" y="20" width="30" height="8" fill="#8bac6f" />
          {/* Platforms */}
          <rect x="12" y="76" width="54" height="10" fill="#173026" />
          <rect x="14" y="76" width="50" height="3" fill="#3a6347" />
          <rect x="64" y="54" width="46" height="8" fill="#173026" />
          <rect x="106" y="34" width="42" height="8" fill="#173026" />
          {/* Spring pad */}
          <rect x="44" y="71" width="14" height="5" fill="#3a6347" />
          {/* Jumping climber + coins */}
          <rect x="74" y="34" width="10" height="12" fill="#173026" />
          <rect x="76" y="36" width="6" height="4" fill="#d7e894" />
          <rect x="92" y="24" width="6" height="6" fill="#3a6347" />
          <rect x="122" y="20" width="6" height="6" fill="#3a6347" />
        </svg>
      );

    // Gem Miner — 160x144 4-shade cavern (Slopboy 1000)
    case '39b1f7c2-9a4d-45e8-b8c1-6204d9c3a810':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#173026" />
          <rect x="12" y="18" width="136" height="66" fill="#3a6347" />
          {/* Dug tunnels */}
          <rect x="24" y="32" width="112" height="18" fill="#8bac6f" />
          <rect x="68" y="32" width="22" height="44" fill="#8bac6f" />
          {/* Sparkling gems */}
          <polygon points="40,36 46,41 40,46 34,41" fill="#d7e894" />
          <polygon points="118,36 124,41 118,46 112,41" fill="#d7e894" />
          <polygon points="79,60 85,65 79,70 73,65" fill="#d7e894" />
          {/* Miner */}
          <rect x="73" y="35" width="12" height="12" fill="#173026" />
          <rect x="75" y="37" width="8" height="4" fill="#d7e894" />
          {/* Top HUD */}
          <rect x="14" y="6" width="32" height="5" fill="#d7e894" />
          <rect x="118" y="6" width="28" height="5" fill="#8bac6f" />
        </svg>
      );

    // Star Hopper — 160x144 4-shade space arcade (Slopboy 1000)
    case '7a4e2c18-5f3b-4d90-a612-8b3d1e4f9c20':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#173026" />
          {/* Stars */}
          <rect x="20" y="16" width="3" height="3" fill="#d7e894" />
          <rect x="64" y="24" width="3" height="3" fill="#8bac6f" />
          <rect x="134" y="18" width="3" height="3" fill="#d7e894" />
          <rect x="44" y="74" width="3" height="3" fill="#8bac6f" />
          {/* Meteors */}
          <rect x="74" y="16" width="18" height="14" fill="#3a6347" />
          <rect x="108" y="58" width="20" height="16" fill="#3a6347" />
          {/* Hopper ship */}
          <rect x="34" y="42" width="16" height="10" fill="#d7e894" />
          <rect x="26" y="45" width="8" height="4" fill="#8bac6f" />
          {/* Star beacon */}
          <polygon points="124,26 128,34 136,34 130,40 132,48 124,43 116,48 118,40 112,34 120,34" fill="#d7e894" />
        </svg>
      );

    // Tiny Catcher — 160x144 4-shade arcade catcher (Slopboy 1000)
    case '5b0edbf4-644d-43f4-9ad3-5506eacd05d3':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#dce9a3" />
          {/* Score bar */}
          <rect x="0" y="0" width="160" height="14" fill="#254637" />
          <rect x="10" y="5" width="26" height="4" fill="#dce9a3" />
          <rect x="128" y="5" width="22" height="4" fill="#9bbc6e" />
          {/* Falling squares */}
          <rect x="36" y="24" width="10" height="10" fill="#254637" />
          <rect x="82" y="42" width="10" height="10" fill="#254637" />
          <rect x="118" y="28" width="10" height="10" fill="#4f7a55" />
          {/* Catcher paddle */}
          <rect x="64" y="76" width="36" height="8" fill="#254637" />
          <rect x="64" y="70" width="5" height="6" fill="#254637" />
          <rect x="95" y="70" width="5" height="6" fill="#254637" />
          <rect x="70" y="78" width="24" height="3" fill="#9bbc6e" />
        </svg>
      );

    // Star Patrol — 160x144 4-shade space shooter (Slopboy 1000)
    case 'f8067e25-7c16-4e9d-b496-69b1b8fe7ccc':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#1b302b" />
          {/* Enemy ships */}
          <rect x="30" y="16" width="14" height="8" fill="#9bbc6e" />
          <rect x="72" y="22" width="16" height="9" fill="#dce9a3" />
          <rect x="114" y="16" width="14" height="8" fill="#9bbc6e" />
          {/* Pulse laser */}
          <rect x="79" y="40" width="3" height="18" fill="#dce9a3" />
          {/* Player cannon */}
          <polygon points="80,68 92,84 68,84" fill="#dce9a3" />
          <rect x="76" y="78" width="8" height="4" fill="#4f7a55" />
        </svg>
      );

    // Circuit Slide — 160x144 4-shade sliding tile puzzle (Slopboy 1000)
    case '3ce74eec-ca3c-484b-8d16-2af4840c539b':
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill="#243c42" />
          <rect x="36" y="8" width="88" height="80" fill="#17282c" />
          {/* 3x3 circuit tiles with 1 open slot */}
          {[
            [42, 14], [69, 14], [96, 14],
            [42, 39], [69, 39], [96, 39],
            [42, 64], [69, 64],
          ].map(([x, y], idx) => (
            <g key={idx}>
              <rect x={x} y={y} width="22" height="20" fill={idx % 2 === 0 ? '#9fb7aa' : '#dce9a3'} />
              <rect x={x + 4} y={y + 8} width="14" height="4" fill="#243c42" />
              <rect x={x + 9} y={y + 4} width="4" height="12" fill="#243c42" />
            </g>
          ))}
          <rect x="96" y="64" width="22" height="20" fill="#0f1d20" stroke="#53756d" strokeWidth="1.5" />
        </svg>
      );

    default: {
      // Genre-aware procedural pixel gameplay scene for dynamic/user-created catalog games
      const seed = hashSeed(id + title);
      const isShooter = (genre ?? '').toLowerCase().includes('shoot');
      const isPuzzle = (genre ?? '').toLowerCase().includes('puzzle');
      const palettes = [
        ['#162a26', '#3d6954', '#94b876', '#e0f0a4'],
        ['#17142e', '#3c3075', '#ff548e', '#5ef2ff'],
        ['#1f1b24', '#5c3c58', '#d97a4a', '#f7e2a8'],
      ] as const;
      const [bg, mid, accent, hi] = palettes[seed % palettes.length];
      return (
        <svg className="v2-cart-artwork" viewBox="0 0 160 96" shapeRendering="crispEdges" role="img" aria-label={`${title} gameplay preview`}>
          <rect width="160" height="96" fill={bg} />
          <rect x="0" y="0" width="160" height="12" fill={mid} />
          <rect x="8" y="4" width="28" height="4" fill={hi} />
          <rect x="130" y="4" width="20" height="4" fill={accent} />
          {isPuzzle ? (
            <>
              {[0, 1, 2, 3].map(col =>
                [0, 1, 2].map(row => (
                  <rect
                    key={`${col}-${row}`}
                    x={36 + col * 22}
                    y={20 + row * 22}
                    width="18"
                    height="18"
                    fill={(col + row + seed) % 3 === 0 ? hi : (col + row) % 2 === 0 ? accent : mid}
                  />
                )),
              )}
            </>
          ) : isShooter ? (
            <>
              <rect x="26" y="44" width="16" height="8" fill={hi} />
              <rect x="48" y="46" width="12" height="3" fill={accent} />
              <rect x="74" y="46" width="12" height="3" fill={hi} />
              <rect x="112" y="28" width="14" height="10" fill={accent} />
              <rect x="124" y="54" width="14" height="10" fill={accent} />
            </>
          ) : (
            <>
              <rect x="0" y="76" width="160" height="20" fill={mid} />
              <rect x="28" y="58" width="34" height="6" fill={accent} />
              <rect x="92" y="44" width="38" height="6" fill={accent} />
              <rect x="38" y="44" width="12" height="14" fill={hi} />
              <rect x="106" y="32" width="8" height="8" fill={hi} />
            </>
          )}
        </svg>
      );
    }
  }
}
