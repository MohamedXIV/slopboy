import {getGameGuideContract} from '../../../../lib/ai/game-guide.ts';

export function GET(request?: Request): Response {
  const deviceProfile = request ? new URL(request.url).searchParams.get('deviceProfile') ?? undefined : undefined;
  return Response.json(getGameGuideContract(deviceProfile), {
    headers: {
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
