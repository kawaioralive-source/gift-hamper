-- Keep wishlists and carts free of references when an admin removes a product.
-- Order items remain immutable snapshots and are intentionally preserved.
create index if not exists wishlists_product_id_idx
  on public.wishlists (product_id);

create index if not exists cart_items_product_id_idx
  on public.cart_items (product_id);

alter table public.custom_hampers
  add column if not exists session_id character varying;

create index if not exists custom_hampers_session_id_idx
  on public.custom_hampers (session_id);

alter table public.addresses
  add column if not exists name character varying(100),
  add column if not exists phone character varying(32),
  add column if not exists type character varying(16) not null default 'both',
  add column if not exists landmark character varying(100),
  add column if not exists delivery_instructions character varying(500);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wishlists_product_id_fkey'
      and conrelid = 'public.wishlists'::regclass
  ) then
    alter table public.wishlists
      add constraint wishlists_product_id_fkey
      foreign key (product_id)
      references public.products (id)
      on delete cascade;
  end if;
end
$$;
