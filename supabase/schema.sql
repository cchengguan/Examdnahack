-- Rankwise community tables, access policies, and private PDF storage.
-- Run this in the Supabase SQL Editor; it is safe to rerun for schema updates.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Rankwise student',
  created_at timestamptz not null default now()
);

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index if not exists friend_requests_sender_idx
  on public.friend_requests (sender_id, status);
create index if not exists friend_requests_recipient_idx
  on public.friend_requests (recipient_id, status);
create unique index if not exists friend_requests_pair_unique
  on public.friend_requests (
    least(sender_id, recipient_id),
    greatest(sender_id, recipient_id)
  );

create table if not exists public.study_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  invite_code text not null unique,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.study_group_members (
  group_id uuid not null references public.study_groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists study_group_members_user_idx
  on public.study_group_members (user_id, group_id);

create table if not exists public.marked_papers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  paper jsonb not null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(paper) = 'object'),
  check (pg_column_size(paper) <= 1000000)
);

create index if not exists marked_papers_user_idx
  on public.marked_papers (user_id, created_at desc);

create table if not exists public.shared_papers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid references auth.users (id) on delete cascade,
  group_id uuid references public.study_groups (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  check ((recipient_id is not null) <> (group_id is not null)),
  check (pg_column_size(payload) <= 1000000)
);

create index if not exists shared_papers_recipient_idx
  on public.shared_papers (recipient_id, created_at desc);
create index if not exists shared_papers_group_idx
  on public.shared_papers (group_id, created_at desc);

create table if not exists public.shared_files (
  id uuid primary key default gen_random_uuid(),
  uploader_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid references auth.users (id) on delete cascade,
  group_id uuid references public.study_groups (id) on delete cascade,
  original_name text not null check (char_length(original_name) between 1 and 255),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  check ((recipient_id is not null) <> (group_id is not null))
);

create index if not exists shared_files_recipient_idx
  on public.shared_files (recipient_id, created_at desc);
create index if not exists shared_files_group_idx
  on public.shared_files (group_id, created_at desc);

create or replace function public.is_study_group_member(
  requested_group_id uuid,
  requested_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.study_group_members as member
    where member.group_id = requested_group_id
      and member.user_id = requested_user_id
  ) and requested_user_id = auth.uid();
$$;

create or replace function public.are_friends(
  first_user_id uuid,
  second_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.friend_requests as request
    where request.status = 'accepted'
      and (
        (request.sender_id = first_user_id and request.recipient_id = second_user_id)
        or (request.sender_id = second_user_id and request.recipient_id = first_user_id)
      )
  ) and first_user_id = auth.uid();
$$;

create or replace function public.handle_new_community_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Rankwise student'
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_rankwise on auth.users;
create trigger on_auth_user_created_rankwise
  after insert on auth.users
  for each row execute procedure public.handle_new_community_user();

insert into public.profiles (id, display_name)
select
  account.id,
  coalesce(
    nullif(trim(account.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(account.email, ''), '@', 1), ''),
    'Rankwise student'
  )
from auth.users as account
on conflict (id) do nothing;

