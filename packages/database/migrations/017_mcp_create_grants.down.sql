LOCK TABLE public.mcp_create_grants IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.mcp_create_grants)
 THEN RAISE EXCEPTION 'MCP delegation history retained'; END IF; END $$;
DROP FUNCTION public.save_delegated_mcp_draft(uuid,uuid,text,text,text,timestamptz,uuid,uuid,uuid,text,jsonb,jsonb,text,text);
DROP TABLE public.mcp_create_grants;
