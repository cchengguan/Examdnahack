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
    or profile_public = true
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

-- ExamDNA Extension Migration: Multi-Scope Leaderboards, Classrooms, Profiles & 3D Achievements
-- Safe to run on an existing ExamDNA/Rankwise database (idempotent, preserves all existing data).

-- 1. Verified Schools Registry
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  short_name text not null,
  country_code text not null default 'SG',
  verified_domains text[] not null default '{}',
  created_at timestamptz not null default now()
);

insert into public.schools (name, short_name, country_code, verified_domains)
values
  ('National University of Singapore', 'NUS', 'SG', array['u.nus.edu', 'nus.edu.sg']),
  ('Nanyang Technological University', 'NTU', 'SG', array['e.ntu.edu.sg', 'ntu.edu.sg']),
  ('Singapore Management University', 'SMU', 'SG', array['smu.edu.sg']),
  ('Singapore University of Technology and Design', 'SUTD', 'SG', array['mymail.sutd.edu.sg', 'sutd.edu.sg']),
  ('Singapore Institute of Technology', 'SIT', 'SG', array['sit.singaporetech.edu.sg', 'singaporetech.edu.sg']),
  ('Raffles Institution', 'RI', 'SG', array['ri.edu.sg']),
  ('Hwa Chong Institution', 'HCI', 'SG', array['hci.edu.sg']),
  ('NUS High School of Math and Science', 'NUSH', 'SG', array['nushigh.edu.sg']),
  ('Victoria Junior College', 'VJC', 'SG', array['vjc.edu.sg']),
  ('Dunman High School', 'DHS', 'SG', array['dhs.sg'])
on conflict (name) do nothing;

-- 2. Extend existing public.profiles (preserving existing rows & display_name)
alter table public.profiles
  add column if not exists username text,
  add column if not exists avatar_url text,
  add column if not exists bio text not null default '',
  add column if not exists role text not null default 'student'
    check (role in ('student', 'teacher', 'admin')),
  add column if not exists school_name text,
  add column if not exists verified_school_id uuid references public.schools (id) on delete set null,
  add column if not exists region_code text default 'SG',
  add column if not exists region_verified boolean not null default false,
  add column if not exists leaderboard_opt_in boolean not null default true,
  add column if not exists profile_public boolean not null default true;

create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username))
  where username is not null;

create index if not exists profiles_verified_school_idx
  on public.profiles (verified_school_id)
  where verified_school_id is not null and leaderboard_opt_in = true;

create index if not exists profiles_singapore_leaderboard_idx
  on public.profiles (region_code, region_verified, leaderboard_opt_in)
  where region_code = 'SG' and region_verified = true and leaderboard_opt_in = true;

-- Backfill usernames safely for existing profiles that lack one
update public.profiles
set username = lower(
  regexp_replace(
    coalesce(nullif(trim(display_name), ''), 'student'),
    '[^a-zA-Z0-9]+',
    '',
    'g'
  )
) || '_' || substr(replace(id::text, '-', ''), 1, 5)
where username is null;

-- Update new-user trigger to also initialize username & verify school domain if matching
create or replace function public.handle_new_community_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_name text;
  email_domain text;
  matched_school_id uuid;
  matched_school_name text;
  is_sg boolean := false;
