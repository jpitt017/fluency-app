-- The schema inventory is operational CI data, not a learner-facing RPC.
-- Keep it available to the service-role live-schema check only.
revoke all on function public.verify_app_schema() from public, anon, authenticated;
grant execute on function public.verify_app_schema() to service_role;
