import { V2DeviceShowcase } from '../../../components/v2/V2DeviceShowcase';
import './devices.css';

export const metadata = {
  title: 'Devices · Slopboy',
  description: 'Explore all four Slopboy handheld generations — distinct shapes, logical resolutions, shell finishes, and indexed color palettes.',
};

export default function DevicesPage() {
  return (
    <main className="sb-devices">
      <div className="sb-devices-inner">
        <header className="sb-devices-head">
          <p className="sb-devices-kicker">HARDWARE LOCKER · 4 GENERATIONS</p>
          <h1>Your pocket <em>devices.</em></h1>
          <p>
            From the 4-shade monochrome Slopboy 1000 to the 16-color Pocket &amp; 2000 Wide and the 32-color Fold SP clamshell — every generation defines its own silhouette, resolution, and color palette while leaving gameplay and engine power completely uncapped.
          </p>
        </header>

        <V2DeviceShowcase />
      </div>
    </main>
  );
}