create or replace function public.send_friend_request(requested_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  target_user_id uuid;
  existing_request public.friend_requests%rowtype;
begin
  if current_user_id is null then
    raise exception 'Sign in before sending friend requests.';
  end if;
  if nullif(trim(requested_email), '') is null then
    raise exception 'Enter the email address for your friend.';
  end if;

  select account.id
    into target_user_id
  from auth.users as account
  where lower(account.email) = lower(trim(requested_email))
  limit 1;

  if target_user_id is null then
    raise exception 'No Rankwise account was found for that email address.';
  end if;
  if target_user_id = current_user_id then
    raise exception 'You cannot send a friend request to yourself.';
  end if;

  select request.*
    into existing_request
  from public.friend_requests as request
  where (request.sender_id = current_user_id and request.recipient_id = target_user_id)
     or (request.sender_id = target_user_id and request.recipient_id = current_user_id)
  order by request.created_at desc
  limit 1;

  if found and existing_request.status = 'accepted' then
    raise exception 'You are already friends.';
  elsif found and existing_request.status = 'pending' then
    raise exception 'A friend request is already pending.';
  elsif found then
    update public.friend_requests
      set sender_id = current_user_id,
          recipient_id = target_user_id,
          status = 'pending',
          created_at = now()
      where id = existing_request.id;
  else
    insert into public.friend_requests (sender_id, recipient_id)
    values (current_user_id, target_user_id);
  end if;
end;
$$;

create or replace function public.accept_friend_request(request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.friend_requests
    set status = 'accepted'
    where id = request_id
      and recipient_id = auth.uid()
      and status = 'pending';
  if not found then
    raise exception 'That pending friend request could not be found.';
  end if;
end;
$$;

create or replace function public.decline_friend_request(request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.friend_requests
    set status = 'declined'
    where id = request_id
      and recipient_id = auth.uid()
      and status = 'pending';
  if not found then
    raise exception 'That pending friend request could not be found.';
  end if;
end;
$$;

create or replace function public.create_study_group(requested_name text)
returns table (group_id uuid, group_name text, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  created_id uuid;
  created_name text;
  created_code text;
begin
  if current_user_id is null then
    raise exception 'Sign in before creating a study group.';
  end if;
  if char_length(trim(coalesce(requested_name, ''))) not between 1 and 80 then
    raise exception 'Group names must be between 1 and 80 characters.';
  end if;

  insert into public.study_groups (name, invite_code, created_by)
  values (trim(requested_name), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)), current_user_id)
  returning study_groups.id, study_groups.name, study_groups.invite_code
    into created_id, created_name, created_code;

  insert into public.study_group_members (group_id, user_id, role)
  values (created_id, current_user_id, 'owner');

  return query select created_id, created_name, created_code;
end;
$$;

create or replace function public.join_study_group(requested_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  matched_group_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in before joining a study group.';
  end if;

  select study_group.id
    into matched_group_id
  from public.study_groups as study_group
  where upper(study_group.invite_code) = upper(trim(requested_invite_code))
  limit 1;

  if matched_group_id is null then
    raise exception 'That invitation code is not valid.';
  end if;

  insert into public.study_group_members (group_id, user_id, role)
  values (matched_group_id, current_user_id, 'member')
  on conflict (group_id, user_id) do nothing;

  return matched_group_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.friend_requests enable row level security;
alter table public.study_groups enable row level security;
alter table public.study_group_members enable row level security;
alter table public.marked_papers enable row level security;
alter table public.shared_papers enable row level security;
alter table public.shared_files enable row level security;

drop policy if exists "Profiles visible to self and connections" on public.profiles;
create policy "Profiles visible to self and connections"
  on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or public.are_friends(auth.uid(), id)
    or exists (
      select 1 from public.friend_requests as request
      where request.status = 'pending'
        and (
          (request.sender_id = auth.uid() and request.recipient_id = id)
          or (request.recipient_id = auth.uid() and request.sender_id = id)
        )
    )
  );

drop policy if exists "Friend requests visible to participants" on public.friend_requests;
create policy "Friend requests visible to participants"
  on public.friend_requests for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());

drop policy if exists "Groups visible to members" on public.study_groups;
create policy "Groups visible to members"
  on public.study_groups for select to authenticated
  using (public.is_study_group_member(id, auth.uid()));

drop policy if exists "Users can view their marked papers" on public.marked_papers;
create policy "Users can view their marked papers"
  on public.marked_papers for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can insert their marked papers" on public.marked_papers;
create policy "Users can insert their marked papers"
  on public.marked_papers for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update their marked papers" on public.marked_papers;
create policy "Users can update their marked papers"
  on public.marked_papers for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete their marked papers" on public.marked_papers;
create policy "Users can delete their marked papers"
  on public.marked_papers for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "Group memberships visible to members" on public.study_group_members;
create policy "Group memberships visible to members"
  on public.study_group_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_study_group_member(group_id, auth.uid())
  );

