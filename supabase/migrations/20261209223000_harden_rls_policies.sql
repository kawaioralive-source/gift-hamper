-- Harden Row Level Security (RLS) across all public tables and storage objects.
-- Uses a non-exposed private schema helper (wrapped in SELECT for InitPlan caching)
-- so Next.js server routes authenticate via HMAC-derived server header even when
-- PostgREST connects with a publishable key, while blocking all external/anonymous
-- access to private tables and all public writes.

BEGIN;

-- 1. Private helper schema (not exposed by PostgREST)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO anon, authenticated;

CREATE TABLE IF NOT EXISTS private.app_auth (
  key TEXT PRIMARY KEY,
  proof_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE private.app_auth ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.app_auth FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.is_trusted_server()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (
      SELECT encode(
        sha256(
          convert_to(
            COALESCE(
              (NULLIF(current_setting('request.headers', true), '')::jsonb ->> 'x-kawaiora-server-auth'),
              ''
            ),
            'UTF8'
          )
        ),
        'hex'
      ) = proof_hash
      FROM private.app_auth
      WHERE key = 'server_bridge_v1'
      LIMIT 1
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION private.is_trusted_server() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_trusted_server() TO anon, authenticated;

-- 2. Drop every existing permissive policy in public schema
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, pol.tablename);
  END LOOP;
END $$;

-- 3. Ensure RLS is enabled on all public tables
ALTER TABLE IF EXISTS public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.brand_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.brand_config_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.cancellation_ticket_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.cancellation_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.corporate_inquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.custom_hampers ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.custom_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.delivery_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.gift_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.homepage_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.homepage_config_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.mobile_otp_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.system_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.wishlists ENABLE ROW LEVEL SECURITY;

-- 4. Private / sensitive tables: trusted server only (zero external anon/authenticated access)
CREATE POLICY "server_only_access" ON public.addresses FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.brand_config_history FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.cancellation_ticket_history FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.cancellation_tickets FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.cart_items FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.carts FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.corporate_inquiries FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.coupons FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.custom_hampers FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.discounts FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.gift_cards FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.homepage_config_history FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.mobile_otp_audit FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.order_items FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.orders FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.payments FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.profiles FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.system_config FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.users FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.wishlist_items FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_only_access" ON public.wishlists FOR ALL TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));

-- 5. Public catalog & published storefront config (public read of active/published items; server-only writes)
CREATE POLICY "public_read_products" ON public.products FOR SELECT TO anon, authenticated USING (is_active = true OR (SELECT private.is_trusted_server()));
CREATE POLICY "server_write_products" ON public.products FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_products" ON public.products FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_products" ON public.products FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

CREATE POLICY "public_read_brand_config" ON public.brand_config FOR SELECT TO anon, authenticated USING (is_active = true OR (SELECT private.is_trusted_server()));
CREATE POLICY "server_write_brand_config" ON public.brand_config FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_brand_config" ON public.brand_config FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_brand_config" ON public.brand_config FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

CREATE POLICY "public_read_homepage_config" ON public.homepage_config FOR SELECT TO anon, authenticated USING (status = 'published' OR (SELECT private.is_trusted_server()));
CREATE POLICY "server_write_homepage_config" ON public.homepage_config FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_homepage_config" ON public.homepage_config FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_homepage_config" ON public.homepage_config FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

CREATE POLICY "public_read_custom_items" ON public.custom_items FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "server_write_custom_items" ON public.custom_items FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_custom_items" ON public.custom_items FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_custom_items" ON public.custom_items FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

CREATE POLICY "public_read_delivery_zones" ON public.delivery_zones FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "server_write_delivery_zones" ON public.delivery_zones FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_delivery_zones" ON public.delivery_zones FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_delivery_zones" ON public.delivery_zones FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

CREATE POLICY "public_read_reviews" ON public.reviews FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "server_write_reviews" ON public.reviews FOR INSERT TO anon, authenticated WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_update_reviews" ON public.reviews FOR UPDATE TO anon, authenticated USING ((SELECT private.is_trusted_server())) WITH CHECK ((SELECT private.is_trusted_server()));
CREATE POLICY "server_delete_reviews" ON public.reviews FOR DELETE TO anon, authenticated USING ((SELECT private.is_trusted_server()));

-- 6. Storage bucket (product-images): public read-only, server-only mutations
DROP POLICY IF EXISTS "Public Access for product-images" ON storage.objects;
DROP POLICY IF EXISTS "Public read access for product-images" ON storage.objects;
DROP POLICY IF EXISTS "Trusted server insert product-images" ON storage.objects;
DROP POLICY IF EXISTS "Trusted server update product-images" ON storage.objects;
DROP POLICY IF EXISTS "Trusted server delete product-images" ON storage.objects;

CREATE POLICY "Public read access for product-images"
  ON storage.objects FOR SELECT TO anon, authenticated
  USING (bucket_id = 'product-images');

CREATE POLICY "Trusted server insert product-images"
  ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'product-images' AND (SELECT private.is_trusted_server()));

CREATE POLICY "Trusted server update product-images"
  ON storage.objects FOR UPDATE TO anon, authenticated
  USING (bucket_id = 'product-images' AND (SELECT private.is_trusted_server()))
  WITH CHECK (bucket_id = 'product-images' AND (SELECT private.is_trusted_server()));

CREATE POLICY "Trusted server delete product-images"
  ON storage.objects FOR DELETE TO anon, authenticated
  USING (bucket_id = 'product-images' AND (SELECT private.is_trusted_server()));

COMMIT;
