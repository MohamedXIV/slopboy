import {getGameGuideMarkdown} from '../../../../lib/ai/game-guide.ts';

export function GET(request?: Request): Response {
  const deviceProfile = request ? new URL(request.url).searchParams.get('deviceProfile') ?? undefined : undefined;
  return new Response(getGameGuideMarkdown(deviceProfile), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
