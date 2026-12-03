import {isGameUuid} from '../../../packages/catalog/src/index.ts';

export interface VerifiedDelegationIdentity {
  readonly subjectId:string;
  readonly clientId:string;
  readonly issuer:string;
  readonly resource:string;
  readonly expiresAtEpochSeconds:number;
}

/** Only call with the verified result from Neon withMcpAuth. Issuer/resource
 * are the exact configuration of that verifier, not decoded request claims. */
export function verifiedDelegationIdentity(identity:{sub:unknown;clientId?:unknown;expiresAt?:unknown},
  issuer:string,resource:string,now=Date.now()):VerifiedDelegationIdentity|null {
  if(typeof identity.sub!=='string'||!isGameUuid(identity.sub)||
    typeof identity.clientId!=='string'||!identity.clientId.trim()||Buffer.byteLength(identity.clientId)>2048||
    typeof identity.expiresAt!=='number'||!Number.isSafeInteger(identity.expiresAt)||
    identity.expiresAt<=now/1000||!Number.isFinite(new Date(identity.expiresAt*1000).getTime()))return null;
  return Object.freeze({subjectId:identity.sub,clientId:identity.clientId,issuer,resource,
    expiresAtEpochSeconds:identity.expiresAt});
}
