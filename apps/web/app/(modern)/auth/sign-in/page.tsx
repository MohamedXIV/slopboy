import {Alert} from '@heroui/react';
import {authReady} from '../../../../lib/auth/auth-contract';
import SignInForm from '../../../../components/auth/SignInForm';
import SlopboyAuthPanel from '../../../../components/ui/SlopboyAuthPanel';
import {V2ActionLink,V2TextLink} from '../../../../components/v2/V2RouteControls';
import {
  GamepadIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from '../../../../components/auth/DashboardIcons';
import '../../../../components/auth/dashboard-studio.css';

export const dynamic='force-dynamic';
export const metadata={title:'Sign in · Slopboy'};

/** Sign-in page for the production Neon OAuth authorization flow. */
export default async function SignInPage({searchParams}:{searchParams:Promise<{client_id?:string|string[]}>}){
  const query=await searchParams;
  const configured=authReady({
    NEON_AUTH_BASE_URL:process.env.NEON_AUTH_BASE_URL,
    NEON_AUTH_COOKIE_SECRET:process.env.NEON_AUTH_COOKIE_SECRET,
  });
  const oauthRequest=configured&&process.env.VERCEL_ENV==='production'&&
    process.env.MCP_PROD_OAUTH_ENABLED==='1'&&
    typeof query.client_id==='string'&&Boolean(query.client_id);

  return (
    <main className="sb-auth-page flex flex-col items-center gap-6">
      <SlopboyAuthPanel
        titleId="sb-auth-title"
        secondary={
          <V2TextLink href="/auth/activate" className="inline-flex items-center gap-1.5">
            <SparklesIcon /> Have an invitation? Activate your account
          </V2TextLink>
        }
      >
        <SignInForm available={configured} oauthRequest={Boolean(oauthRequest)} />
        {!configured && (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Sign-in unavailable</Alert.Title>
              <Alert.Description>
                Authentication is not configured in this deployment. Local saves stay on this device; previously installed games may be playable offline.
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
        <Alert status="default">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              New account registration is closed during the private development rollout.
            </Alert.Description>
          </Alert.Content>
        </Alert>
        <V2ActionLink className="sb-auth-guest" href="/library" variant="secondary">
          <span className="inline-flex items-center gap-2">
            <GamepadIcon /> Continue as guest
          </span>{' '}
          <span className="sb-auth-guest-caption">NO CLOUD SYNC</span>
        </V2ActionLink>
      </SlopboyAuthPanel>

      <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl px-4">
        <span className="sb-studio-stat-pill">
          <GamepadIcon className="text-accent" />
          <span className="text-muted">Offline guest play</span>
        </span>
        <span className="sb-studio-stat-pill">
          <ShieldCheckIcon className="text-[var(--success)]" />
          <span className="text-muted">Sandboxed cartridges</span>
        </span>
        <span className="sb-studio-stat-pill">
          <SparklesIcon className="text-accent" />
          <span className="text-muted">AI Game Studio</span>
        </span>
      </div>
    </main>
  );
}
