import {Card,Chip} from '@heroui/react';
import {V2_DEVICE_1000,V2_DEVICE_FAMILIES} from '@slopboy/hardware/v2';
import {V2ActionLink} from '../../../components/v2/V2RouteControls';
import './devices.css';

export const metadata = {
  title: 'Devices · Slopboy',
  description: 'Your unlocked Slopboy handhelds and upcoming hardware generations.',
};

const FUTURE_DETAILS: Record<string, string> = {
  'wide-slab': 'Planned higher-resolution widescreen generation with expanded indexed color depth.',
  'compact-slab': 'Planned ultra-portable pocket form factor tailored for quick one-hand play.',
  'folding-slab': 'Planned clamshell generation exploring evolved display formats and controls.',
};

export default function DevicesPage() {
  const lockedFamilies = V2_DEVICE_FAMILIES.filter(f => f.status !== 'active');

  return (
    <main className="sb-devices">
      <div className="sb-devices-inner">
        <header className="sb-devices-head">
          <p className="sb-devices-kicker">HARDWARE LOCKER · GENERATIONS</p>
          <h1>Your pocket <em>devices.</em></h1>
          <p>
            Start with the first-generation Slopboy 1000. Future handheld generations will introduce higher logical resolutions, richer color palettes, and unlockable hardware tiers as the platform grows.
          </p>
        </header>

        <section className="sb-devices-section" aria-labelledby="unlocked-devices-heading">
          <div className="sb-devices-section-head">
            <h2 id="unlocked-devices-heading">Unlocked on this account</h2>
            <span>1 starter handheld</span>
          </div>

          <Card className="sb-device-featured">
            <Card.Content className="sb-device-featured-body">
              <div className="sb-device-featured-top">
                <span className="sb-devices-kicker">GEN 01 · VERTICAL SLAB</span>
                <Chip color="success" variant="soft">Unlocked · Starter</Chip>
              </div>
              <div className="sb-device-featured-grid">
                <div>
                  <h3>Slopboy 1000</h3>
                  <p className="sb-device-desc">
                    The inaugural vertical handheld profile. Its {V2_DEVICE_1000.display.width} × {V2_DEVICE_1000.display.height} display and {V2_DEVICE_1000.display.indexedColors}-shade indexed palette apply specifically to this first generation — not as a cap on future devices.
                  </p>
                  <div className="sb-device-actions">
                    <V2ActionLink href="/library" variant="primary" size="md">
                      Play in library <span aria-hidden="true">↗</span>
                    </V2ActionLink>
                    <V2ActionLink href="/ai" variant="secondary" size="md">
                      Make a game for it <span aria-hidden="true">↗</span>
                    </V2ActionLink>
                  </div>
                </div>
                <dl className="sb-device-specs">
                  <div>
                    <dt>LOGICAL DISPLAY</dt>
                    <dd>{V2_DEVICE_1000.display.width} × {V2_DEVICE_1000.display.height}</dd>
                  </div>
                  <div>
                    <dt>COLOR PROFILE</dt>
                    <dd>{V2_DEVICE_1000.display.indexedColors} indexed shades</dd>
                  </div>
                  <div>
                    <dt>CONTROLS</dt>
                    <dd>D-Pad · A / B · Start / Select</dd>
                  </div>
                  <div>
                    <dt>CONSTRAINTS</dt>
                    <dd>Display &amp; input contract only</dd>
                  </div>
                </dl>
              </div>
            </Card.Content>
          </Card>
        </section>

        <section className="sb-devices-section" aria-labelledby="locked-devices-heading">
          <div className="sb-devices-section-head">
            <h2 id="locked-devices-heading">Future generations</h2>
            <span>Locked · In design</span>
          </div>
          <p className="sb-devices-note">
            Upcoming handheld tiers are still being designed and will step up in resolution and color depth over time, inspired by the historical arc of handheld gaming.
          </p>
          <div className="sb-locked-list">
            {lockedFamilies.map(family => (
              <div key={family.id} className="sb-locked-row">
                <div>
                  <strong>{family.name}</strong>
                  <p>{FUTURE_DETAILS[family.id] ?? 'Future Slopboy handheld profile.'}</p>
                </div>
                <Chip variant="secondary">Locked · Coming later</Chip>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
