LOCK TABLE public.mcp_create_requests,public.mcp_create_grants IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.mcp_create_grants) OR EXISTS(SELECT 1 FROM public.mcp_create_requests)
 THEN RAISE EXCEPTION 'MCP delegation history retained'; END IF; END $$;
DROP FUNCTION public.save_delegated_mcp_draft(uuid,uuid,text,text,text,timestamptz,uuid,uuid,uuid,text,jsonb,jsonb,text,text);
DROP FUNCTION public.revoke_mcp_create_permission(uuid,uuid);
DROP FUNCTION public.decide_mcp_create_permission(uuid,uuid,boolean,uuid);
DROP FUNCTION public.request_mcp_create_permission(uuid,uuid,text,text,text,timestamptz);
DROP TABLE public.mcp_create_requests;
DROP TABLE public.mcp_create_grants;