begin
  base_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'ExamDNA student'
  );

  email_domain := lower(split_part(coalesce(new.email, ''), '@', 2));

  if email_domain <> '' then
    select s.id, s.name, (s.country_code = 'SG')
      into matched_school_id, matched_school_name, is_sg
    from public.schools as s
    where email_domain = any(s.verified_domains)
    limit 1;
  end if;

  insert into public.profiles (
    id,
    display_name,
    username,
    school_name,
    verified_school_id,
    region_code,
    region_verified
  )
  values (
    new.id,
    base_name,
    lower(regexp_replace(base_name, '[^a-zA-Z0-9]+', '', 'g')) || '_' || substr(replace(new.id::text, '-', ''), 1, 5),
    matched_school_name,
    matched_school_id,
    case when is_sg then 'SG' else null end,
    coalesce(is_sg, false)
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

-- 3. Anti-exploit duplicate file protection on marked_papers (preserves existing data)
alter table public.marked_papers
  add column if not exists content_hash text,
  add column if not exists xp_awarded integer;

create index if not exists marked_papers_user_hash_idx
  on public.marked_papers (user_id, content_hash)
  where content_hash is not null;

-- 4. Classrooms & Classroom Memberships
create table if not exists public.classrooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  module_code text check (module_code is null or char_length(trim(module_code)) <= 20),
  invite_code text not null unique,
  school_id uuid references public.schools (id) on delete set null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.classroom_members (
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'student' check (role in ('teacher', 'student')),
  joined_at timestamptz not null default now(),
  primary key (classroom_id, user_id)
);

create index if not exists classroom_members_user_idx
  on public.classroom_members (user_id, classroom_id);

create or replace function public.is_classroom_member(
  requested_classroom_id uuid,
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
    from public.classroom_members as cm
    where cm.classroom_id = requested_classroom_id
      and cm.user_id = requested_user_id
  ) and requested_user_id = auth.uid();
$$;

create or replace function public.create_classroom(
  requested_name text,
  requested_module_code text default null
)
returns table (classroom_id uuid, classroom_name text, module_code text, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  created_id uuid;
  created_name text;
  created_mod text;
  created_code text;
  user_school_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in before creating a classroom.';
  end if;
  if char_length(trim(coalesce(requested_name, ''))) not between 1 and 80 then
    raise exception 'Classroom names must be between 1 and 80 characters.';
  end if;

  select p.verified_school_id into user_school_id
  from public.profiles as p
  where p.id = current_user_id;

  insert into public.classrooms (name, module_code, invite_code, school_id, created_by)
  values (
    trim(requested_name),
    nullif(upper(trim(coalesce(requested_module_code, ''))), ''),
    'CLS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    user_school_id,
    current_user_id
  )
  returning classrooms.id, classrooms.name, classrooms.module_code, classrooms.invite_code
    into created_id, created_name, created_mod, created_code;

  insert into public.classroom_members (classroom_id, user_id, role)
  values (created_id, current_user_id, 'teacher');

  return query select created_id, created_name, created_mod, created_code;
end;
$$;

create or replace function public.join_classroom(requested_invite_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  matched_classroom_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in before joining a classroom.';
  end if;

  select c.id
    into matched_classroom_id
  from public.classrooms as c
  where upper(c.invite_code) = upper(trim(coalesce(requested_invite_code, '')))
  limit 1;

  if matched_classroom_id is null then
    raise exception 'That classroom code is not valid.';
  end if;

  insert into public.classroom_members (classroom_id, user_id, role)
  values (matched_classroom_id, current_user_id, 'student')
  on conflict (classroom_id, user_id) do nothing;

  return matched_classroom_id;
end;
$$;

-- 5. Achievements Table (ExamDNA-earned & External Academic/Extracurricular)
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('examdna', 'external')),
  achievement_key text,
  title text not null check (char_length(trim(title)) between 1 and 140),
  event_name text check (event_name is null or char_length(trim(event_name)) <= 140),
  description text not null default '' check (char_length(description) <= 600),
  awarding_org text not null check (char_length(trim(awarding_org)) between 1 and 120),
  year_awarded integer not null check (year_awarded between 1990 and 2100),
  category text not null default 'Academic' check (char_length(trim(category)) between 1 and 60),
  medal_tier text not null default 'other' check (medal_tier in ('gold', 'silver', 'bronze', 'other')),
  verification_status text not null default 'unverified'
    check (verification_status in ('verified', 'pending_review', 'unverified', 'rejected')),
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz,
  review_notes text,
  evidence_path text,
  evidence_name text,
  is_public boolean not null default false,
  is_pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists achievements_user_examdna_key_unique
  on public.achievements (user_id, achievement_key)
  where achievement_key is not null;

create index if not exists achievements_user_idx
  on public.achievements (user_id, is_pinned desc, year_awarded desc);

create index if not exists achievements_pending_review_idx
  on public.achievements (verification_status, created_at desc)
  where source = 'external' and verification_status in ('pending_review', 'unverified');

-- Integrity trigger: prevent self-verification, enforce max 3 pinned medals, reset verification on edit
create or replace function public.enforce_achievement_integrity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pinned_count integer;
begin
  -- Enforce max 3 pinned achievements per user
  if new.is_pinned = true then
    select count(*)
      into pinned_count
    from public.achievements as a
    where a.user_id = new.user_id
      and a.is_pinned = true
      and a.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid);

    if pinned_count >= 3 then
      raise exception 'You can pin up to 3 featured medals at a time.';
    end if;
  end if;

  -- External achievements can never be self-verified
  if new.source = 'external' and new.verification_status = 'verified' then
    if new.verified_by is null or new.verified_by = new.user_id then
      raise exception 'Users cannot verify their own external achievements.';
    end if;
  end if;

  -- On user-initiated update of external achievement details, reset verification status
  if tg_op = 'UPDATE' and new.source = 'external' and auth.uid() = new.user_id then
    if (
      new.title is distinct from old.title
      or new.event_name is distinct from old.event_name
      or new.awarding_org is distinct from old.awarding_org
      or new.year_awarded is distinct from old.year_awarded
      or new.medal_tier is distinct from old.medal_tier
      or new.description is distinct from old.description
      or new.evidence_path is distinct from old.evidence_path
    ) then
      new.verification_status := case
        when new.evidence_path is not null then 'pending_review'
        else 'unverified'
      end;
      new.verified_by := null;
      new.verified_at := null;
      new.review_notes := null;
    else
      -- Owner cannot tamper with verification fields
      new.verification_status := old.verification_status;
      new.verified_by := old.verified_by;
      new.verified_at := old.verified_at;
      new.review_notes := old.review_notes;
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_enforce_achievement_integrity on public.achievements;
create trigger trg_enforce_achievement_integrity
  before insert or update on public.achievements
  for each row execute procedure public.enforce_achievement_integrity();

-- 6. Reviewer Workflow RPC (only teacher/admin, cannot verify own award)
create or replace function public.review_external_achievement(
  target_achievement_id uuid,
  decision text,
  notes text default null
)
returns public.achievements
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewer_id uuid := auth.uid();
  reviewer_role text;
  target_row public.achievements%rowtype;
begin
  if reviewer_id is null then
    raise exception 'Authentication required.';
  end if;

  select p.role into reviewer_role
  from public.profiles as p
  where p.id = reviewer_id;

  if reviewer_role not in ('teacher', 'admin') then
    raise exception 'Only authorised teachers or administrators can review external achievements.';
  end if;

  if decision not in ('verified', 'rejected', 'pending_review') then
    raise exception 'Invalid review decision.';
  end if;

  select * into target_row
  from public.achievements
  where id = target_achievement_id;

  if not found then
    raise exception 'Achievement not found.';
  end if;

  if target_row.source <> 'external' then
    raise exception 'Only external achievements can be manually reviewed.';
  end if;

  if target_row.user_id = reviewer_id then
    raise exception 'Reviewers cannot verify their own external achievements.';
  end if;

  update public.achievements
  set
    verification_status = decision,
    verified_by = case when decision = 'verified' then reviewer_id else null end,
    verified_at = case when decision = 'verified' then now() else null end,
    review_notes = nullif(trim(coalesce(notes, '')), '')
  where id = target_achievement_id
  returning * into target_row;

  return target_row;
end;
$$;

-- 7. Server-side Profile Update & School Verification RPCs
create or replace function public.update_my_profile(
  next_display_name text default null,
  next_username text default null,
  next_bio text default null,
  next_avatar_url text default null,
  next_school_name text default null,
  next_leaderboard_opt_in boolean default null,
  next_profile_public boolean default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  updated_profile public.profiles%rowtype;
  cleaned_username text;
begin
  if current_user_id is null then
    raise exception 'Authentication required.';
  end if;

  if next_username is not null then
    cleaned_username := lower(trim(next_username));
    if cleaned_username !~ '^[a-z0-9_]{3,24}$' then
      raise exception 'Username must be 3–24 characters using lowercase letters, numbers, or underscores.';
    end if;
  end if;

  insert into public.profiles (id, display_name)
  values (
    current_user_id,
    coalesce(nullif(trim(next_display_name), ''), 'Rankwise student')
  )
  on conflict (id) do nothing;

  update public.profiles
  set
    display_name = coalesce(nullif(trim(next_display_name), ''), display_name),
    username = coalesce(cleaned_username, username),
    bio = coalesce(left(trim(next_bio), 240), bio),
    avatar_url = case
      when next_avatar_url is null then avatar_url
      when trim(next_avatar_url) = '' then null
      else left(trim(next_avatar_url), 500)
    end,
    school_name = case
      when next_school_name is null then school_name
      else nullif(left(trim(next_school_name), 120), '')
    end,
    leaderboard_opt_in = coalesce(next_leaderboard_opt_in, leaderboard_opt_in),
    profile_public = coalesce(next_profile_public, profile_public)
  where id = current_user_id
  returning * into updated_profile;

  return updated_profile;
end;
$$;

create or replace function public.verify_my_school_by_email()
returns table (verified boolean, school_name text, region_verified boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  user_email text;
  email_domain text;
  matched_school public.schools%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication required.';
  end if;

  select u.email into user_email
  from auth.users as u
  where u.id = current_user_id;

  email_domain := lower(split_part(coalesce(user_email, ''), '@', 2));

  select s.* into matched_school
  from public.schools as s
  where email_domain = any(s.verified_domains)
  limit 1;

  if not found then
    return query select false, null::text, false;
    return;
  end if;

  update public.profiles
  set
    verified_school_id = matched_school.id,
    school_name = matched_school.name,
    region_code = matched_school.country_code,
    region_verified = (matched_school.country_code = 'SG')
  where id = current_user_id;

  return query select true, matched_school.name, (matched_school.country_code = 'SG');
end;
$$;

-- 8. Sync ExamDNA-Earned Achievements (Server-side from marked_papers)
create or replace function public.sync_examdna_achievements()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  paper_count integer := 0;
  total_xp integer := 0;
  max_score integer := 0;
  current_year integer := extract(year from now())::integer;
  awarded_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required.';
  end if;

  select
    count(*)::integer,
    coalesce(sum(coalesce(mp.xp_awarded, (mp.paper ->> 'xpEarned')::integer, 0)), 0)::integer,
    coalesce(max((mp.paper ->> 'score')::integer), 0)::integer
  into paper_count, total_xp, max_score
  from public.marked_papers as mp
  where mp.user_id = current_user_id;

  if paper_count >= 1 then
    insert into public.achievements (
      user_id, source, achievement_key, title, event_name, description,
      awarding_org, year_awarded, category, medal_tier,
      verification_status, is_public
    )
    values (
      current_user_id, 'examdna', 'first_script',
      'First Script Marked', 'ExamDNA Practice Studio',
      'Completed your first AI-marked practice paper and unlocked Mistake DNA diagnostics.',
      'ExamDNA', current_year, 'ExamDNA Milestone', 'bronze',
      'verified', true
    )
    on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
    awarded_count := awarded_count + 1;
  end if;

  if paper_count >= 5 then
    insert into public.achievements (
      user_id, source, achievement_key, title, event_name, description,
      awarding_org, year_awarded, category, medal_tier,
      verification_status, is_public
    )
    values (
      current_user_id, 'examdna', 'consistent_scholar_5',
      'Consistent Scholar', 'ExamDNA Weekly Practice',
      'Completed 5 marked practice scripts across your modules.',
      'ExamDNA', current_year, 'ExamDNA Milestone', 'silver',
      'verified', true
    )
    on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
    awarded_count := awarded_count + 1;
  end if;

  if max_score >= 90 then
    insert into public.achievements (
      user_id, source, achievement_key, title, event_name, description,
      awarding_org, year_awarded, category, medal_tier,
      verification_status, is_public
    )
    values (
      current_user_id, 'examdna', 'distinction_90',
      'Distinction Performer', 'ExamDNA Academic Excellence',
      'Achieved a verified paper score of 90/100 or higher.',
      'ExamDNA', current_year, 'ExamDNA Milestone', 'gold',
      'verified', true
    )
    on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
    awarded_count := awarded_count + 1;
  end if;

  if total_xp >= 500 then
    insert into public.achievements (
      user_id, source, achievement_key, title, event_name, description,
      awarding_org, year_awarded, category, medal_tier,
      verification_status, is_public
    )
    values (
      current_user_id, 'examdna', 'xp_milestone_500',
      '500 XP Trailblazer', 'ExamDNA XP Progression',
      'Accumulated 500+ verified XP from marked practice scripts.',
      'ExamDNA', current_year, 'ExamDNA Milestone', 'silver',
      'verified', true
    )
    on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
    awarded_count := awarded_count + 1;
  end if;

  if total_xp >= 1500 then
    insert into public.achievements (
      user_id, source, achievement_key, title, event_name, description,
      awarding_org, year_awarded, category, medal_tier,
      verification_status, is_public
    )
    values (
      current_user_id, 'examdna', 'xp_milestone_1500',
      '1,500 XP Grandmaster', 'ExamDNA XP Progression',
      'Accumulated 1,500+ verified XP from consistent practice.',
      'ExamDNA', current_year, 'ExamDNA Milestone', 'gold',
      'verified', true
    )
    on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
    awarded_count := awarded_count + 1;
  end if;

  -- Automatic Leaderboard Podium Medals (only when user has earned XP > 0)
  if total_xp > 0 then
    -- 1. Singapore Leaderboard Medal
    declare
      sg_board jsonb;
      sg_rank integer;
      sg_tier text;
      sg_title text;
      sg_key text;
    begin
      sg_board := public.get_leaderboard('singapore', 'all_time', null, 1, 10);
      sg_rank := (sg_board -> 'currentUserRank' ->> 'rank')::integer;
      if sg_rank is not null and sg_rank <= 10 then
        sg_tier := case
          when sg_rank = 1 then 'gold'
          when sg_rank = 2 then 'silver'
          when sg_rank = 3 then 'bronze'
          else 'other'
        end;
        sg_title := case
          when sg_rank = 1 then 'Singapore Leaderboard #1'
          when sg_rank = 2 then 'Singapore Leaderboard #2'
          when sg_rank = 3 then 'Singapore Leaderboard #3'
          else 'Singapore Leaderboard Top 10'
        end;
        sg_key := 'leaderboard_sg_' || case when sg_rank <= 3 then 'rank_' || sg_rank else 'top10' end;

        insert into public.achievements (
          user_id, source, achievement_key, title, event_name, description,
          awarding_org, year_awarded, category, medal_tier,
          verification_status, is_public
        )
        values (
          current_user_id, 'examdna', sg_key,
          sg_title, 'ExamDNA Singapore Rankings',
          'Automatically awarded for reaching #' || sg_rank || ' on the ExamDNA Singapore Leaderboard.',
          'ExamDNA', current_year, 'Leaderboard Honour', sg_tier,
          'verified', true
        )
        on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
        awarded_count := awarded_count + 1;
      end if;
    exception when others then
      null;
    end;

    -- 2. Verified School Leaderboard Medal
    declare
      sch_board jsonb;
      sch_rank integer;
      sch_name text;
      sch_tier text;
      sch_key text;
    begin
      sch_board := public.get_leaderboard('school', 'all_time', null, 1, 10);
      sch_rank := (sch_board -> 'currentUserRank' ->> 'rank')::integer;
      sch_name := coalesce(sch_board ->> 'schoolName', 'Verified School');
      if sch_rank is not null and sch_rank <= 3 then
        sch_tier := case when sch_rank = 1 then 'gold' when sch_rank = 2 then 'silver' else 'bronze' end;
        sch_key := 'leaderboard_school_rank_' || sch_rank;

        insert into public.achievements (
          user_id, source, achievement_key, title, event_name, description,
          awarding_org, year_awarded, category, medal_tier,
          verification_status, is_public
        )
        values (
          current_user_id, 'examdna', sch_key,
          'School Leaderboard #' || sch_rank, sch_name || ' Rankings',
          'Automatically awarded for placing #' || sch_rank || ' among verified ' || sch_name || ' students on ExamDNA.',
          'ExamDNA', current_year, 'Leaderboard Honour', sch_tier,
          'verified', true
        )
        on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
        awarded_count := awarded_count + 1;
      end if;
    exception when others then
      null;
    end;

    -- 3. Friends Leaderboard Medal
    declare
      fr_board jsonb;
      fr_rank integer;
      fr_total integer;
      fr_tier text;
      fr_key text;
    begin
      fr_board := public.get_leaderboard('friends', 'all_time', null, 1, 10);
      fr_rank := (fr_board -> 'currentUserRank' ->> 'rank')::integer;
      fr_total := coalesce((fr_board ->> 'totalCount')::integer, 0);
      if fr_rank is not null and fr_rank <= 3 and fr_total >= 2 then
        fr_tier := case when fr_rank = 1 then 'gold' when fr_rank = 2 then 'silver' else 'bronze' end;
        fr_key := 'leaderboard_friends_rank_' || fr_rank;

        insert into public.achievements (
          user_id, source, achievement_key, title, event_name, description,
          awarding_org, year_awarded, category, medal_tier,
          verification_status, is_public
        )
        values (
          current_user_id, 'examdna', fr_key,
          'Friends Leaderboard #' || fr_rank, 'ExamDNA Friends Rankings',
          'Automatically awarded for placing #' || fr_rank || ' among your accepted ExamDNA study friends.',
          'ExamDNA', current_year, 'Leaderboard Honour', fr_tier,
          'verified', true
        )
        on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
        awarded_count := awarded_count + 1;
      end if;
    exception when others then
      null;
    end;

    -- 4. Classroom Leaderboard Medal (checks each joined classroom)
    declare
      cls_rec record;
      cls_board jsonb;
      cls_rank integer;
      cls_tier text;
      cls_key text;
    begin
      for cls_rec in
        select c.id, c.name
        from public.classrooms c
        join public.classroom_members cm on cm.classroom_id = c.id
        where cm.user_id = current_user_id
      loop
        cls_board := public.get_leaderboard('classroom', 'all_time', cls_rec.id, 1, 10);
        cls_rank := (cls_board -> 'currentUserRank' ->> 'rank')::integer;
        if cls_rank is not null and cls_rank <= 3 then
          cls_tier := case when cls_rank = 1 then 'gold' when cls_rank = 2 then 'silver' else 'bronze' end;
          cls_key := 'leaderboard_cls_' || substr(replace(cls_rec.id::text, '-', ''), 1, 8) || '_rank_' || cls_rank;

          insert into public.achievements (
            user_id, source, achievement_key, title, event_name, description,
            awarding_org, year_awarded, category, medal_tier,
            verification_status, is_public
          )
          values (
            current_user_id, 'examdna', cls_key,
            'Classroom #' || cls_rank || ' — ' || cls_rec.name,
            cls_rec.name || ' Leaderboard',
            'Automatically awarded for placing #' || cls_rank || ' in ' || cls_rec.name || '.',
            'ExamDNA', current_year, 'Leaderboard Honour', cls_tier,
            'verified', true
          )
          on conflict (user_id, achievement_key) where achievement_key is not null do nothing;
          awarded_count := awarded_count + 1;
        end if;
      end loop;
    exception when others then
      null;
    end;
  end if;

  return awarded_count;
end;
$$;

-- 9. Friend Request By User ID (for Public Profiles, without exposing emails)
create or replace function public.send_friend_request_by_id(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  existing_request public.friend_requests%rowtype;
begin
  if current_user_id is null then
    raise exception 'Sign in before sending friend requests.';
  end if;
  if target_user_id is null or target_user_id = current_user_id then
    raise exception 'You cannot send a friend request to yourself.';
  end if;

  if not exists (select 1 from public.profiles where id = target_user_id) then
    raise exception 'That student profile could not be found.';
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

-- 10. Server-side Multi-Scope Leaderboard RPC (Classroom, School, Friends, Singapore)
create or replace function public.get_leaderboard(
  scope text,
  period text default 'week',
  target_classroom_id uuid default null,
  page_num integer default 1,
  page_size integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  caller_profile public.profiles%rowtype;
  period_start timestamptz;
  safe_page integer := greatest(1, coalesce(page_num, 1));
  safe_size integer := least(50, greatest(5, coalesce(page_size, 20)));
  offset_rows integer := (safe_page - 1) * safe_size;
  total_count integer := 0;
  entries_json jsonb := '[]'::jsonb;
  caller_rank_json jsonb := null;
  school_display text := null;
  classroom_display text := null;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;

  if scope not in ('classroom', 'school', 'friends', 'singapore') then
    raise exception 'Invalid leaderboard scope.';
  end if;

  if period = 'week' then
    period_start := date_trunc('week', now());
  elsif period = 'month' then
    period_start := date_trunc('month', now());
  else
    period_start := null;
  end if;

  select * into caller_profile
  from public.profiles
  where id = caller_id;

  -- Scope-specific eligibility checks
  if scope = 'classroom' then
    if target_classroom_id is null then
      return jsonb_build_object(
        'scope', scope, 'period', period, 'entries', '[]'::jsonb,
        'totalCount', 0, 'page', safe_page, 'pageSize', safe_size,
        'emptyReason', 'Select or join a classroom to view Classroom Rankings.'
      );
    end if;

    if not exists (
      select 1 from public.classroom_members cm
      where cm.classroom_id = target_classroom_id and cm.user_id = caller_id
    ) then
      raise exception 'You must belong to this classroom to view its leaderboard.';
    end if;

    select c.name into classroom_display
    from public.classrooms c where c.id = target_classroom_id;
  end if;

  if scope = 'school' then
    if caller_profile.verified_school_id is null then
      return jsonb_build_object(
        'scope', scope, 'period', period, 'entries', '[]'::jsonb,
        'totalCount', 0, 'page', safe_page, 'pageSize', safe_size,
        'emptyReason', 'Verify your institutional email on your profile to unlock School Rankings. Self-entered school names do not grant verified membership.'
      );
    end if;

    select s.name into school_display
    from public.schools s where s.id = caller_profile.verified_school_id;
  end if;

  with eligible_users as (
    select p.id, p.display_name, p.username, p.avatar_url, p.verified_school_id
    from public.profiles p
    where (
      (scope = 'classroom' and exists (
        select 1 from public.classroom_members cm
        where cm.classroom_id = target_classroom_id and cm.user_id = p.id
      ))
      or
      (scope = 'school'
        and p.verified_school_id = caller_profile.verified_school_id
        and p.leaderboard_opt_in = true)
      or
      (scope = 'friends'
        and p.leaderboard_opt_in = true
        and (
          p.id = caller_id
          or exists (
            select 1 from public.friend_requests fr
            where fr.status = 'accepted'
              and (
                (fr.sender_id = caller_id and fr.recipient_id = p.id)
                or (fr.recipient_id = caller_id and fr.sender_id = p.id)
              )
          )
        ))
      or
      (scope = 'singapore'
        and p.leaderboard_opt_in = true
        and p.region_code = 'SG'
        and p.region_verified = true)
    )
  ),
  xp_totals as (
    select
      eu.id as user_id,
      eu.display_name,
      eu.username,
      eu.avatar_url,
      s.short_name as school_short_name,
      coalesce(sum(
        case
          when period_start is null or mp.created_at >= period_start
            then coalesce(mp.xp_awarded, (mp.paper ->> 'xpEarned')::integer, 0)
          else 0
        end
      ), 0)::integer as total_xp
    from eligible_users eu
    left join public.schools s on s.id = eu.verified_school_id
    left join public.marked_papers mp on mp.user_id = eu.id
    group by eu.id, eu.display_name, eu.username, eu.avatar_url, s.short_name
  ),
  ranked as (
    select
      xt.*,
      dense_rank() over (order by xt.total_xp desc, xt.display_name asc) as rank_pos,
      row_number() over (order by xt.total_xp desc, xt.display_name asc) as row_num,
      (
        select coalesce(jsonb_agg(badge_row), '[]'::jsonb)
        from (
          select a.id, a.title, a.medal_tier, a.year_awarded
          from public.achievements a
          where a.user_id = xt.user_id
            and a.is_public = true
            and a.verification_status = 'verified'
          order by a.is_pinned desc, a.year_awarded desc
          limit 2
        ) badge_row
      ) as verified_badges
    from xp_totals xt
  )
  select
    (select count(*)::integer from ranked),
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'userId', r.user_id,
          'displayName', r.display_name,
          'username', r.username,
          'avatarUrl', r.avatar_url,
          'schoolShortName', r.school_short_name,
          'totalXp', r.total_xp,
          'rank', r.rank_pos,
          'isCurrentUser', (r.user_id = caller_id),
          'verifiedBadges', r.verified_badges
        )
        order by r.row_num asc
      )
      from (
        select * from ranked
        order by row_num asc
        limit safe_size offset offset_rows
      ) r
    ), '[]'::jsonb),
    (
      select jsonb_build_object(
        'userId', r.user_id,
        'displayName', r.display_name,
        'username', r.username,
        'totalXp', r.total_xp,
        'rank', r.rank_pos
      )
      from ranked r
      where r.user_id = caller_id
      limit 1
    )
  into total_count, entries_json, caller_rank_json;

  return jsonb_build_object(
    'scope', scope,
    'period', period,
    'classroomName', classroom_display,
    'schoolName', school_display,
    'entries', entries_json,
    'totalCount', total_count,
    'page', safe_page,
    'pageSize', safe_size,
    'currentUserRank', caller_rank_json
  );
end;
$$;

-- 11. Public Profile RPC (Strictly hides grades, exam attempts, Mistake DNA, private achievements, and evidence paths)
create or replace function public.get_public_profile(target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  target_profile public.profiles%rowtype;
  school_name_verified text;
  total_xp_val integer := 0;
  friendship_state text := 'none';
  achievements_json jsonb := '[]'::jsonb;
begin
  if caller_id is null then
    raise exception 'Authentication required.';
  end if;

  select * into target_profile
  from public.profiles
  where id = target_user_id;

  if not found then
    return null;
  end if;

  if target_user_id <> caller_id and not target_profile.profile_public then
    return jsonb_build_object(
      'userId', target_profile.id,
      'displayName', target_profile.display_name,
      'username', target_profile.username,
      'isPrivate', true
    );
  end if;

  if target_profile.verified_school_id is not null then
    select s.name into school_name_verified
    from public.schools s where s.id = target_profile.verified_school_id;
  end if;

  select coalesce(sum(coalesce(mp.xp_awarded, (mp.paper ->> 'xpEarned')::integer, 0)), 0)::integer
    into total_xp_val
  from public.marked_papers mp
  where mp.user_id = target_user_id;

  if target_user_id = caller_id then
    friendship_state := 'self';
  else
    select
      case
        when fr.status = 'accepted' then 'friends'
        when fr.status = 'pending' and fr.sender_id = caller_id then 'pending_sent'
        when fr.status = 'pending' and fr.recipient_id = caller_id then 'pending_received'
        else 'none'
      end
    into friendship_state
    from public.friend_requests fr
    where (fr.sender_id = caller_id and fr.recipient_id = target_user_id)
       or (fr.sender_id = target_user_id and fr.recipient_id = caller_id)
    order by fr.created_at desc
    limit 1;

    friendship_state := coalesce(friendship_state, 'none');
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', a.id,
      'userId', a.user_id,
      'source', a.source,
      'title', a.title,
      'eventName', a.event_name,
      'description', a.description,
      'awardingOrg', a.awarding_org,
      'yearAwarded', a.year_awarded,
      'category', a.category,
      'medalTier', a.medal_tier,
      'verificationStatus', a.verification_status,
      'hasEvidence', (a.evidence_path is not null),
      'isPublic', a.is_public,
      'isPinned', a.is_pinned,
      'createdAt', a.created_at
    )
    order by a.is_pinned desc, a.year_awarded desc, a.created_at desc
  ), '[]'::jsonb)
  into achievements_json
  from public.achievements a
  where a.user_id = target_user_id
    and (a.user_id = caller_id or a.is_public = true);

  return jsonb_build_object(
    'userId', target_profile.id,
    'displayName', target_profile.display_name,
    'username', target_profile.username,
    'avatarUrl', target_profile.avatar_url,
    'bio', target_profile.bio,
    'schoolName', target_profile.school_name,
    'verifiedSchoolName', school_name_verified,
    'regionCode', target_profile.region_code,
    'regionVerified', target_profile.region_verified,
    'totalXp', total_xp_val,
    'friendshipStatus', friendship_state,
    'achievements', achievements_json,
    'isPrivate', false
  );