drop policy if exists "Shared papers visible to participants" on public.shared_papers;
create policy "Shared papers visible to participants"
  on public.shared_papers for select to authenticated
  using (
    sender_id = auth.uid()
    or recipient_id = auth.uid()
    or (
      group_id is not null
      and public.is_study_group_member(group_id, auth.uid())
    )
  );

drop policy if exists "Friends and group members can share papers" on public.shared_papers;
create policy "Friends and group members can share papers"
  on public.shared_papers for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (
      (recipient_id is not null and public.are_friends(auth.uid(), recipient_id))
      or (
        group_id is not null
        and public.is_study_group_member(group_id, auth.uid())
      )
    )
  );

drop policy if exists "Shared files visible to participants" on public.shared_files;
create policy "Shared files visible to participants"
  on public.shared_files for select to authenticated
  using (
    uploader_id = auth.uid()
    or recipient_id = auth.uid()
    or (
      group_id is not null
      and public.is_study_group_member(group_id, auth.uid())
    )
  );

drop policy if exists "Friends and group members can share files" on public.shared_files;
create policy "Friends and group members can share files"
  on public.shared_files for insert to authenticated
  with check (
    uploader_id = auth.uid()
    and split_part(storage_path, '/', 1) = auth.uid()::text
    and (
      (recipient_id is not null and public.are_friends(auth.uid(), recipient_id))
      or (
        group_id is not null
        and public.is_study_group_member(group_id, auth.uid())
      )
    )
  );

grant select on public.profiles, public.friend_requests, public.study_groups,
  public.study_group_members, public.marked_papers, public.shared_papers,
  public.shared_files
  to authenticated;
grant insert, update, delete on public.marked_papers to authenticated;
grant insert on public.shared_papers, public.shared_files to authenticated;

revoke all on function public.is_study_group_member(uuid, uuid) from public;
revoke all on function public.are_friends(uuid, uuid) from public;
revoke all on function public.send_friend_request(text) from public;
revoke all on function public.accept_friend_request(uuid) from public;
revoke all on function public.decline_friend_request(uuid) from public;
revoke all on function public.create_study_group(text) from public;
revoke all on function public.join_study_group(text) from public;
grant execute on function public.is_study_group_member(uuid, uuid) to authenticated;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.accept_friend_request(uuid) to authenticated;
grant execute on function public.decline_friend_request(uuid) to authenticated;
grant execute on function public.create_study_group(text) to authenticated;
grant execute on function public.join_study_group(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-shares', 'study-shares', false, 10485760, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf'];

drop policy if exists "Users upload PDFs to their own folder" on storage.objects;
create policy "Users upload PDFs to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'study-shares'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Shared PDF participants can download" on storage.objects;
create policy "Shared PDF participants can download"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'study-shares'
    and exists (
      select 1
      from public.shared_files as shared_file
      where shared_file.storage_path = storage.objects.name
        and (
          shared_file.uploader_id = auth.uid()
          or shared_file.recipient_id = auth.uid()
          or (
            shared_file.group_id is not null
            and public.is_study_group_member(shared_file.group_id, auth.uid())
          )
        )
    )
  );

drop policy if exists "Uploaders can remove their own PDFs" on storage.objects;
create policy "Uploaders can remove their own PDFs"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'study-shares'
    and (storage.foldername(name))[1] = auth.uid()::text
  );


-- ==========================================================================
-- ExamDNA Extension: Multi-Scope Leaderboards, Classrooms, Profiles & Medals
-- (Mirrors supabase/migrations/20261205_leaderboard_achievements.sql)
-- ==========================================================================
-- Run supabase/migrations/20261205_leaderboard_achievements.sql in Supabase SQL Editor
-- after this base schema to add schools, classrooms, achievements, 3D medal metadata,
-- reviewer workflow RPCs, and multi-scope leaderboard RPCs.
