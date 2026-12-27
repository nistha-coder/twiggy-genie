-- Run once in the SQL Editor of your own Supabase project. All commerce rows are private.
begin;
create table if not exists public.twiggy_users (
  id text primary key, token_hash text unique, profile text not null,
  state text not null, revision integer not null default 0, created_at bigint not null
);
create table if not exists public.twiggy_accounts (
  email text primary key, user_id text unique not null references public.twiggy_users(id) on delete cascade,
  password_salt text not null, password_hash text not null, password_scheme text not null, created_at bigint not null
);
create table if not exists public.twiggy_auth_sessions (
  token_hash text primary key, user_id text not null references public.twiggy_users(id) on delete cascade,
  expires_at bigint not null, created_at bigint not null
);
create table if not exists public.twiggy_auth_attempts (
  bucket text primary key, attempts integer not null, reset_at bigint not null
);
create index if not exists twiggy_sessions_user_idx on public.twiggy_auth_sessions(user_id);
alter table public.twiggy_users enable row level security;
alter table public.twiggy_accounts enable row level security;
alter table public.twiggy_auth_sessions enable row level security;
alter table public.twiggy_auth_attempts enable row level security;
revoke all on public.twiggy_users,public.twiggy_accounts,public.twiggy_auth_sessions,public.twiggy_auth_attempts from public,anon,authenticated;
grant select,insert,update,delete on public.twiggy_users,public.twiggy_accounts,public.twiggy_auth_sessions,public.twiggy_auth_attempts to service_role;

-- No dynamic SQL; each RPC accepts only the predefined storage operations.
-- Every batch executes atomically in one PostgreSQL transaction.
create or replace function public.twiggy_store(p_ops jsonb)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare item jsonb; a jsonb; op text; row_data jsonb; n integer; output jsonb:='[]'::jsonb;
begin
 if jsonb_typeof(p_ops)<>'array' or jsonb_array_length(p_ops)>10 then raise exception 'Invalid operation batch'; end if;
 for item in select value from jsonb_array_elements(p_ops) loop
  op:=item->>'op'; a:=item->'args'; row_data:=null; n:=0;
  case op
  when 'create_user' then
   insert into public.twiggy_users(id,token_hash,profile,state,created_at) values (a->>0,a->>1,a->>2,a->>3,(a->>4)::bigint) on conflict do nothing; get diagnostics n=row_count;
  when 'user_by_id' then
   select to_jsonb(q) into row_data from (select u.*,ac.email as account_email from public.twiggy_users u left join public.twiggy_accounts ac on ac.user_id=u.id where u.id=a->>0) q;
  when 'user_by_token' then
   select to_jsonb(q) into row_data from (select u.*,ac.email as account_email from public.twiggy_users u left join public.twiggy_accounts ac on ac.user_id=u.id where u.token_hash=a->>0) q;
  when 'session_by_token' then
   select jsonb_build_object('user_id',s.user_id) into row_data from public.twiggy_auth_sessions s where s.token_hash=a->>0 and s.expires_at>(a->>1)::bigint;
  when 'update_user' then
   update public.twiggy_users set profile=a->>0,state=a->>1,revision=revision+1 where id=a->>2 and revision=(a->>3)::integer; get diagnostics n=row_count;
  when 'delete_session' then
   delete from public.twiggy_auth_sessions where token_hash=a->>0; get diagnostics n=row_count;
  when 'create_session' then
   insert into public.twiggy_auth_sessions values (a->>0,a->>1,(a->>2)::bigint,(a->>3)::bigint); get diagnostics n=row_count;
  when 'rate_increment' then
   insert into public.twiggy_auth_attempts as t(bucket,attempts,reset_at) values(a->>0,1,(a->>1)::bigint)
   on conflict(bucket) do update set attempts=case when t.reset_at<(a->>2)::bigint then 1 else t.attempts+1 end,
   reset_at=case when t.reset_at<(a->>3)::bigint then excluded.reset_at else t.reset_at end;
   get diagnostics n=row_count;
  when 'rate_read' then
   select jsonb_build_object('attempts',t.attempts) into row_data from public.twiggy_auth_attempts t where t.bucket=a->>0;
  when 'rate_delete' then
   delete from public.twiggy_auth_attempts where bucket=a->>0; get diagnostics n=row_count;
  when 'account_by_email' then
   select to_jsonb(ac) into row_data from public.twiggy_accounts ac where ac.email=a->>0;
  when 'create_account_user' then
   insert into public.twiggy_users(id,token_hash,profile,state,created_at) values(a->>0,null,a->>1,a->>2,(a->>3)::bigint); get diagnostics n=row_count;
  when 'create_account' then
   insert into public.twiggy_accounts values(a->>0,a->>1,a->>2,a->>3,a->>4,(a->>5)::bigint); get diagnostics n=row_count;
  when 'ensure_managed_account' then
   insert into public.twiggy_users(id,token_hash,profile,state,created_at) values(a->>0,null,a->>2,a->>3,(a->>4)::bigint) on conflict(id) do nothing;
   insert into public.twiggy_accounts values(a->>1,a->>0,'','','supabase-auth-v1',(a->>4)::bigint) on conflict(user_id) do nothing; get diagnostics n=row_count;
  else raise exception 'Operation not allowed';
  end case;
  output:=output||jsonb_build_array(jsonb_build_object('row',row_data,'meta',jsonb_build_object('changes',n)));
 end loop;
 return output;
end;
$$;
revoke all on function public.twiggy_store(jsonb) from public,anon,authenticated;
grant execute on function public.twiggy_store(jsonb) to service_role;
commit;
notify pgrst,'reload schema';