end;
$$;

-- 12. Row Level Security for new tables
alter table public.schools enable row level security;
alter table public.classrooms enable row level security;
alter table public.classroom_members enable row level security;
alter table public.achievements enable row level security;

drop policy if exists "Schools readable by authenticated users" on public.schools;
create policy "Schools readable by authenticated users"
  on public.schools for select to authenticated
  using (true);

drop policy if exists "Classrooms visible to members" on public.classrooms;
create policy "Classrooms visible to members"
  on public.classrooms for select to authenticated
  using (public.is_classroom_member(id, auth.uid()));

drop policy if exists "Classroom memberships visible to members" on public.classroom_members;
create policy "Classroom memberships visible to members"
  on public.classroom_members for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_classroom_member(classroom_id, auth.uid())
  );

drop policy if exists "Users can view own and public achievements" on public.achievements;
create policy "Users can view own and public achievements"
  on public.achievements for select to authenticated
  using (
    user_id = auth.uid()
    or is_public = true
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('teacher', 'admin')
    )
  );

drop policy if exists "Users can insert own external unverified achievements" on public.achievements;
create policy "Users can insert own external unverified achievements"
  on public.achievements for insert to authenticated
  with check (
    user_id = auth.uid()
    and source = 'external'
    and verification_status in ('unverified', 'pending_review')
    and verified_by is null
    and verified_at is null
  );

