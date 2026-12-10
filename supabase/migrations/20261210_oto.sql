-- OTO shipping: paid orders are created in the studio's OTO account; the result is kept on the order.
alter table public.orders
  add column if not exists oto_order_id text,
  add column if not exists oto_synced_at timestamptz,
  add column if not exists oto_error text;
