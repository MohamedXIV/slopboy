import './v2/heroui.css';
import V2AppShell from '../components/v2/V2AppShell';
import ModernNotFound from './(modern)/not-found';

/** Root-level 404 boundary so unmatched URLs render Slopboy's branded 404 instead of Next.js default. */
export default function RootNotFound() {
  return (
    <V2AppShell>
      <ModernNotFound />
    </V2AppShell>
  );
}