drop policy if exists "Users can update own achievements" on public.achievements;
create policy "Users can update own achievements"
  on public.achievements for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete own external achievements" on public.achievements;
create policy "Users can delete own external achievements"
  on public.achievements for delete to authenticated
  using (user_id = auth.uid() and source = 'external');

-- 13. Grants
grant select on public.schools, public.classrooms, public.classroom_members, public.achievements to authenticated;
grant insert, update, delete on public.achievements to authenticated;

revoke all on function public.is_classroom_member(uuid, uuid) from public;
revoke all on function public.create_classroom(text, text) from public;
revoke all on function public.join_classroom(text) from public;
revoke all on function public.review_external_achievement(uuid, text, text) from public;
revoke all on function public.update_my_profile(text, text, text, text, text, boolean, boolean) from public;
revoke all on function public.verify_my_school_by_email() from public;
revoke all on function public.sync_examdna_achievements() from public;
revoke all on function public.send_friend_request_by_id(uuid) from public;
revoke all on function public.get_leaderboard(text, text, uuid, integer, integer) from public;
revoke all on function public.get_public_profile(uuid) from public;

grant execute on function public.is_classroom_member(uuid, uuid) to authenticated;
grant execute on function public.create_classroom(text, text) to authenticated;
grant execute on function public.join_classroom(text) to authenticated;
grant execute on function public.review_external_achievement(uuid, text, text) to authenticated;
grant execute on function public.update_my_profile(text, text, text, text, text, boolean, boolean) to authenticated;
grant execute on function public.verify_my_school_by_email() to authenticated;
grant execute on function public.sync_examdna_achievements() to authenticated;
grant execute on function public.send_friend_request_by_id(uuid) to authenticated;
grant execute on function public.get_leaderboard(text, text, uuid, integer, integer) to authenticated;
grant execute on function public.get_public_profile(uuid) to authenticated;

-- 14. Storage Buckets (Private Evidence + Profile Avatars)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'achievement-evidence',
  'achievement-evidence',
  false,
  5242880,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Users upload achievement evidence to own folder" on storage.objects;
create policy "Users upload achievement evidence to own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'achievement-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Owners and reviewers can view achievement evidence" on storage.objects;
create policy "Owners and reviewers can view achievement evidence"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'achievement-evidence'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role in ('teacher', 'admin')
      )
    )
  );

drop policy if exists "Users delete own achievement evidence" on storage.objects;
create policy "Users delete own achievement evidence"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'achievement-evidence'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-avatars',
  'profile-avatars',
  true,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = 2097152,
    allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists "Users upload own avatar" on storage.objects;
create policy "Users upload own avatar"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update own avatar" on storage.objects;
create policy "Users update own avatar"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete own avatar" on storage.objects;
create policy "Users delete own avatar"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Reload PostgREST schema cache so RPCs and new columns are immediately available
notify pgrst, 'reload schema';
