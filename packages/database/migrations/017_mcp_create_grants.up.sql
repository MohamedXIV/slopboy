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

-- A pending request is derived from a verified OAuth identity, not from a
-- browser-provided client ID. Approval requires the matching human session.
CREATE TABLE public.mcp_create_requests (
 id uuid PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 issuer text NOT NULL CHECK(octet_length(issuer) BETWEEN 1 AND 2048 AND issuer LIKE 'https://%'),
 client_id text NOT NULL CHECK(octet_length(client_id) BETWEEN 1 AND 2048),
 resource text NOT NULL CHECK(octet_length(resource) BETWEEN 1 AND 2048 AND resource LIKE 'https://%'),
 requested_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 decided_at timestamptz,
 decision text CHECK(decision IN ('approved','denied')),
 CHECK(expires_at>requested_at AND expires_at<=requested_at+interval '10 minutes'),
 CHECK((decided_at IS NULL)=(decision IS NULL)),
 CHECK(decided_at IS NULL OR (decided_at>=requested_at AND decided_at<=expires_at))
);
CREATE INDEX mcp_create_requests_account ON public.mcp_create_requests(account_id,requested_at);
REVOKE ALL ON public.mcp_create_requests FROM PUBLIC;

CREATE FUNCTION public.request_mcp_create_permission(
 request_id uuid, actor_id uuid, oauth_issuer text, oauth_client text,
 oauth_resource text, token_expiry timestamptz
) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE stamp timestamptz;
BEGIN
 IF request_id IS NULL OR actor_id IS NULL OR oauth_issuer IS NULL OR oauth_client IS NULL
 OR oauth_resource IS NULL OR token_expiry IS NULL OR NOT isfinite(token_expiry) THEN RETURN 'forbidden'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=actor_id AND u.role<>'system'
 AND u.id<>'00000000-0000-4000-a000-000000000001'::uuid) THEN RETURN 'forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('slopboy.mcp-grant:'||actor_id::text,0));
 stamp:=clock_timestamp();
 IF token_expiry<=stamp THEN RETURN 'forbidden'; END IF;
 -- Bound pending requests and rate per account; no automatic grant or renewal.
 IF (SELECT count(*) FROM public.mcp_create_requests r WHERE r.account_id=actor_id
 AND r.requested_at>stamp-interval '1 hour')>=20 OR
 (SELECT count(*) FROM public.mcp_create_requests r WHERE r.account_id=actor_id
 AND r.decided_at IS NULL AND r.expires_at>stamp)>=5 THEN RETURN 'quota'; END IF;
 INSERT INTO public.mcp_create_requests(id,account_id,issuer,client_id,resource,requested_at,expires_at)
 VALUES(request_id,actor_id,oauth_issuer,oauth_client,oauth_resource,stamp,
 least(stamp+interval '10 minutes',token_expiry)) ON CONFLICT(id) DO NOTHING;
 IF NOT FOUND THEN RETURN 'conflict'; END IF;
 RETURN 'pending';
END;
$$;

-- Only the browser session adapter calls this, after explicit approval/denial,
-- verified email, same-origin POST and CSRF checks. Never exposed as an MCP tool.
CREATE FUNCTION public.decide_mcp_create_permission(
 request_id uuid, actor_id uuid, approve boolean, new_grant_id uuid
) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE pending record; stamp timestamptz;
BEGIN
 IF actor_id IS NULL OR approve IS NULL OR (approve AND new_grant_id IS NULL) THEN RETURN 'forbidden'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=actor_id AND u.role<>'system'
 AND u.id<>'00000000-0000-4000-a000-000000000001'::uuid) THEN RETURN 'forbidden'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('slopboy.mcp-grant:'||actor_id::text,0));
 SELECT r.* INTO pending FROM public.mcp_create_requests r
 WHERE r.id=request_id AND r.account_id=actor_id FOR UPDATE;
 stamp:=clock_timestamp();
 IF NOT FOUND OR pending.decided_at IS NOT NULL OR pending.expires_at<=stamp THEN RETURN 'not_found'; END IF;
 IF approve THEN
  -- Reauthorization replaces, never resurrects, the old exact grant.
  IF (SELECT count(*) FROM public.mcp_create_grants g WHERE g.account_id=actor_id
      AND g.revoked_at IS NULL AND g.expires_at>stamp
      AND (g.issuer,g.client_id,g.resource)<>(pending.issuer,pending.client_id,pending.resource))>=20
  THEN RETURN 'quota'; END IF;
  UPDATE public.mcp_create_grants g SET revoked_at=stamp WHERE g.account_id=actor_id
   AND g.issuer=pending.issuer AND g.client_id=pending.client_id AND g.resource=pending.resource
   AND g.revoked_at IS NULL;
  INSERT INTO public.mcp_create_grants(id,account_id,issuer,client_id,resource,granted_at,expires_at)
   VALUES(new_grant_id,actor_id,pending.issuer,pending.client_id,pending.resource,stamp,stamp+interval '30 days');
 END IF;
 UPDATE public.mcp_create_requests r SET decided_at=stamp,decision=CASE WHEN approve THEN 'approved' ELSE 'denied' END
 WHERE r.id=request_id AND r.account_id=actor_id;
 RETURN CASE WHEN approve THEN 'approved' ELSE 'denied' END;
END;
$$;

CREATE FUNCTION public.revoke_mcp_create_permission(grant_id uuid,actor_id uuid)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF actor_id IS NULL THEN RETURN 'not_found'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('slopboy.mcp-grant:'||actor_id::text,0));
 UPDATE public.mcp_create_grants g SET revoked_at=coalesce(g.revoked_at,clock_timestamp())
 WHERE g.id=grant_id AND g.account_id=actor_id;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 RETURN 'revoked';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.request_mcp_create_permission(uuid,uuid,text,text,text,timestamptz) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.decide_mcp_create_permission(uuid,uuid,boolean,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.revoke_mcp_create_permission(uuid,uuid) FROM PUBLIC;
