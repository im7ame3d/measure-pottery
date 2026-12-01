-- Free delivery on every order: place_order no longer charges a delivery fee (mirrors lib/shipping.ts).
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
  v_shipping := 0; -- delivery is free on every order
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
