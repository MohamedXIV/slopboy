import {NextResponse,type NextRequest} from 'next/server';
import {currentSubject} from '../../../lib/auth/server';
import {catalogDatabaseConfigured,listPublicCatalog} from '../../../server/catalog-data';
import {parseCatalogPage} from '../../../server/catalog-contract';
import {computeCatalogEtag,getCachedPublicCatalog} from '../../../server/catalog-cache';

export const dynamic='force-dynamic';
export const runtime='nodejs';
// Avoid CDN caching before publication invalidation is validated; rely on server data cache + ETag 304.
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};

export async function GET(request:NextRequest){
  const parsed=parseCatalogPage(request.nextUrl.searchParams);
  if(!parsed.ok)return NextResponse.json({error:parsed.error},{status:400,headers});
  if(!catalogDatabaseConfigured())
    return NextResponse.json({error:'DATABASE_UNAVAILABLE'},{status:503,headers});
  try{
    const subject=await currentSubject().catch(()=>null);
    const subjectId=subject?.emailVerified?subject.id:null;
    const ifNoneMatch=request.headers.get('if-none-match');

    // Fast path: anonymous first-page requests hit the tagged server cache (no DB query unless mutated).
    if(!parsed.page.cursor&&!subjectId){
      const cached=await getCachedPublicCatalog(parsed.page.limit);
      if(cached){
        const responseHeaders={...headers,ETag:cached.etag};
        if(ifNoneMatch&&ifNoneMatch===cached.etag){
          return new NextResponse(null,{status:304,headers:responseHeaders});
        }
        return NextResponse.json(
          {games:cached.games,nextCursor:cached.nextCursor},
          {headers:responseHeaders},
        );
      }
    }

    const result=await listPublicCatalog(parsed.page,subjectId);
    const etag=computeCatalogEtag(result.games,result.nextCursor);
    const responseHeaders={...headers,ETag:etag};
    if(ifNoneMatch&&ifNoneMatch===etag){
      return new NextResponse(null,{status:304,headers:responseHeaders});
    }
    return NextResponse.json(result,{headers:responseHeaders});
  }catch{
    return NextResponse.json({error:'DATABASE_UNAVAILABLE'},{status:503,headers});
  }
}
