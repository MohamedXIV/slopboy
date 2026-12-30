'use client';

import type {CSSProperties} from 'react';
import {makeCartridgeAppearance} from './cartridge-cover';
import GameThumbnailArt from './GameThumbnailArt';
import './v2-cartridge.css';

export default function V2CartridgeArt({
  id,
  title,
  index,
  compact = false,
  genre,
  deviceLabel,
}: {
  id: string;
  title: string;
  emblem?: string;
  index: number;
  compact?: boolean;
  genre?: string;
  deviceLabel?: string;
}) {
  const art = makeCartridgeAppearance(id);
  const vars = {
    '--cart-primary': art.primary,
    '--cart-secondary': art.secondary,
    '--cart-highlight': art.highlight,
  } as CSSProperties;
  return (
    <div
      className={'v2-cart-shell' + (compact ? ' v2-cart-shell--compact' : '')}
      style={vars}
      aria-label={'Gameplay cartridge artwork for ' + title}
    >
      <div className="v2-cart-grip" aria-hidden="true"><i /><i /><i /><i /><i /></div>
      <div className="v2-cart-label">
        <span className="v2-cart-serial">SLOPBOY / CARTRIDGE {String(index + 1).padStart(3, '0')}</span>
        <GameThumbnailArt id={id} title={title} genre={genre} />
        <div className="v2-cart-title">
          <strong>{title}</strong>
          <span>{(deviceLabel ?? 'SLOPBOY 1000').toUpperCase()}</span>
        </div>
      </div>
      <div className="v2-cart-contacts" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => <i key={i} />)}
      </div>
    </div>
  );
}
