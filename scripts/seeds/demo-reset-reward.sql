-- Demo data reset for rewarddb: wipes gifts, gift stock/orders and the green-point ledger (all of it was
-- earned from or spent on the campaigns/gifts being reset), then seeds data matching demo-reset-incident.sql.
-- Run AFTER demo-reset-incident.sql:
--   docker exec -i postgres-ecolink psql -U postgres -d rewarddb -v ON_ERROR_STOP=1 < scripts/seeds/demo-reset-reward.sql
-- Config tables (difficulties, point rules, metric tables, seasons, badges) are left untouched.
BEGIN;

TRUNCATE gifts, gift_sources, media, green_point_transactions, green_point_lots, user_green_point_balances,
  user_point_transactions, campaign_reward_awards, report_milestone_awards, reward_background_jobs CASCADE;

CREATE TEMP TABLE u(k text PRIMARY KEY, id uuid);
INSERT INTO u VALUES
  ('ngoc',   'c31ebfd9-5d4d-4f59-b8ea-e9c3d79a2124'),
  ('ta1',    'f90244fc-bc39-46d7-954e-4669664371a4'),
  ('ta2',    '0a25f71a-256b-4cdf-acb1-d52e5e8bd8eb'),
  ('mobile', '3ebdb2cb-64b9-4609-b99f-b36a45865cf8'),
  ('t123',   '84c17934-e0f7-47f7-b838-0138847e4021'),
  ('legal',  'dfce2507-58f3-415f-94f6-08567376b4f5'),
  ('admin',  'd291ba21-ac5a-42e8-b0d7-032a032e07a6'),
  ('m1',     '321bc1b4-e6c6-4a9e-ac8e-866889fc0f8b'),
  ('m2',     'fab5ccbc-0b69-4175-ae83-f9af784cccad');
