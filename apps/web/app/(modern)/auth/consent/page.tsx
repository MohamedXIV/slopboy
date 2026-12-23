import {notFound} from 'next/navigation';
import {authReady} from '../../../../lib/auth/auth-contract';
import OAuthConsentForm from '../../../../components/auth/OAuthConsentForm';

export const dynamic='force-dynamic';
export const metadata={title:'Authorize connection · Slopboy'};

/** Production OAuth consent surface. It stays unavailable until explicitly enabled. */
export default async function OAuthConsentPage({searchParams}:{searchParams:Promise<{
  client_id?:string|string[];scope?:string|string[];
}>}){
  const query=await searchParams;
  if(process.env.VERCEL_ENV!=='production'||process.env.MCP_PROD_OAUTH_ENABLED!=='1'||
    !authReady({NEON_AUTH_BASE_URL:process.env.NEON_AUTH_BASE_URL,
      NEON_AUTH_COOKIE_SECRET:process.env.NEON_AUTH_COOKIE_SECRET})||
    typeof query.client_id!=='string'||!query.client_id)notFound();
  return <main className="mx-auto flex w-full max-w-lg flex-col justify-center px-4 py-12 sm:px-6 sm:py-20">
    <OAuthConsentForm clientId={query.client_id}
      requestedScope={typeof query.scope==='string'?query.scope:''}/>
  </main>;
}
