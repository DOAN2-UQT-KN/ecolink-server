-- Demo data reset for incidentdb: wipes reports, campaigns and everything hanging off them,
-- then seeds a clean, realistic set. Users and organizations are left untouched.
-- Run: docker exec -i postgres-ecolink psql -U postgres -d incidentdb -v ON_ERROR_STOP=1 < scripts/seeds/demo-reset-incident.sql
-- Times are relative to now() so the data stays "live" whenever it is re-run.
BEGIN;

TRUNCATE reports, campaigns, media, media_captures, report_verifications, campaign_submissions,
  sos, background_jobs, outbox_events, votes, saved_resources, ai_analysis_logs CASCADE;

-- Ids: reports a0..., media a1..., report_media_files a2..., campaigns c0..., meeting points c1...,
-- days c2..., shifts c3...
CREATE TEMP TABLE u(k text PRIMARY KEY, id uuid);
INSERT INTO u VALUES
  ('ngoc',   'c31ebfd9-5d4d-4f59-b8ea-e9c3d79a2124'),
  ('ta1',    'f90244fc-bc39-46d7-954e-4669664371a4'),
  ('ta2',    '0a25f71a-256b-4cdf-acb1-d52e5e8bd8eb'),
  ('mobile', '3ebdb2cb-64b9-4609-b99f-b36a45865cf8'),
  ('t123',   '84c17934-e0f7-47f7-b838-0138847e4021'),
  ('owner',  'caefa172-dc80-473a-bb40-08338748b654'),
  ('legal',  'dfce2507-58f3-415f-94f6-08567376b4f5'),
  ('admin',  'd291ba21-ac5a-42e8-b0d7-032a032e07a6'),
  ('m1',     '321bc1b4-e6c6-4a9e-ac8e-866889fc0f8b'),
  ('m2',     'fab5ccbc-0b69-4175-ae83-f9af784cccad');