CREATE FUNCTION pg_temp.uid(k text) RETURNS uuid AS $$ SELECT id FROM u WHERE u.k = $1 $$ LANGUAGE sql;
CREATE FUNCTION pg_temp.gid(n int) RETURNS uuid AS $$ SELECT ('b0000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid $$ LANGUAGE sql;
CREATE FUNCTION pg_temp.bid(n int) RETURNS uuid AS $$ SELECT ('b2000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid $$ LANGUAGE sql;

-- ───────────── Gift sources ─────────────
INSERT INTO gift_sources (id, name, type, contact_name, contact_phone, contact_email, show_on_gift, status, note, created_by, created_at, updated_at) VALUES
 ('b5000000-0000-4000-8000-000000000001', 'EcoLink', 'ECOLINK', 'Ban điều hành EcoLink', '02838123456', 'hello@ecolink.vn', false, 'ACTIVE', 'Quà do EcoLink tự sản xuất.', pg_temp.uid('admin'), now() - interval '60 days', now()),
 ('b5000000-0000-4000-8000-000000000002', 'Green Life Shop', 'SPONSOR', 'Đỗ Mai Anh', '0908111222', 'partner@greenlife.vn', true, 'ACTIVE', 'Nhà tài trợ đồ dùng không nhựa.', pg_temp.uid('admin'), now() - interval '55 days', now()),
 ('b5000000-0000-4000-8000-000000000003', 'Vườn ươm Cây Xanh Sài Gòn', 'DONATION', 'Ngô Văn Lâm', '0918333444', NULL, true, 'ACTIVE', 'Quyên góp cây giống mỗi quý.', pg_temp.uid('admin'), now() - interval '50 days', now());

-- ───────────── Gifts ─────────────
-- n, name vi/en, description, points, image, source, batch qty, unit value (VND)
CREATE TEMP TABLE g(n int, vi text, en text, descr text, pts int, img text, src int, qty int, vnd int, active bool);
INSERT INTO g VALUES
 (1, 'Túi vải canvas EcoLink', 'EcoLink canvas tote bag', 'Túi vải canvas dày, in logo EcoLink, thay thế túi nilon khi đi chợ và mua sắm.', 30, '1544816155-12df9643f363', 1, 50, 45000, true),
 (2, 'Bàn chải tre (bộ 2 cây)', 'Bamboo toothbrush (set of 2)', 'Thân tre tự nhiên, lông mềm, phân huỷ sinh học – bớt hai cây bàn chải nhựa mỗi quý.', 15, '1607613009820-a29f7bb81c04', 2, 80, 30000, true),
 (3, 'Bình giữ nhiệt vân gỗ 500ml', 'Wood-grain insulated bottle 500ml', 'Bình inox 2 lớp giữ lạnh 24 giờ, giữ nóng 12 giờ – nói không với chai nhựa dùng một lần.', 80, '1589365278144-c9e705f843ba', 2, 20, 180000, true),
 (4, 'Bình nước thể thao xanh lá', 'Green sports bottle', 'Bình nước 750ml nhẹ, nắp chống tràn, phù hợp cho các buổi dọn rác ngoài trời.', 50, '1602143407151-7111542de6e8', 1, 30, 95000, true),
 (5, 'Bộ ly gốm thủ công', 'Handmade ceramic cup set', 'Bộ 4 ly gốm men mộc do làng gốm Bình Dương làm thủ công.', 120, '1610701596007-11502861dcfa', 2, 10, 250000, true),
 (6, 'Áo thun tình nguyện EcoLink', 'EcoLink volunteer T-shirt', 'Áo cotton 100%, in hình chiến dịch – đồng phục cho các buổi ra quân.', 60, '1521572163474-6864f9cf17ab', 1, 40, 120000, true),
 (7, 'Xà phòng thảo mộc thủ công', 'Handmade herbal soap', 'Xà phòng làm từ dầu dừa và thảo mộc, đóng gói giấy kraft không nhựa.', 25, '1600857544200-b2f666a9a2ec', 2, 60, 40000, true),
 (8, 'Cây giống để bàn', 'Desk seedling', 'Một chậu cây giống nhỏ kèm hướng dẫn chăm sóc – mang thêm một mảng xanh về nhà.', 20, '1501004318641-b39e6451bec6', 3, 40, 25000, true),
 (9, 'Ly giữ nhiệt EcoLink 2025', 'EcoLink 2025 tumbler', 'Mẫu quà mùa trước, đã ngừng phát hành.', 70, '1602143407151-7111542de6e8', 1, 0, 110000, false);

INSERT INTO media (id, url, type, created_at, updated_at)
SELECT ('b1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'https://images.unsplash.com/photo-' || img || '?w=1000&q=80', 'IMAGE', now() - interval '45 days', now() FROM g;

INSERT INTO gifts (id, name, name_vi, name_en, media_id, description, description_vi, green_points, stock_remaining, is_active, created_at, updated_at)
SELECT pg_temp.gid(n), vi, vi, en, ('b1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, descr, descr, pts, qty, active, now() - interval '45 days' + n * interval '1 hour', now() FROM g;

INSERT INTO gift_stock_batches (id, gift_id, source_id, quantity, remaining, unit_value_vnd, received_at, expires_at, reference, note, created_by, created_at)
SELECT pg_temp.bid(n), pg_temp.gid(n), ('b5000000-0000-4000-8000-' || lpad(src::text, 12, '0'))::uuid, qty, qty, vnd,
  now() - interval '40 days', CASE WHEN n = 8 THEN now() + interval '60 days' END, 'PN-2026-' || lpad(n::text, 3, '0'), 'Nhập kho đợt đầu', pg_temp.uid('admin'), now() - interval '40 days'
FROM g WHERE qty > 0;

INSERT INTO gift_stock_movements (id, gift_id, batch_id, type, quantity, actor_id, created_at)
SELECT gen_random_uuid(), gift_id, id, 'STOCK_IN', quantity, created_by, created_at FROM gift_stock_batches;

-- ───────────── Green points ─────────────
-- Completion rewards for the two completed campaigns (difficulty 3 = 30 GP, difficulty 2 = 20 GP).
CREATE TEMP TABLE earn(k text, camp int, pts int, at timestamp);
INSERT INTO earn SELECT k, 1, 30, date_trunc('day', now()) - interval '19 days' FROM unnest('{ngoc,ta1,ta2,mobile,t123,m1}'::text[]) k;
INSERT INTO earn SELECT k, 2, 20, date_trunc('day', now()) - interval '8 days' FROM unnest('{ngoc,ta2,mobile,m2,legal}'::text[]) k;

INSERT INTO green_point_transactions (id, user_id, type, resource_id, resource_type, points, metadata, idempotency_key, created_at, updated_at)
SELECT gen_random_uuid(), pg_temp.uid(k), 'CAMPAIGN_COMPLETION', ('c0000000-0000-4000-8000-' || lpad(camp::text, 12, '0'))::uuid, 'CAMPAIGN', pts,
  jsonb_build_object('difficulty', CASE camp WHEN 1 THEN 3 ELSE 2 END), 'campaign_completion:c0000000-0000-4000-8000-' || lpad(camp::text, 12, '0'), at, at
FROM earn;

INSERT INTO green_point_lots (id, user_id, transaction_id, amount, remaining, created_at, expires_at)
SELECT gen_random_uuid(), user_id, id, points, points, created_at, created_at + interval '90 days' FROM green_point_transactions;

-- ───────────── Redemptions ─────────────
-- k, gift, status, code, days ago, paid from campaign lot
CREATE TEMP TABLE red(id uuid, k text, gift int, status "GiftRedemptionStatus", code text, ago int, camp int);
INSERT INTO red VALUES
 ('b3000000-0000-4000-8000-000000000001', 'ngoc', 2, 'DELIVERED',  'EL-K7M2Q9XA', 15, 1),
 ('b3000000-0000-4000-8000-000000000002', 'ta2',  8, 'SHIPPED',    'EL-P3W8N4TZ', 3,  2),
 ('b3000000-0000-4000-8000-000000000003', 'ta1',  1, 'PROCESSING', 'EL-H5R6D2VY', 1,  1);

INSERT INTO gift_redemptions (id, code, user_id, gift_id, green_points_spent, quantity, unit_points, phone_number, pickup_location,
  recipient_name, address_detail, status, status_updated_at, created_at, batch_id, carrier, tracking_code, shipped_at)
SELECT red.id, code, pg_temp.uid(k), pg_temp.gid(gift), g.pts, 1, g.pts, '090' || lpad((gift * 1234567)::text, 7, '0'),
  addr, rn, addr, status, now() - ago * interval '1 day' + CASE WHEN status <> 'PROCESSING' THEN interval '2 days' ELSE interval '0' END,
  now() - ago * interval '1 day', pg_temp.bid(gift),
  CASE WHEN status <> 'PROCESSING' THEN 'Giao Hàng Nhanh' END, CASE WHEN status <> 'PROCESSING' THEN 'GHN' || upper(substr(md5(code), 1, 9)) END,
  CASE WHEN status <> 'PROCESSING' THEN now() - ago * interval '1 day' + interval '1 day' END
FROM red JOIN g ON g.n = red.gift
CROSS JOIN LATERAL (VALUES (CASE k WHEN 'ngoc' THEN 'Khánh Ngọc' WHEN 'ta2' THEN 'Minh Thư' ELSE 'Quốc Huy' END,
  CASE k WHEN 'ngoc' THEN '12 Nguyễn Đình Chiểu, Đa Kao, Quận 1, TP.HCM' WHEN 'ta2' THEN '45 Lê Văn Việt, Hiệp Phú, Thủ Đức, TP.HCM' ELSE '210 Cách Mạng Tháng 8, Phường 10, Quận 3, TP.HCM' END)) x(rn, addr);

INSERT INTO green_point_lot_spends (id, redemption_id, lot_id, amount, created_at)
SELECT gen_random_uuid(), red.id, l.id, gr.green_points_spent, gr.created_at
FROM red JOIN gift_redemptions gr ON gr.id = red.id
JOIN green_point_transactions t ON t.user_id = gr.user_id AND t.resource_id = ('c0000000-0000-4000-8000-' || lpad(red.camp::text, 12, '0'))::uuid
JOIN green_point_lots l ON l.transaction_id = t.id;

UPDATE green_point_lots l SET remaining = l.remaining - s.amount FROM green_point_lot_spends s WHERE s.lot_id = l.id;

INSERT INTO green_point_transactions (id, user_id, type, resource_id, resource_type, points, idempotency_key, created_at, updated_at)
SELECT gen_random_uuid(), user_id, 'GIFT_REDEEM', id, 'GIFT_REDEMPTION', -green_points_spent, 'gift_redeem:' || id, created_at, created_at FROM gift_redemptions;

INSERT INTO gift_stock_movements (id, gift_id, batch_id, type, quantity, redemption_id, actor_id, created_at)
SELECT gen_random_uuid(), gift_id, batch_id, 'REDEEM_OUT', quantity, id, user_id, created_at FROM gift_redemptions;

UPDATE gift_stock_batches b SET remaining = b.remaining - r.quantity FROM gift_redemptions r WHERE r.batch_id = b.id;
UPDATE gifts gf SET stock_remaining = COALESCE((SELECT sum(remaining) FROM gift_stock_batches b WHERE b.gift_id = gf.id), 0);

INSERT INTO gift_redemption_events (id, redemption_id, type, from_status, to_status, actor_role, actor_id, data, created_at)
SELECT gen_random_uuid(), r.id, 'CREATED'::"GiftRedemptionEventType", NULL::"GiftRedemptionStatus", 'PROCESSING'::"GiftRedemptionStatus", 'USER'::"GiftRedemptionActorRole", r.user_id, NULL, r.created_at FROM gift_redemptions r
UNION ALL
SELECT gen_random_uuid(), r.id, 'SHIPPED', 'PROCESSING', 'SHIPPED', 'ADMIN', pg_temp.uid('admin'),
  jsonb_build_object('carrier', r.carrier, 'trackingCode', r.tracking_code), r.shipped_at FROM gift_redemptions r WHERE r.status IN ('SHIPPED', 'DELIVERED')
UNION ALL
SELECT gen_random_uuid(), r.id, 'DELIVERED', 'SHIPPED', 'DELIVERED', 'ADMIN', pg_temp.uid('admin'), NULL, r.status_updated_at FROM gift_redemptions r WHERE r.status = 'DELIVERED';

INSERT INTO user_green_point_balances (user_id, balance, created_at, updated_at)
SELECT user_id, sum(points), min(created_at), now() FROM green_point_transactions GROUP BY user_id;

-- The ledger must equal the lots (what reconcile-green-points checks).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM user_green_point_balances b
             WHERE b.balance <> (SELECT COALESCE(sum(remaining), 0) FROM green_point_lots l WHERE l.user_id = b.user_id)) THEN
    RAISE EXCEPTION 'green point ledger and lots disagree';
  END IF;
END $$;

COMMIT;
