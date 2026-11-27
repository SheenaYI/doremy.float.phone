-- Existing push tables are required. Run before deploying the updated push-bridge worker.
-- Selective upstream bridge rule workers (2026-11-27).
create or replace function public.ai_phone_bridge_reserve_rule_runs(
  p_user_id text,
  p_rule_runs jsonb
) returns void
language sql
security definer
set search_path = public
as $function$
  update public.push_bridge_config
     set rule_runs = coalesce(rule_runs, '{}'::jsonb) || coalesce(p_rule_runs, '{}'::jsonb),
         updated_at = now()
   where user_id = p_user_id;
$function$;

-- 现实桥每个 item-rule 独立执行；多个 Edge worker 并发完成时，统计计数必须原子累加。
create or replace function public.ai_phone_bridge_increment_daily_count(
  p_user_id text,
  p_amount integer
) returns void
language sql
security definer
set search_path = public
as $function$
  update public.push_bridge_config
     set daily_count = case
       when daily_count->>'day' = to_char(now() at time zone 'utc', 'YYYY-MM-DD')
         then jsonb_build_object(
           'day', to_char(now() at time zone 'utc', 'YYYY-MM-DD'),
           'count', greatest(0, coalesce((daily_count->>'count')::integer, 0) + greatest(0, p_amount))
         )
       else jsonb_build_object(
         'day', to_char(now() at time zone 'utc', 'YYYY-MM-DD'),
         'count', greatest(0, p_amount)
       )
     end,
     updated_at = now()
   where user_id = p_user_id;
$function$;

revoke all on function public.ai_phone_bridge_reserve_rule_runs(text, jsonb) from public, anon, authenticated;
grant execute on function public.ai_phone_bridge_reserve_rule_runs(text, jsonb) to service_role;
revoke all on function public.ai_phone_bridge_increment_daily_count(text, integer) from public, anon, authenticated;
grant execute on function public.ai_phone_bridge_increment_daily_count(text, integer) to service_role;
