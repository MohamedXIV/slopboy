import {neon} from '@neondatabase/serverless';
import {isGameUuid} from '@slopboy/catalog';
import {encodeCatalogCursor,type CatalogPage} from './catalog-contract';
import {LIST_PUBLIC_GAMES_SQL,LIST_PUBLIC_GAME_STATS_SQL,READ_VISIBLE_GAME_SQL} from './catalog-queries';
import {READ_SHARED_VISIBLE_GAME_SQL} from './game-sharing-queries';

export interface CatalogGameMetadata{
  readonly id:string;readonly title:string;readonly tagline:string|null;
  readonly description:string|null;readonly genre:string;
  readonly visibility:string;readonly status:string;readonly revisionId:string|null;
  readonly engineId:string|null;readonly engineVersion:string|null;
  readonly deviceProfile:string|null;readonly revisionStatus:string|null;
  readonly createdAt:string;readonly updatedAt:string;
  readonly averageRating:number;readonly ratingCount:number;readonly userRating:number|null;
  readonly playCount:number;readonly totalPlaytimeMs:number;
  readonly isOwner:boolean;
  readonly ownerKind:'platform'|'user';
  readonly accessGrant?:'friend'|'tester'|'collaborator'|null;
}
type CatalogRow=Record<string,unknown>;
type GameStatsEntry={
  averageRating:number;
  ratingCount:number;
  userRating:number|null;
  playCount:number;
  totalPlaytimeMs:number;
};

function catalogDatabase(){
  const url=process.env.DATABASE_URL;
  if(!url)return null;
  try{
    const parsed=new URL(url);
    if(!['postgresql:','postgres:'].includes(parsed.protocol)||!parsed.hostname)return null;
    return neon(url);
  }catch{return null;}
}
export function catalogDatabaseConfigured():boolean{return catalogDatabase()!==null;}
export class CatalogUnavailableError extends Error{
  constructor(){super('DATABASE_UNAVAILABLE');this.name='CatalogUnavailableError';}
}
function mapRow(row:CatalogRow,stats?:GameStatsEntry):CatalogGameMetadata{
  if(typeof row.id!=='string'||!isGameUuid(row.id)||typeof row.title!=='string'||
    typeof row.genre!=='string'||typeof row.updated_at!=='string')
    throw new CatalogUnavailableError();
  const nullable=(value:unknown):string|null=>typeof value==='string'?value:null;
  const grant=row.access_grant==='friend'||row.access_grant==='tester'||row.access_grant==='collaborator'
    ?row.access_grant:null;
  return {id:row.id,title:row.title,tagline:nullable(row.tagline),
    description:nullable(row.description),genre:row.genre,
    visibility:String(row.visibility),status:String(row.status),
    revisionId:nullable(row.revision_id),engineId:nullable(row.engine_id),
    engineVersion:nullable(row.engine_version),deviceProfile:nullable(row.device_profile),revisionStatus:nullable(row.revision_status),
    createdAt:typeof row.cursor_created_at==='string'?row.cursor_created_at:row.updated_at,
    updatedAt:row.updated_at,
    averageRating:stats?.averageRating??0,
    ratingCount:stats?.ratingCount??0,
    userRating:stats?.userRating??null,
    playCount:stats?.playCount??0,
    totalPlaytimeMs:stats?.totalPlaytimeMs??0,
    isOwner:row.is_owner===true,
    ownerKind:row.owner_kind==='platform'?'platform':'user',
    accessGrant:grant};
}
export async function listPublicCatalog(page:CatalogPage,subjectId:string|null=null){
  const db=catalogDatabase();if(!db)throw new CatalogUnavailableError();
  // The extra row establishes whether there really is a further page.
  const rows=await db.query(LIST_PUBLIC_GAMES_SQL,[
    page.cursor?.createdAt??null,page.cursor?.gameId??null,page.limit+1,
  ]);
  const visible=rows.slice(0,page.limit);
  const statsByGame=new Map<string,GameStatsEntry>();
  const gameIds=visible
    .map(r=>(r as CatalogRow).id)
    .filter((id):id is string=>typeof id==='string'&&isGameUuid(id));
  if(gameIds.length>0){
    try{
      const statRows=await db.query(LIST_PUBLIC_GAME_STATS_SQL,[gameIds.join(','),subjectId]);
      for(const r of statRows){
        const rec=r as CatalogRow;
        if(typeof rec.game_id!=='string')continue;
        const avg=Number(rec.average_rating??0);
        const count=Number(rec.rating_count??0);
        const userRaw=rec.user_rating===null||rec.user_rating===undefined?null:Number(rec.user_rating);
        const plays=Number(rec.play_count??0);
        const playtime=Number(rec.total_playtime_ms??0);
        statsByGame.set(rec.game_id,{
          averageRating:Number.isFinite(avg)?avg:0,
          ratingCount:Number.isFinite(count)?count:0,
          userRating:userRaw!==null&&Number.isInteger(userRaw)&&userRaw>=1&&userRaw<=5?userRaw:null,
          playCount:Number.isFinite(plays)?plays:0,
          totalPlaytimeMs:Number.isFinite(playtime)?playtime:0,
        });
      }
    }catch{
      // Fall back to zeroed stats if optional ratings/play-stats tables are unavailable to the DB role.
    }
  }
  const games=visible.map(row=>{
    const rec=row as CatalogRow;
    const id=typeof rec.id==='string'?rec.id:'';
    return mapRow(rec,statsByGame.get(id));
  });
  const last=visible[visible.length-1] as CatalogRow|undefined;
  const nextCursor=rows.length>page.limit&&last&&
    typeof last.cursor_created_at==='string'&&typeof last.id==='string'?
    encodeCatalogCursor({createdAt:last.cursor_created_at,gameId:last.id}):null;
  return {games,nextCursor};
}
export async function readVisibleCatalogGame(id:string,subjectId:string|null):Promise<CatalogGameMetadata|null>{
  if(!isGameUuid(id))return null;
  const db=catalogDatabase();if(!db)throw new CatalogUnavailableError();
  const rows=await db.query(READ_VISIBLE_GAME_SQL,[id,subjectId]);
  if(rows[0])return mapRow(rows[0] as CatalogRow);
  if(!subjectId)return null;
  const sharedRows=await db.query(READ_SHARED_VISIBLE_GAME_SQL,[id,subjectId]);
  return sharedRows[0]?mapRow(sharedRows[0] as CatalogRow):null;
}
