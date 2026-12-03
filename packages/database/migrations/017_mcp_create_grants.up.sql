-- Explicit Slopboy-side delegation; an OpenID token alone never authorizes a mutation.
-- Server-only; no client token, refresh token, or password is stored.
CREATE TABLE public.mcp_create_grants (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  issuer text NOT NULL CHECK(octet_length(issuer) BETWEEN 1 AND 2048 AND issuer LIKE 'https://%'),
  client_id text NOT NULL CHECK(octet_length(client_id) BETWEEN 1 AND 2048),
  resource text NOT NULL CHECK(octet_length(resource) BETWEEN 1 AND 2048 AND resource LIKE 'https://%'),
  permission text NOT NULL DEFAULT 'games:create-private' CHECK(permission='games:create-private'),
  granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK(expires_at>granted_at AND expires_at<=granted_at+interval '30 days'),
  CHECK(revoked_at IS NULL OR revoked_at>=granted_at)
);
CREATE INDEX mcp_create_grants_account ON public.mcp_create_grants(account_id);
REVOKE ALL ON public.mcp_create_grants FROM PUBLIC;

-- Only a verified server adapter may invoke this. Lock the exact grant until the
-- source save commits, so a committed revocation blocks even idempotent retries.
-- No target-game parameter: this permission cannot edit or publish an existing game.
CREATE FUNCTION public.save_delegated_mcp_draft(
  grant_id uuid, actor_id uuid, oauth_issuer text, oauth_client text,
  oauth_resource text, token_expiry timestamptz, new_game uuid, revision uuid,
  submission uuid, fingerprint text, metadata jsonb, manifest jsonb,
  source_language text, source_body text
) RETURNS TABLE(outcome text,game_id uuid,revision_id uuid,checksum text)
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE allowed_grant record;
BEGIN
  SELECT g.expires_at,g.revoked_at INTO allowed_grant FROM public.mcp_create_grants g
  WHERE g.id=grant_id AND g.account_id=actor_id AND g.issuer=oauth_issuer
    AND g.client_id=oauth_client AND g.resource=oauth_resource
    AND g.permission='games:create-private' FOR UPDATE;
  IF NOT FOUND OR allowed_grant.revoked_at IS NOT NULL
    OR allowed_grant.expires_at<=clock_timestamp()
    OR token_expiry IS NULL OR token_expiry<=clock_timestamp() OR NOT isfinite(token_expiry) THEN
    RETURN QUERY SELECT 'forbidden',NULL::uuid,NULL::uuid,NULL::text;
    RETURN;
  END IF;
  RETURN QUERY SELECT s.outcome,s.game_id,s.revision_id,s.checksum
    FROM public.save_validated_source(actor_id,'00000000-0000-4000-a000-000000000001'::uuid,
    NULL::uuid,new_game,revision,submission,fingerprint,metadata,manifest,source_language,source_body) s;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_delegated_mcp_draft(uuid,uuid,text,text,text,timestamptz,uuid,uuid,uuid,text,jsonb,jsonb,text,text) FROM PUBLIC;
