import {neon} from '@neondatabase/serverless';
import {isGameUuid} from '@slopboy/catalog';
import {encodeCatalogCursor,type CatalogPage} from './catalog-contract';
import {LIST_PUBLIC_GAMES_SQL,LIST_USER_RATINGS_FOR_GAMES_SQL,READ_VISIBLE_GAME_SQL} from './catalog-queries';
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
function mapRow(row:CatalogRow,userRatings?:ReadonlyMap<string,number>):CatalogGameMetadata{
  if(typeof row.id!=='string'||!isGameUuid(row.id)||typeof row.title!=='string'||
    typeof row.genre!=='string'||typeof row.updated_at!=='string')
    throw new CatalogUnavailableError();
  const nullable=(value:unknown):string|null=>typeof value==='string'?value:null;
  const grant=row.access_grant==='friend'||row.access_grant==='tester'||row.access_grant==='collaborator'
    ?row.access_grant:null;
  const parsedAvg=Number(row.average_rating??0);
  const parsedRatingCount=Number(row.rating_count??0);
  const rawUserRating=userRatings?.get(row.id)??(row.user_rating===null||row.user_rating===undefined?null:Number(row.user_rating));
  const parsedPlayCount=Number(row.play_count??0);
  const parsedPlaytime=Number(row.total_playtime_ms??0);
  return {id:row.id,title:row.title,tagline:nullable(row.tagline),
    description:nullable(row.description),genre:row.genre,
    visibility:String(row.visibility),status:String(row.status),
    revisionId:nullable(row.revision_id),engineId:nullable(row.engine_id),
    engineVersion:nullable(row.engine_version),deviceProfile:nullable(row.device_profile),revisionStatus:nullable(row.revision_status),
    createdAt:typeof row.cursor_created_at==='string'?row.cursor_created_at:row.updated_at,
    updatedAt:row.updated_at,
    averageRating:Number.isFinite(parsedAvg)?parsedAvg:0,
    ratingCount:Number.isFinite(parsedRatingCount)?parsedRatingCount:0,
    userRating:rawUserRating!==null&&Number.isInteger(rawUserRating)&&rawUserRating>=1&&rawUserRating<=5?rawUserRating:null,
    playCount:Number.isFinite(parsedPlayCount)?parsedPlayCount:0,
    totalPlaytimeMs:Number.isFinite(parsedPlaytime)?parsedPlaytime:0,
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
  let userRatings:Map<string,number>|undefined;
  if(subjectId&&visible.length>0){
    const gameIds=visible.map(r=>(r as CatalogRow).id).filter((id):id is string=>typeof id==='string'&&isGameUuid(id));
    if(gameIds.length>0){
      const ratingRows=await db.query(LIST_USER_RATINGS_FOR_GAMES_SQL,[subjectId,gameIds]);
      userRatings=new Map();
      for(const r of ratingRows){
        const rec=r as CatalogRow;
        const val=Number(rec.rating);
        if(typeof rec.game_id==='string'&&Number.isInteger(val)&&val>=1&&val<=5){
          userRatings.set(rec.game_id,val);
        }
      }
    }
  }
  const games=visible.map(row=>mapRow(row as CatalogRow,userRatings));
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
