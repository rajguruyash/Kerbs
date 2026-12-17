-- Accounts (email + password) and order columns the owner can browse in the Supabase table editor.
-- Run this in the Supabase SQL editor after 0001_init.sql. It is safe to run twice.

create table if not exists users (
  id          text primary key,
  email       text not null,                -- stored lower-case
  data        jsonb not null,               -- name, phone and the salted PBKDF2 password hash. Never the password.
  created_at  timestamptz not null default now()
);
create unique index if not exists users_email_key on users (email);
alter table users enable row level security;   -- no policies: only the Worker's service-role key can read it

-- An order is still stored whole in `data`. These columns copy the parts people filter on.
alter table orders add column if not exists user_id        text;
alter table orders add column if not exists customer_email text;
alter table orders add column if not exists status         text;
alter table orders add column if not exists total          numeric;
create index if not exists orders_user_idx  on orders (user_id, updated_at desc);
create index if not exists orders_email_idx on orders (customer_email);

-- Existing rows (the demo orders) get their columns from the JSON.
update orders set
  customer_email = coalesce(customer_email, lower(data #>> '{customer,email}')),
  status         = coalesce(status, data ->> 'status'),
  total          = coalesce(total, (data ->> 'total')::numeric)
where customer_email is null or status is null or total is null;
