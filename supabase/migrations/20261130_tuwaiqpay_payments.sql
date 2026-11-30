-- Tuwaiq Pay: online payment for shop orders.
-- Each order gets a private pay_token (sent back to the buyer's browser only) used to start payment and check its status.
alter table public.orders
  add column if not exists pay_token uuid not null default gen_random_uuid(),
  add column if not exists bill_id bigint,
  add column if not exists transaction_id text,
  add column if not exists payment_link text,
  add column if not exists paid_amount numeric(10,2),
  add column if not exists paid_at timestamptz;
create unique index if not exists orders_pay_token_key on public.orders (pay_token);
create unique index if not exists orders_transaction_id_key on public.orders (transaction_id) where transaction_id is not null;

-- Every webhook call is logged for audit and troubleshooting (written by the server, read by admins).
create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  provider text not null default 'tuwaiqpay',
  transaction_id text,
  order_id bigint,
  result text not null,
  payload jsonb
);
alter table public.payment_events enable row level security;
drop policy if exists "payment_events: admins read" on public.payment_events;
create policy "payment_events: admins read" on public.payment_events for select to authenticated using ((select public.is_admin()));

-- place_order now also returns the order's pay_token so the browser can start payment.
create or replace function public.place_order(p_items jsonb, p_customer jsonb, p_address jsonb, p_delivery text, p_payment text, p_gift_wrap boolean default false, p_lang text default 'ar')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb := '[]'::jsonb; v_subtotal numeric := 0; v_shipping numeric; v_wrap numeric; v_id bigint; v_token uuid;
  r record;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 30 then raise exception 'invalid items'; end if;
  for r in
    select p.slug, p.name_en, p.name_ar, p.price, (i->>'qty')::int as qty
    from jsonb_array_elements(p_items) i
    join public.products p on p.slug = i->>'slug' and p.published and not p.sold_out
  loop
    if r.qty is null or r.qty < 1 or r.qty > 20 then raise exception 'invalid quantity'; end if;
    v_items := v_items || jsonb_build_object('slug', r.slug, 'name_en', r.name_en, 'name_ar', r.name_ar, 'price', r.price, 'qty', r.qty);
    v_subtotal := v_subtotal + r.price * r.qty;
  end loop;
  if jsonb_array_length(v_items) <> jsonb_array_length(p_items) then raise exception 'unavailable item'; end if;
  if p_delivery not in ('standard', 'express', 'pickup') then raise exception 'invalid delivery'; end if;
  v_shipping := case p_delivery when 'standard' then (case when v_subtotal >= 500 then 0 else 25 end) when 'express' then 45 else 0 end;
  v_wrap := case when coalesce(p_gift_wrap, false) then 15 else 0 end;
  if coalesce(btrim(p_customer->>'first_name'), '') = '' or coalesce(btrim(p_customer->>'phone'), '') = '' or coalesce(btrim(p_customer->>'email'), '') = '' then raise exception 'missing customer details'; end if;
  if coalesce(btrim(p_address->>'street'), '') = '' or coalesce(btrim(p_address->>'city'), '') = '' then raise exception 'missing address'; end if;
  insert into public.orders (customer, address, items, delivery, payment, gift_wrap, subtotal, shipping, gift_wrap_fee, total, lang)
  values (
    jsonb_build_object('first_name', left(p_customer->>'first_name', 80), 'last_name', left(p_customer->>'last_name', 80), 'email', left(p_customer->>'email', 160), 'phone', left(p_customer->>'phone', 30)),
    jsonb_build_object('street', left(p_address->>'street', 200), 'district', left(p_address->>'district', 120), 'city', left(p_address->>'city', 80), 'postal_code', left(p_address->>'postal_code', 12), 'national_address', left(p_address->>'national_address', 12)),
    v_items, p_delivery, left(coalesce(p_payment, 'card'), 20), coalesce(p_gift_wrap, false), v_subtotal, v_shipping, v_wrap, v_subtotal + v_shipping + v_wrap,
    case when p_lang = 'en' then 'en' else 'ar' end)
  returning id, pay_token into v_id, v_token;
  return jsonb_build_object('id', v_id, 'total', v_subtotal + v_shipping + v_wrap, 'token', v_token);
end; $$;

-- A buyer can see only the payment status of their own order, by its pay_token.
create or replace function public.order_payment_status(p_token uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'status', o.status, 'total', o.total, 'paid', o.paid_at is not null)
  from public.orders o where o.pay_token = p_token;
$$;
revoke all on function public.order_payment_status(uuid) from public;
grant execute on function public.order_payment_status(uuid) to anon, authenticated;