CREATE FUNCTION pg_temp.uid(k text) RETURNS uuid AS $$ SELECT id FROM u WHERE u.k = $1 $$ LANGUAGE sql;
CREATE FUNCTION pg_temp.rid(n int) RETURNS uuid AS $$ SELECT ('a0000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid $$ LANGUAGE sql;
CREATE FUNCTION pg_temp.cid(n int) RETURNS uuid AS $$ SELECT ('c0000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid $$ LANGUAGE sql;
CREATE FUNCTION pg_temp.img(p text) RETURNS text AS $$ SELECT 'https://images.unsplash.com/photo-' || $1 || '?w=1200&q=80' $$ LANGUAGE sql;
-- Descriptions are stored as a Slate document (what the client editor writes).
CREATE FUNCTION pg_temp.rt(t text) RETURNS text AS $$ SELECT jsonb_build_array(jsonb_build_object('type', 'paragraph', 'children', jsonb_build_array(jsonb_build_object('text', $1))))::text $$ LANGUAGE sql;

-- ───────────── Campaigns ─────────────
-- org1 = Cộng Đồng Xanh, org2 = To Chuc Moi
CREATE TEMP TABLE c(n int, org uuid, status int, diff int, title_vi text, title_en text, banner text,
  addr text, lat float8, lng float8, day_offset int, days int, contact text, phone text, descr text, created_ago int);
INSERT INTO c VALUES
 (1, '03f4e29b-f7b2-4139-9cfd-b56db7fb6b5a', 17, 3, 'Làm sạch kênh Nhiêu Lộc – Thị Nghè', 'Nhieu Loc – Thi Nghe Canal Cleanup', '1618477461853-cf6ed80faba5',
  'Bờ kè kênh Nhiêu Lộc, đường Hoàng Sa, Quận 3, TP.HCM', 10.7893, 106.6880, -21, 1, 'Nguyễn Minh Khang', '0901234567',
  'Cùng nhau vớt rác nổi và dọn sạch hai bên bờ kè kênh Nhiêu Lộc – Thị Nghè. Ban tổ chức chuẩn bị vợt, găng tay, bao tải và nước uống; tình nguyện viên chỉ cần mang theo tinh thần sẵn sàng.', 40),
 (2, '03f4e29b-f7b2-4139-9cfd-b56db7fb6b5a', 17, 2, 'Dọn rác bãi biển Cần Giờ', 'Can Gio Beach Cleanup', '1559825481-12a05cc00344',
  'Bãi biển 30/4, Long Hòa, Cần Giờ, TP.HCM', 10.4015, 106.9585, -10, 1, 'Trần Thu Hà', '0912345678',
  'Nhặt rác nhựa, lưới đánh cá và chai lọ dạt vào bãi biển Cần Giờ sau mùa mưa bão. Rác sẽ được phân loại tại chỗ và bàn giao cho đơn vị tái chế.', 25),
 (3, '03f4e29b-f7b2-4139-9cfd-b56db7fb6b5a', 1, 2, 'Chủ nhật xanh – Chợ Bà Chiểu', 'Green Sunday – Ba Chieu Market', '1532996122724-e3c354a0b15b',
  'Chợ Bà Chiểu, Bạch Đằng, Bình Thạnh, TP.HCM', 10.8015, 106.6990, 0, 1, 'Nguyễn Minh Khang', '0901234567',
  'Dọn dẹp khu vực quanh chợ Bà Chiểu và hướng dẫn tiểu thương phân loại rác tại nguồn. Mỗi sạp tham gia được tặng một bộ thùng rác phân loại.', 12),
 (4, '03f4e29b-f7b2-4139-9cfd-b56db7fb6b5a', 27, 3, 'Dọn rác ven sông Sài Gòn – Thanh Đa', 'Saigon River Cleanup – Thanh Da', '1595278069441-2cf29f8005a4',
  'Bến đò Thanh Đa, Phường 27, Bình Thạnh, TP.HCM', 10.8170, 106.7225, 5, 1, 'Lê Hoàng Phúc', '0987654321',
  'Thu gom rác nhựa và xốp mắc kẹt trong rừng dừa nước ven sông Sài Gòn khu vực bán đảo Thanh Đa. Có xuồng hỗ trợ tại các điểm khó tiếp cận.', 9),
 (5, '13dcb6cd-9753-42e1-b509-1acf26c1c618', 27, 1, 'Trường học xanh – Làng Đại học Thủ Đức', 'Green Campus – Thu Duc University Village', '1576495199011-eb94736d05d6',
  'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM', 10.8700, 106.8031, 9, 1, 'Phạm Gia Bảo', '0934567890',
  'Sinh viên cùng dọn rác quanh ký túc xá và các tuyến đường nội bộ Làng Đại học, kết hợp đặt thêm điểm thu gom chai nhựa.', 7),
 (6, '13dcb6cd-9753-42e1-b509-1acf26c1c618', 27, 4, 'Giải cứu kênh Tàu Hủ – Bến Nghé', 'Rescue Tau Hu – Ben Nghe Canal', '1621451537084-482c73073a0f',
  'Đại lộ Võ Văn Kiệt, Quận 5, TP.HCM', 10.7505, 106.6650, 14, 2, 'Võ Thanh Tâm', '0976543210',
  'Chiến dịch hai ngày vớt rác và lục bình trên kênh Tàu Hủ – Bến Nghé. Cần tình nguyện viên khỏe, biết bơi cho các ca trên xuồng.', 6),
 (7, '03f4e29b-f7b2-4139-9cfd-b56db7fb6b5a', 12, 2, 'Xoá điểm rác tự phát Bình Chánh', 'Clear Illegal Dump – Binh Chanh', '1530587191325-3db32d826c18',
  'Đường Vĩnh Lộc, Vĩnh Lộc A, Bình Chánh, TP.HCM', 10.8152, 106.5730, 20, 1, 'Trần Thu Hà', '0912345678',
  'Dọn sạch bãi rác tự phát ven đường Vĩnh Lộc, phối hợp với UBND xã đặt biển cấm đổ rác và trồng cây xanh tại chỗ.', 2),
 (8, '13dcb6cd-9753-42e1-b509-1acf26c1c618', 4, 1, 'Công viên Tao Đàn không rác', 'Litter-free Tao Dan Park', '1542601906990-b4d3fb778b09',
  'Công viên Tao Đàn, Trương Định, Quận 1, TP.HCM', 10.7745, 106.6925, 25, 1, 'Phạm Gia Bảo', '0934567890',
  'Buổi sáng nhặt rác và tuyên truyền "không xả rác" cho người dân tập thể dục tại công viên Tao Đàn.', 1);

INSERT INTO campaigns (id, title, title_vi, title_en, banner, description, description_vi, status, detail_address, latitude, longitude,
  radius_km, difficulty, contact_name, contact_phone, safety_notes, requirements, submitted_at, approved_at, completion_submitted_at,
  organization_id, created_by, updated_by, created_at, updated_at)
SELECT pg_temp.cid(n), title_vi, title_vi, title_en, pg_temp.img(banner), pg_temp.rt(descr), pg_temp.rt(descr), status, addr, lat, lng, 1, diff, contact, phone,
  'Mang giày kín mũi, nón và áo dài tay. Không tự ý xuống nước khi không có áo phao.',
  jsonb_build_object('minAge', CASE WHEN diff >= 3 THEN 18 ELSE 14 END, 'skills', CASE WHEN n = 6 THEN '["Bơi lội"]'::jsonb ELSE '[]'::jsonb END, 'bringOwnTools', false),
  CASE WHEN status <> 4 THEN now() - (created_ago - 1) * interval '1 day' END,
  CASE WHEN status IN (1, 17, 27) THEN now() - (created_ago - 2) * interval '1 day' END,
  CASE WHEN status = 17 THEN now() + (day_offset + 1) * interval '1 day' END,
  org, pg_temp.uid('owner'), pg_temp.uid('owner'), now() - created_ago * interval '1 day', now()
FROM c;

INSERT INTO campaign_managers (campaign_id, user_id, assigned_by, created_by, updated_by, created_at, updated_at)
SELECT pg_temp.cid(n), pg_temp.uid('owner'), pg_temp.uid('owner'), pg_temp.uid('owner'), pg_temp.uid('owner'), now() - created_ago * interval '1 day', now() FROM c
UNION ALL
SELECT pg_temp.cid(n), pg_temp.uid('ngoc'), pg_temp.uid('owner'), pg_temp.uid('owner'), pg_temp.uid('owner'), now() - created_ago * interval '1 day', now() FROM c WHERE n IN (1, 3, 4);

-- Meeting points: one per campaign, campaign 6 has a second one downstream.
INSERT INTO campaign_meeting_points (id, campaign_id, name, latitude, longitude, detail_address, radius_km, sort_order, created_by, updated_by, updated_at)
SELECT ('c1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.cid(n), 'Điểm tập trung chính', lat, lng, addr, 0.3, 0, pg_temp.uid('owner'), pg_temp.uid('owner'), now() FROM c
UNION ALL
SELECT 'c1000000-0000-4000-8000-000000000096', pg_temp.cid(6), 'Điểm tập trung cầu Chữ Y', 10.7520, 106.6870, 'Chân cầu Chữ Y, Quận 8, TP.HCM', 0.3, 1, pg_temp.uid('owner'), pg_temp.uid('owner'), now();

-- Days: 07:00–11:00 Vietnam time (00:00–04:00 UTC); the active campaign runs around now().
INSERT INTO campaign_days (id, campaign_id, start_at, end_at, sort_order)
SELECT ('c2000000-0000-4000-8000-' || lpad((n * 10 + d)::text, 12, '0'))::uuid, pg_temp.cid(n),
  CASE WHEN n = 3 THEN now() - interval '1 hour' ELSE date_trunc('day', now()) + (day_offset + d) * interval '1 day' END,
  CASE WHEN n = 3 THEN now() + interval '3 hours' ELSE date_trunc('day', now()) + (day_offset + d) * interval '1 day' + interval '4 hours' END,
  d
FROM c, generate_series(0, days - 1) d;

INSERT INTO campaign_shifts (id, campaign_id, day_id, meeting_point_id, start_at, end_at, gather_at, min_volunteers, max_volunteers, leader_user_id, ended_at)
SELECT gen_random_uuid(), cd.campaign_id, cd.id, mp.id,
  cd.start_at, cd.end_at, cd.start_at - interval '30 minutes',
  CASE c.diff WHEN 1 THEN 5 WHEN 2 THEN 8 ELSE 10 END, CASE c.diff WHEN 1 THEN 10 WHEN 2 THEN 20 ELSE 30 END,
  CASE WHEN c.status IN (1, 17, 27) THEN pg_temp.uid('ngoc') END,
  CASE WHEN c.status = 17 THEN cd.end_at END
FROM campaign_days cd JOIN campaign_meeting_points mp ON mp.campaign_id = cd.campaign_id JOIN c ON pg_temp.cid(c.n) = cd.campaign_id;

-- Volunteers per campaign
CREATE TEMP TABLE vol(n int, k text);
INSERT INTO vol VALUES
 (1,'ngoc'),(1,'ta1'),(1,'ta2'),(1,'mobile'),(1,'t123'),(1,'m1'),
 (2,'ngoc'),(2,'ta2'),(2,'mobile'),(2,'m2'),(2,'legal'),
 (3,'ngoc'),(3,'ta1'),(3,'t123'),(3,'m1'),(3,'m2'),
 (4,'ta1'),(4,'ta2'),(4,'mobile'),(4,'t123'),
 (5,'ngoc'),(5,'m1'),
 (6,'ngoc'),(6,'ta2'),(6,'mobile');

INSERT INTO campaign_shift_registrations (id, campaign_id, shift_id, user_id, created_at, closed_by_shift)
SELECT gen_random_uuid(), s.campaign_id, s.id, pg_temp.uid(v.k), now() - (c.created_ago - 3) * interval '1 day', c.status = 17
FROM vol v JOIN c ON c.n = v.n JOIN campaign_shifts s ON s.campaign_id = pg_temp.cid(v.n);

-- Completed campaigns: everyone checked in and out.
INSERT INTO campaign_shift_attendances (id, campaign_id, shift_id, user_id, check_in_at, check_out_at, check_out_method, pre_registered, updated_at)
SELECT gen_random_uuid(), r.campaign_id, r.shift_id, r.user_id, s.start_at + interval '5 minutes', s.end_at - interval '10 minutes', 'QR', true, s.end_at
FROM campaign_shift_registrations r JOIN campaign_shifts s ON s.id = r.shift_id JOIN c ON pg_temp.cid(c.n) = r.campaign_id WHERE c.status = 17;

-- Status history
INSERT INTO campaign_status_logs (id, campaign_id, type, event, from_status, to_status, actor_id, actor_role, created_at)
SELECT gen_random_uuid(), pg_temp.cid(n), 'STATUS_CHANGE', e.event, e.f, e.t,
  CASE e.role WHEN 'admin' THEN pg_temp.uid('admin') WHEN 'manager' THEN pg_temp.uid('owner') END, e.role, now() + e.at
FROM c CROSS JOIN LATERAL (VALUES
  ('submit', 4, 12, 'manager', -(c.created_ago - 1) * interval '1 day', c.status <> 4),
  ('approve', 12, 27, 'admin', -(c.created_ago - 2) * interval '1 day', c.status IN (1, 17, 27)),
  ('start', 27, 1, 'system', (c.day_offset) * interval '1 day', c.status IN (1, 17)),
  ('submit_completion', 1, 7, 'manager', (c.day_offset + 1) * interval '1 day', c.status = 17),
  ('approve_completion', 7, 17, 'admin', (c.day_offset + 2) * interval '1 day', c.status = 17)
) e(event, f, t, role, at, keep) WHERE e.keep;

-- ───────────── Reports ─────────────
-- n, reporter, status (21 open, 22 in campaign, 17 done, 9 awaiting moderation, 12 just submitted, 2 banned),
-- campaign, category, waste types, severity, lat, lng, address, title vi/en, description, image, days ago
CREATE TEMP TABLE r(n int, k text, status int, camp int, cat "ReportCategory", wt "WasteType"[], sev int, lat float8, lng float8,
  addr text, t_vi text, t_en text, descr text, img text, ago int);
INSERT INTO r VALUES
 (1,'ta1',17,1,'WATERWAY','{HOUSEHOLD}',4,10.7880,106.6905,'Kênh Nhiêu Lộc, đoạn cầu Lê Văn Sỹ, Quận 3, TP.HCM','Rác nổi dày đặc dưới chân cầu Lê Văn Sỹ','Floating trash under Le Van Sy bridge','Túi nilon, chai nhựa và xốp trôi thành mảng lớn dưới chân cầu, bốc mùi khi nước ròng.','1621451537084-482c73073a0f',45),
 (2,'ngoc',17,1,'WATERWAY','{HOUSEHOLD,CONSTRUCTION}',3,10.7902,106.6851,'Bờ kè Hoàng Sa, Phường 8, Quận 3, TP.HCM','Bờ kè Hoàng Sa bị đổ xà bần và rác sinh hoạt','Debris and household waste on Hoang Sa embankment','Có người đổ trộm xà bần lẫn rác sinh hoạt xuống mái kè, nhiều đoạn tràn xuống kênh.','1605600659908-0ef719419d41',43),
 (3,'ta2',17,2,'BEACH','{HOUSEHOLD,HAZARDOUS}',4,10.4010,106.9600,'Bãi biển 30/4, Long Hòa, Cần Giờ, TP.HCM','Rác nhựa và lưới cá dạt vào bãi biển 30/4','Plastic and fishing nets washed up at 30/4 beach','Sau đợt triều cường, cả dải bãi dài khoảng 300m phủ rác nhựa, lưới cá và vỏ chai thuỷ tinh vỡ.','1530587191325-3db32d826c18',28),
 (4,'mobile',17,2,'BEACH','{HOUSEHOLD}',3,10.3982,106.9550,'Bãi Đông Hòa, Long Hòa, Cần Giờ, TP.HCM','Chai nhựa chất đống sau khu cắm trại','Plastic bottles piled behind camping area','Khách du lịch bỏ lại rất nhiều chai nhựa và hộp xốp sau khu cắm trại cuối tuần.','1526951521990-620dc14c214b',27),
 (5,'t123',22,3,'MARKET','{HOUSEHOLD}',3,10.8020,106.6985,'Cổng chợ Bà Chiểu, Bạch Đằng, Bình Thạnh, TP.HCM','Rác chợ tràn ra lòng đường cổng Bạch Đằng','Market waste spilling onto Bach Dang street','Rau củ hư và túi nilon dồn ở góc cổng chợ, xe rác chưa kịp thu gom gây ùn tắc.','1605600659908-0ef719419d41',15),
 (6,'ta1',22,3,'MARKET','{HOUSEHOLD}',2,10.8010,106.6998,'Hẻm sau chợ Bà Chiểu, Phan Đăng Lưu, Bình Thạnh, TP.HCM','Hẻm sau chợ thành bãi tập kết thùng xốp','Back alley used as foam box dump','Thùng xốp và thùng carton từ các sạp hàng bị vứt chồng chất trong hẻm, chắn lối đi.','1567393528677-d6adae7d4a0a',14),
 (7,'ngoc',22,4,'WATERWAY','{HOUSEHOLD}',4,10.8175,106.7230,'Rạch ven bán đảo Thanh Đa, Phường 27, Bình Thạnh, TP.HCM','Rác mắc kẹt trong rừng dừa nước Thanh Đa','Trash trapped in Thanh Da nipa palms','Rác nhựa từ sông Sài Gòn mắc lại trong các bụi dừa nước, rất khó tiếp cận bằng đường bộ.','1621451537084-482c73073a0f',11),
 (8,'mobile',22,4,'WATERWAY','{HOUSEHOLD,HAZARDOUS}',3,10.8160,106.7210,'Bến đò Thanh Đa, Bình Thạnh, TP.HCM','Bến đò Thanh Đa ngập rác và dầu nhớt','Thanh Da ferry pier with trash and oil','Khu vực bến đò có nhiều can nhớt cũ và rác sinh hoạt, mặt nước có váng dầu.','1595278069441-2cf29f8005a4',10),
 (9,'m1',22,5,'SCHOOL','{HOUSEHOLD}',2,10.8705,106.8025,'Cổng KTX khu B, Làng Đại học, Thủ Đức, TP.HCM','Rác ăn vặt quanh cổng ký túc xá khu B','Snack litter around dormitory B gate','Ly nhựa, hộp xốp đồ ăn vặt bị vứt dọc hàng rào cổng KTX, đặc biệt nhiều vào cuối tuần.','1571727153934-b9e0059b7ab2',8),
 (10,'ta2',22,6,'WATERWAY','{HOUSEHOLD,INDUSTRIAL}',5,10.7500,106.6640,'Kênh Tàu Hủ, đoạn Võ Văn Kiệt, Quận 5, TP.HCM','Lục bình và rác nhựa bịt kín kênh Tàu Hủ','Water hyacinth and plastic clogging Tau Hu canal','Lục bình kết thành bè lớn lẫn rác nhựa, ghe xuồng không thể lưu thông, nước đen và hôi.','1528323273322-d81458248d40',9),
 (11,'t123',22,6,'WATERWAY','{HOUSEHOLD}',4,10.7525,106.6880,'Chân cầu Chữ Y, Quận 8, TP.HCM','Rác dồn ứ dưới chân cầu Chữ Y','Trash piling up under Chu Y bridge','Nước ròng để lộ lớp rác dày dưới chân cầu, nhiều chai lọ và túi nilon.','1621451537084-482c73073a0f',8),
 (12,'ngoc',22,7,'ILLEGAL_DUMP','{HOUSEHOLD,CONSTRUCTION}',5,10.8150,106.5735,'Đường Vĩnh Lộc, Vĩnh Lộc A, Bình Chánh, TP.HCM','Bãi rác tự phát dài 50m ven đường Vĩnh Lộc','50m illegal dump along Vinh Loc road','Rác sinh hoạt và xà bần bị đổ trộm ban đêm, kéo dài khoảng 50m, có dấu hiệu bị đốt.','1558583055-d7ac00b1adca',4),
 (13,'ta1',21,NULL,'STREET','{HOUSEHOLD}',2,10.7769,106.7009,'Đường Nguyễn Huệ, Bến Nghé, Quận 1, TP.HCM','Thùng rác công cộng tràn trên phố đi bộ','Overflowing public bin on walking street','Sau các buổi tối cuối tuần, thùng rác trên phố đi bộ quá tải, rác rơi vãi ra xung quanh.','1605600659908-0ef719419d41',6),
 (14,'mobile',21,NULL,'PARK','{HOUSEHOLD}',2,10.7880,106.7040,'Thảo Cầm Viên, Nguyễn Bỉnh Khiêm, Quận 1, TP.HCM','Rác nhựa sau khu vui chơi Thảo Cầm Viên','Plastic litter behind zoo playground','Chai nước và bao bì bánh kẹo tập trung sau khu vui chơi thiếu nhi.','1571727153934-b9e0059b7ab2',5),
 (15,'ngoc',21,NULL,'DRAIN','{HOUSEHOLD}',3,10.7630,106.6820,'Đường Nguyễn Trãi, Phường 2, Quận 5, TP.HCM','Miệng cống bị rác bịt kín, ngập khi mưa','Drain blocked by trash, floods when raining','Miệng cống thu nước bị túi nilon và lá cây bịt kín, mỗi trận mưa đều ngập nửa bánh xe.','1567393528677-d6adae7d4a0a',5),
 (16,'ta2',21,NULL,'ALLEY','{HOUSEHOLD,CONSTRUCTION}',3,10.7950,106.6550,'Hẻm 58 Tân Thành, Tân Phú, TP.HCM','Hẻm 58 thành nơi đổ nệm cũ và xà bần','Alley 58 used to dump old mattresses and debris','Nệm cũ, bàn ghế hỏng và xà bần bị bỏ lại đầu hẻm gần một tuần chưa ai thu gom.','1558583055-d7ac00b1adca',4),
 (17,'t123',21,NULL,'BEACH','{HOUSEHOLD}',3,10.3460,107.0960,'Bãi Sau, Thùy Vân, Vũng Tàu','Rác nhựa dạt bờ Bãi Sau sau bão','Plastic washed ashore at Bai Sau after storm','Một dải rác dài dọc mép nước, chủ yếu là chai nhựa và dép cũ.','1530587191325-3db32d826c18',3),
 (18,'m2',21,NULL,'INDUSTRIAL_ZONE','{INDUSTRIAL,HAZARDOUS}',4,10.8270,106.6190,'KCN Tân Bình, Tây Thạnh, Tân Phú, TP.HCM','Thùng hoá chất bỏ ngoài hàng rào KCN','Chemical drums left outside industrial park','Vài thùng phuy có nhãn hoá chất bị bỏ ngoài hàng rào, có dấu hiệu rò rỉ xuống rãnh nước.','1611284446314-60a58ac0deb9',3),
 (19,'ngoc',21,NULL,'SCHOOL','{HOUSEHOLD}',2,10.7705,106.6580,'Trường THCS Lý Thường Kiệt, Quận 10, TP.HCM','Rác ăn vặt trước cổng trường giờ tan học','Snack litter in front of school gate','Sau giờ tan học, vỉa hè trước cổng trường đầy ly nhựa và que xiên.','1604187351574-c75ca79f5807',2),
 (20,'ta1',21,NULL,'OPEN_BURNING','{HOUSEHOLD}',4,10.8480,106.7700,'Đường số 9, Linh Tây, Thủ Đức, TP.HCM','Đốt rác lộ thiên trên bãi đất trống','Open burning on vacant lot','Mỗi chiều có người gom rác đốt tại bãi đất trống, khói đen bay vào khu dân cư.','1558583055-d7ac00b1adca',2),
 (21,'mobile',9,NULL,'STREET','{HOUSEHOLD}',2,10.7560,106.6660,'Đường Trần Hưng Đạo, Quận 5, TP.HCM','Túi rác bị chó mèo xé tung trên vỉa hè','Trash bags torn open on sidewalk','Rác để sẵn trước giờ thu gom bị chó mèo xé, vương vãi khắp vỉa hè.','1605600659908-0ef719419d41',1),
 (22,'m1',9,NULL,'WATERWAY','{HOUSEHOLD}',3,10.8350,106.6800,'Kênh Tham Lương, Gò Vấp, TP.HCM','Rác chắn dòng kênh Tham Lương','Trash blocking Tham Luong canal','Rác và lục bình dồn lại tại khúc quanh kênh, nước gần như không chảy.','1528323273322-d81458248d40',1),
 (23,'t123',2,NULL,'OTHER','{HOUSEHOLD}',1,10.7800,106.6950,'Quận 3, TP.HCM','Ảnh minh hoạ lấy trên mạng','Image taken from the internet','Báo cáo thử nghiệm.','1604187351574-c75ca79f5807',6),
 (24,'ta2',12,NULL,'ALLEY','{HOUSEHOLD}',2,10.7990,106.6680,'Hẻm 220 Hoàng Văn Thụ, Phú Nhuận, TP.HCM','Rác tồn đọng cuối hẻm 220 Hoàng Văn Thụ','Uncollected trash at end of alley 220','Xe rác không vào được cuối hẻm nên rác tồn lại vài ngày, bốc mùi.','1567393528677-d6adae7d4a0a',0);

INSERT INTO reports (id, campaign_id, user_id, title, title_vi, title_en, description, description_vi, category, waste_types, waste_type,
  severity_level, latitude, longitude, detail_address, status, is_verify, ai_verified, reject_reason, moderated_by, moderated_at,
  moderation_reason_code, created_by, updated_by, created_at, updated_at)
SELECT pg_temp.rid(n), CASE WHEN camp IS NOT NULL THEN pg_temp.cid(camp) END, pg_temp.uid(k), t_vi, t_vi, t_en, pg_temp.rt(descr), pg_temp.rt(descr), cat, wt, lower(array_to_string(wt, ',')),
  sev, lat, lng, addr, status, status IN (17, 21, 22), status IN (17, 21, 22),
  CASE WHEN status = 2 THEN 'Ảnh không được chụp tại hiện trường (trùng ảnh trên mạng).' END,
  CASE WHEN status IN (2, 17, 21, 22) THEN pg_temp.uid('admin') END,
  CASE WHEN status IN (2, 17, 21, 22) THEN now() - ago * interval '1 day' + interval '3 hours' END,
  CASE WHEN status = 2 THEN 'NOT_ON_SITE'::"ModerationReasonCode" END,
  pg_temp.uid(k), pg_temp.uid(k), now() - ago * interval '1 day' - (n % 5) * interval '1 hour', now()
FROM r;

INSERT INTO media (id, url, type, mime_type, width, height, captured_at, latitude, longitude, created_by, updated_by, created_at, updated_at)
SELECT ('a1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.img(r.img), 'IMAGE', 'image/jpeg', 1200, 800,
  now() - ago * interval '1 day' - (n % 5) * interval '1 hour', lat, lng, pg_temp.uid(k), pg_temp.uid(k), now() - ago * interval '1 day', now()
FROM r;

INSERT INTO report_media_files (id, report_id, media_id, uploaded_by, capture_source, created_by, updated_by, created_at, updated_at)
SELECT ('a2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.rid(n), ('a1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  pg_temp.uid(k), 'LIVE', pg_temp.uid(k), pg_temp.uid(k), now() - ago * interval '1 day', now()
FROM r;

-- Waste points each campaign covers (first meeting point of the campaign; campaign 6's report 11 sits at the second).
INSERT INTO campaign_meeting_point_reports (meeting_point_id, report_id, campaign_id)
SELECT CASE WHEN r.n = 11 THEN 'c1000000-0000-4000-8000-000000000096'::uuid ELSE ('c1000000-0000-4000-8000-' || lpad(camp::text, 12, '0'))::uuid END,
  pg_temp.rid(r.n), pg_temp.cid(camp)
FROM r WHERE camp IS NOT NULL;

-- A few upvotes and bookmarks so lists don't look empty.
INSERT INTO votes (id, user_id, value, resource_type, resource_id, created_at, updated_at)
SELECT gen_random_uuid(), pg_temp.uid(v.k), 1, 'report', pg_temp.rid(v.n), now() - interval '1 day', now()
FROM (VALUES ('ngoc',13),('ta2',13),('mobile',13),('ngoc',18),('ta1',18),('t123',15),('ta1',15),('m1',20),('ngoc',10),('ta1',10),('mobile',12)) v(k, n);

INSERT INTO saved_resources (id, user_id, resource_id, resource_type, created_at, updated_at)
SELECT gen_random_uuid(), pg_temp.uid(v.k), pg_temp.cid(v.n), 'campaign', now() - interval '1 day', now()
FROM (VALUES ('ngoc',4),('ngoc',6),('ta1',6),('mobile',5)) v(k, n);


-- ───────────── Report verification (AI pipeline) ─────────────
-- Every report gets one attempt. Accepted reports pass all three checks; 21 is a near-duplicate of 13,
-- 22 has a category/location mismatch, 23 is a web image (banned), 24 is still running.
UPDATE report_media_files SET capture_source = 'GALLERY' WHERE report_id = pg_temp.rid(23);

INSERT INTO report_verifications (id, report_id, attempt, status, pipeline_version, engine_version, risk_score, flag, reasons, started_at, completed_at)
SELECT ('a3000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, pg_temp.rid(n), 1,
  CASE WHEN n = 24 THEN 'RUNNING' ELSE 'COMPLETED' END::"VerificationStatus", 'pipeline@1.0.0',
  CASE WHEN n <> 24 THEN 'risk-engine@1.0.0' END,
  CASE n WHEN 21 THEN 0.62 WHEN 22 THEN 0.5 WHEN 23 THEN 0.88 WHEN 24 THEN NULL ELSE round((0.02 + (n % 4) * 0.03)::numeric, 2) END,
  CASE n WHEN 21 THEN 'REVIEW' WHEN 22 THEN 'REVIEW' WHEN 23 THEN 'REJECT' WHEN 24 THEN NULL ELSE 'ACCEPT' END::"RiskFlag",
  CASE n WHEN 21 THEN '{DUP_NEAR_IMAGE_MATCH}' WHEN 22 THEN '{CTX_CATEGORY_LOCATION_MISMATCH}' WHEN 23 THEN '{DUP_WEB_IMAGE_MATCH,TRUST_NOT_LIVE_CAPTURE}' ELSE '{}' END::text[],
  r.created_at + interval '5 seconds', CASE WHEN n <> 24 THEN r.created_at + interval '41 seconds' END
FROM (SELECT n, (SELECT created_at FROM reports WHERE id = pg_temp.rid(n)) created_at FROM r) r;

INSERT INTO verification_checks (id, verification_id, "check", version, status, risk, reasons, signals, evidence, duration_ms)
SELECT gen_random_uuid(), ('a3000000-0000-4000-8000-' || lpad(r.n::text, 12, '0'))::uuid, x.chk::"VerificationCheckName", x.ver, 'COMPLETED', x.risk, x.reasons, x.signals, x.evidence, 150 + (r.n * 37) % 400
FROM r CROSS JOIN LATERAL (VALUES
  ('DUPLICATE', 'duplicate@1.0.0',
    CASE r.n WHEN 21 THEN 0.9 WHEN 23 THEN 0.85 ELSE 0 END,
    CASE r.n WHEN 21 THEN '{DUP_NEAR_IMAGE_MATCH}' WHEN 23 THEN '{DUP_WEB_IMAGE_MATCH}' ELSE '{}' END::text[],
    jsonb_build_array(
      jsonb_build_object('raw', CASE r.n WHEN 21 THEN 4 ELSE 26 + r.n % 7 END, 'name', 'phash', 'risk', CASE r.n WHEN 21 THEN 0.9 ELSE 0 END, 'status', 'COMPLETED'),
      jsonb_build_object('name', 'orb', 'risk', NULL, 'status', 'SKIPPED'),
      CASE WHEN r.n = 23 THEN jsonb_build_object('raw', 3, 'name', 'internet', 'risk', 0.85, 'status', 'COMPLETED')
           ELSE jsonb_build_object('name', 'internet', 'risk', NULL, 'status', 'NOT_AVAILABLE') END),
    CASE r.n
      WHEN 21 THEN jsonb_build_object('match', jsonb_build_object('method', 'phash', 'flipped', false, 'user_id', pg_temp.uid('ta1'), 'report_id', pg_temp.rid(13),
          'same_user', false, 'distance_m', 1650, 'image_index', 0, 'phash_distance', 4, 'time_delta_hours', 120),
        'images_failed', 0, 'nearby_reports', jsonb_build_array(jsonb_build_object('id', pg_temp.rid(13), 'distance_m', 1650)), 'candidates_scanned', 21)
      WHEN 23 THEN jsonb_build_object('web', jsonb_build_object('status', 'COMPLETED', 'cache_hit', false, 'downloaded', 4, 'after_filter', 4, 'gallery_sent', 1, 'vision_candidates', 6),
        'match', jsonb_build_object('method', 'internet', 'flipped', false, 'inliers', NULL, 'page_url', 'https://unsplash.com/photos/recycling-bin',
          'match_type', 'FULL', 'page_title', 'Blue recycling bin – Unsplash', 'source_url', pg_temp.img('1604187351574-c75ca79f5807'),
          'image_index', 0, 'verified_by', 'phash', 'phash_distance', 2),
        'images_failed', 0, 'nearby_reports', '[]'::jsonb, 'candidates_scanned', 9)
      ELSE jsonb_build_object('match', NULL, 'images_failed', 0, 'candidates_scanned', 8 + r.n % 11) END),
  ('TRUST', 'trust@1.0.0',
    CASE WHEN r.n = 23 THEN 0.32 ELSE 0.02 END,
    CASE WHEN r.n = 23 THEN '{TRUST_NOT_LIVE_CAPTURE}' ELSE '{}' END::text[],
    jsonb_build_array(
      jsonb_build_object('raw', CASE WHEN r.n = 23 THEN 1 ELSE 0 END, 'name', 'capture', 'risk', CASE WHEN r.n = 23 THEN 0.6 ELSE 0 END, 'status', 'COMPLETED'),
      jsonb_build_object('raw', 0, 'name', 'reject_history', 'risk', 0.06, 'status', 'COMPLETED'),
      jsonb_build_object('raw', 90 + r.n, 'name', 'account_age', 'risk', 0, 'status', 'COMPLETED')),
    jsonb_build_object('images', jsonb_build_object('live', CASE WHEN r.n = 23 THEN 0 ELSE 1 END, 'gallery', CASE WHEN r.n = 23 THEN 1 ELSE 0 END),
      'rejected90d', 0, 'accountAgeDays', 90 + r.n, 'totalReports90d', 2 + r.n % 5)),
  ('CONTEXT', 'context@1.0.0',
    CASE WHEN r.n = 22 THEN 0.5 ELSE 0 END,
    CASE WHEN r.n = 22 THEN '{CTX_CATEGORY_LOCATION_MISMATCH}' ELSE '{}' END::text[],
    jsonb_build_array(jsonb_build_object('raw', CASE WHEN r.n = 22 THEN NULL ELSE 40 + (r.n * 53) % 300 END, 'name', 'category_fit',
      'risk', CASE WHEN r.n = 22 THEN 0.5 ELSE 0 END, 'status', 'COMPLETED')),
    jsonb_build_object('rule', 'NEARBY_PLACE', 'verdict', CASE WHEN r.n = 22 THEN 'MISMATCH' ELSE 'FIT' END, 'cacheHit', r.n % 2 = 0,
      'category', r.cat::text, 'goongCalls', CASE WHEN r.n % 2 = 0 THEN 0 ELSE 1 END, 'rulesVersion', 'category-rules@1.0.0',
      'candidatesChecked', CASE WHEN r.n = 22 THEN 0 ELSE 5 END,
      'nearest', CASE WHEN r.n = 22 THEN NULL ELSE jsonb_build_object('name', split_part(r.addr, ',', 1), 'source', 'autocomplete', 'keyword', lower(split_part(r.addr, ' ', 1)), 'distance_m', 40 + (r.n * 53) % 300) END))
) x(chk, ver, risk, reasons, signals, evidence)
WHERE r.n <> 24;

UPDATE reports rp SET latest_verification_id = ('a3000000-0000-4000-8000-' || lpad(r.n::text, 12, '0'))::uuid,
  duplicate_verification = '[]'::jsonb,
  ai_recommendation = CASE
    WHEN r.n = 21 THEN 'Ảnh gần như trùng khớp với báo cáo "Thùng rác công cộng tràn trên phố đi bộ" (cách 1,65 km). Đề nghị kiểm duyệt viên đối chiếu trước khi duyệt.'
    WHEN r.n = 22 THEN 'Ảnh hợp lệ và chụp trực tiếp, nhưng không tìm thấy kênh rạch trong bán kính kiểm tra so với danh mục "Kênh rạch". Đề nghị kiểm tra lại vị trí.'
    WHEN r.n = 23 THEN 'Ảnh trùng hoàn toàn với ảnh đã đăng trên Internet và được tải lên từ thư viện. Đề xuất từ chối.'
    WHEN r.n = 24 THEN NULL
    ELSE 'Ảnh chụp trực tiếp tại hiện trường, phát hiện ' || (3 + r.sev * 2) || ' vật thể rác (' ||
      CASE WHEN 'HAZARDOUS' = ANY (r.wt) THEN 'có rác nguy hại' WHEN 'CONSTRUCTION' = ANY (r.wt) THEN 'chủ yếu xà bần và rác sinh hoạt' ELSE 'chủ yếu nhựa và túi nilon' END ||
      '). Không trùng báo cáo nào gần đây, vị trí phù hợp danh mục. Đề xuất duyệt.' END
FROM r WHERE rp.id = pg_temp.rid(r.n);

INSERT INTO ai_analysis_logs (id, report_id, report_media_file_id, media_id, detections, created_by, updated_by, processed_at, created_at, updated_at)
SELECT gen_random_uuid(), pg_temp.rid(n), ('a2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('a1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  3 + sev * 2, pg_temp.uid(k), pg_temp.uid(k), rp.created_at + interval '40 seconds', rp.created_at + interval '40 seconds', rp.created_at + interval '40 seconds'
FROM r JOIN reports rp ON rp.id = pg_temp.rid(r.n) WHERE r.n <> 24;

-- ───────────── Shift results of the completed campaigns ─────────────
-- Report → after photo (before photo is the report's own image).
CREATE TEMP TABLE done(n int, camp int, st text, after text);
INSERT INTO done VALUES (1, 1, 'cleaned', '1532996122724-e3c354a0b15b'), (2, 1, 'partial', '1604187351574-c75ca79f5807'),
  (3, 2, 'cleaned', '1618477461853-cf6ed80faba5'), (4, 2, 'cleaned', '1559825481-12a05cc00344');

INSERT INTO campaign_shift_attendance_sessions (id, campaign_id, shift_id, opened_by, opened_at, expires_at, closed_at, closed_by)
SELECT gen_random_uuid(), s.campaign_id, s.id, pg_temp.uid('ngoc'), s.start_at - interval '15 minutes', s.end_at,
  CASE WHEN s.campaign_id <> pg_temp.cid(3) THEN s.end_at END, CASE WHEN s.campaign_id <> pg_temp.cid(3) THEN pg_temp.uid('ngoc') END
FROM campaign_shifts s WHERE s.campaign_id IN (pg_temp.cid(1), pg_temp.cid(2), pg_temp.cid(3));
UPDATE campaign_shift_attendances a SET session_id = ss.id, check_out_method = 'scan' FROM campaign_shift_attendance_sessions ss WHERE ss.shift_id = a.shift_id;

-- The running campaign: four volunteers already checked in.
INSERT INTO campaign_shift_attendances (id, campaign_id, shift_id, user_id, check_in_at, check_in_latitude, check_in_longitude, check_in_accuracy,
  check_in_distance_m, pre_registered, session_id, updated_at)
SELECT gen_random_uuid(), r.campaign_id, r.shift_id, r.user_id, s.start_at + (row_number() OVER ()) * interval '4 minutes',
  10.8015 + random() * 0.0004, 106.6990 + random() * 0.0004, 12, 18 + (row_number() OVER ()) * 6, true, ss.id, now()
FROM campaign_shift_registrations r JOIN campaign_shifts s ON s.id = r.shift_id JOIN campaign_shift_attendance_sessions ss ON ss.shift_id = s.id
WHERE r.campaign_id = pg_temp.cid(3) AND r.user_id <> pg_temp.uid('m2');

INSERT INTO campaign_shift_results (id, campaign_id, shift_id, description, waste_bags, waste_kg, submitted_by, submitted_at, updated_at)
SELECT ('c4000000-0000-4000-8000-' || lpad(c.n::text, 12, '0'))::uuid, s.campaign_id, s.id,
  CASE c.n WHEN 1 THEN 'Vớt rác nổi dọc 800m bờ kè Hoàng Sa, dọn sạch xà bần dưới chân cầu Lê Văn Sỹ. Rác đã phân loại: nhựa giao cho điểm tái chế, xà bần chờ xe phường chở đi.'
           ELSE 'Nhặt rác dọc 1,2 km bãi biển 30/4 và Đông Hòa. Lưới cá được gom riêng để tái chế, thuỷ tinh vỡ đóng thùng an toàn.' END,
  CASE c.n WHEN 1 THEN 42 ELSE 27 END, CASE c.n WHEN 1 THEN 315.5 ELSE 186 END,
  pg_temp.uid('ngoc'), s.end_at + interval '1 hour', s.end_at + interval '1 hour'
FROM campaign_shifts s JOIN c ON pg_temp.cid(c.n) = s.campaign_id WHERE c.n IN (1, 2);

INSERT INTO campaign_shift_result_reports (id, result_id, report_id, status, before_urls, after_urls)
SELECT gen_random_uuid(), ('c4000000-0000-4000-8000-' || lpad(d.camp::text, 12, '0'))::uuid, pg_temp.rid(d.n), d.st,
  ARRAY[pg_temp.img(r.img)], ARRAY[pg_temp.img(d.after)]
FROM done d JOIN r ON r.n = d.n;

INSERT INTO campaign_shift_media (id, campaign_id, shift_id, url, kind, uploaded_by, included_in_result, created_at)
SELECT gen_random_uuid(), s.campaign_id, s.id, pg_temp.img(m.img), 'image', pg_temp.uid(m.k), m.inc, s.end_at - m.ord * interval '20 minutes'
FROM campaign_shifts s JOIN (VALUES
  (1, '1618477461853-cf6ed80faba5', 'ngoc', true, 1), (1, '1595278069441-2cf29f8005a4', 'ta1', true, 2), (1, '1532996122724-e3c354a0b15b', 'mobile', true, 3), (1, '1611284446314-60a58ac0deb9', 'm1', false, 4),
  (2, '1559825481-12a05cc00344', 'ngoc', true, 1), (2, '1530587191325-3db32d826c18', 'ta2', true, 2), (2, '1618477461853-cf6ed80faba5', 'm2', true, 3),
  (3, '1532996122724-e3c354a0b15b', 'ngoc', false, 1), (3, '1605600659908-0ef719419d41', 't123', false, 2)
) m(camp, img, k, inc, ord) ON s.campaign_id = pg_temp.cid(m.camp);
UPDATE campaign_shift_media SET created_at = now() - interval '20 minutes' WHERE campaign_id = pg_temp.cid(3);

INSERT INTO campaign_completion_reports (id, campaign_id, report_id, status, before_urls, after_urls, submitted_at)
SELECT gen_random_uuid(), pg_temp.cid(d.camp), pg_temp.rid(d.n), d.st, ARRAY[pg_temp.img(r.img)], ARRAY[pg_temp.img(d.after)], cp.completion_submitted_at
FROM done d JOIN r ON r.n = d.n JOIN campaigns cp ON cp.id = pg_temp.cid(d.camp);

INSERT INTO result_photo_checks (id, campaign_id, shift_id, report_id, side, url, uploaded_by, uploaded_at, sha256, exif_taken_at, exif_lat, exif_lng,
  camera_model, pin_lat, pin_lng, time_check, exif_location_check, pin_check, level, pin_distance_m, exif_distance_m)
SELECT gen_random_uuid(), s.campaign_id, s.id, pg_temp.rid(d.n), side.v, CASE side.v WHEN 'before' THEN pg_temp.img(r.img) ELSE pg_temp.img(d.after) END,
  pg_temp.uid('ngoc'), s.end_at + interval '50 minutes', encode(sha256(convert_to(d.n || side.v, 'UTF8')), 'hex'),
  CASE side.v WHEN 'before' THEN s.start_at + interval '10 minutes' ELSE s.end_at - interval '15 minutes' END,
  r.lat + 0.00005, r.lng + 0.00005, 'iPhone 15', r.lat, r.lng, 'pass', 'pass', 'pass', 'pass', 0, 7
FROM done d JOIN r ON r.n = d.n JOIN campaign_shifts s ON s.campaign_id = pg_temp.cid(d.camp) CROSS JOIN (VALUES ('before'), ('after')) side(v);

INSERT INTO meeting_point_verifications (id, campaign_id, meeting_point_id, round, status, report_ids, reporter_ids, layer1_level, layer1, score,
  window_ends_at, decided_at, decision_code, created_at, updated_at)
SELECT ('c5000000-0000-4000-8000-' || lpad(cp.n::text, 12, '0'))::uuid, pg_temp.cid(cp.n), ('c1000000-0000-4000-8000-' || lpad(cp.n::text, 12, '0'))::uuid, 1, 'verified',
  array_agg(pg_temp.rid(d.n) ORDER BY d.n), array_agg(DISTINCT pg_temp.uid(r.k)), 'pass',
  jsonb_agg(jsonb_build_object('level', 'pass', 'issues', '[]'::jsonb, 'reportId', pg_temp.rid(d.n),
    'afterUrls', jsonb_build_array(pg_temp.img(d.after)), 'beforeUrls', jsonb_build_array(pg_temp.img(r.img))) ORDER BY d.n),
  13, cm.completion_submitted_at + interval '1 day', cm.completion_submitted_at + interval '1 day', 'score', cm.completion_submitted_at, cm.completion_submitted_at + interval '1 day'
FROM done d JOIN r ON r.n = d.n JOIN c cp ON cp.n = d.camp JOIN campaigns cm ON cm.id = pg_temp.cid(cp.n)
GROUP BY cp.n, cm.completion_submitted_at;

INSERT INTO meeting_point_votes (id, verification_id, user_id, value, weight, weight_reason, latitude, longitude, accuracy, distance_m, note, created_at, updated_at)
SELECT gen_random_uuid(), ('c5000000-0000-4000-8000-' || lpad(v.camp::text, 12, '0'))::uuid, pg_temp.uid(v.k), 1, v.w, v.why, c.lat, c.lng, 15, v.dist, v.note,
  cm.completion_submitted_at + interval '3 hours', cm.completion_submitted_at + interval '3 hours'
FROM (VALUES (1, 'ta1', 10, 'reporter', 30, 'Đoạn kênh sạch hẳn, cảm ơn các bạn!'), (1, 't123', 3, 'on_site', 45, NULL),
             (2, 'ta2', 10, 'reporter', 25, 'Bãi biển sạch đẹp trở lại.'), (2, 'mobile', 3, 'on_site', 60, NULL)) v(camp, k, w, why, dist, note)
JOIN c ON c.n = v.camp JOIN campaigns cm ON cm.id = pg_temp.cid(v.camp);

-- ───────────── SOS ─────────────
INSERT INTO sos (campaign_id, type, details, state, content, content_vi, phone, address, detail_address, photo_urls, shift_id, meeting_point_id, reporter_role,
  latitude, longitude, expires_at, owner_notified_at, radius_km, resolved_by, resolved_at, resolution_code, resolution_note, status, created_by, updated_by, created_at, updated_at)
SELECT pg_temp.cid(x.camp), x.type, x.details::jsonb, x.state, x.content, x.content, '0901234567', c.addr, c.addr, x.photos, s.id, s.meeting_point_id, x.role,
  c.lat + 0.0003, c.lng + 0.0002, CASE WHEN x.type = 'manpower' THEN s.end_at END, CASE WHEN x.type = 'medical' THEN s.start_at + x.at END, 3,
  CASE WHEN x.state = 'resolved' THEN pg_temp.uid('ngoc') END, CASE WHEN x.state = 'resolved' THEN s.start_at + x.at + interval '25 minutes' END,
  x.code, x.note, CASE WHEN x.state = 'resolved' THEN 17 ELSE 1 END, pg_temp.uid(x.k), pg_temp.uid(x.k), s.start_at + x.at, s.start_at + x.at
FROM (VALUES
  (3, 'manpower', '{"tools": ["bags", "gloves"], "toolsNote": null, "peopleNeeded": 3}', 'helping', 'Hẻm sau chợ nhiều rác hơn dự kiến, cần thêm 3 người kèm bao tải và găng tay.', '{}'::text[], 'leader', 'ngoc', interval '30 minutes', NULL, NULL),
  (3, 'hazard', '{"hazardKinds": ["needles", "other"]}', 'resolved', 'Phát hiện kim tiêm và mảnh kính vỡ gần cổng chợ, đã khoanh vùng.', ARRAY[pg_temp.img('1611284446314-60a58ac0deb9')], 'volunteer', 't123', interval '10 minutes', 'handled', 'Đã thu gom vào hộp đựng vật sắc nhọn và bàn giao trạm y tế phường.'),
  (1, 'medical', '{"affected": 1, "consciousness": "conscious"}', 'resolved', 'Một bạn tình nguyện viên bị say nắng nhẹ, đang nghỉ trong bóng râm.', '{}'::text[], 'volunteer', 'mobile', interval '2 hours', 'handled', 'Đã sơ cứu, bạn ấy ổn và nghỉ hết ca.')
) x(camp, type, details, state, content, photos, role, k, at, code, note)
JOIN c ON c.n = x.camp JOIN campaign_shifts s ON s.campaign_id = pg_temp.cid(x.camp);

INSERT INTO sos_responders (id, sos_id, user_id, status, distance_m, arrived_at, created_at, updated_at)
SELECT gen_random_uuid(), so.id, pg_temp.uid(x.k), x.st, x.dist, CASE WHEN x.st = 'arrived' THEN so.created_at + interval '8 minutes' END, so.created_at + interval '2 minutes', now()
FROM sos so JOIN (VALUES ('manpower', 'ta1', 'on_the_way', 350), ('manpower', 'm1', 'arrived', 0), ('hazard', 'ngoc', 'arrived', 0), ('medical', 'ngoc', 'arrived', 0)) x(type, k, st, dist)
  ON x.type = so.type;

INSERT INTO sos_deliveries (id, sos_id, user_id, tier, kind, created_at)
SELECT gen_random_uuid(), so.id, r.user_id, 0, 'SOS_TEAM_ALERT', so.created_at
FROM sos so JOIN campaign_shift_registrations r ON r.shift_id = so.shift_id AND r.user_id <> so.created_by
UNION ALL
SELECT gen_random_uuid(), so.id, pg_temp.uid('owner'), 0, 'SOS_TEAM_ALERT', so.created_at FROM sos so
UNION ALL
SELECT gen_random_uuid(), so.id, pg_temp.uid('ta2'), 1, 'SOS_HELP_INVITE', so.created_at + interval '1 minute' FROM sos so WHERE so.type = 'manpower';

COMMIT;
