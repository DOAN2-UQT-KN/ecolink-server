# UC02 – Lập kế hoạch chiến dịch dựa trên dự báo

Actor: tổ chức (thành viên có quyền `CAMPAIGN_CREATE`). Mục tiêu: biết nên dọn khu vực nào trước khi tạo chiến dịch.
Branch: `feat/uc02-campaign-planning` (DA2-backend + ecolink-client), cắt từ `feat/grid-cells`
(backend đã rebase lên `6d764c77`, có helper chung `src/modules/risk_cell/risk-tier.ts`).

> **Bản sửa 2** (bổ sung đã được duyệt qua session điều phối): dùng `riskTier` 3 mức; nút [Đề nghị xác minh];
> bảng `campaign_area_suggestions` để đếm chiến dịch khởi tạo từ gợi ý AI.

## Điều đã xác minh trong code

- Báo cáo "còn trống" = `status = TODO (12)`, `campaign_id IS NULL`, `deleted_at IS NULL`
  (`campaign-lifecycle.service.ts` `assertReportsSelectable`, `submit`). Bản nháp chỉ ghi nhớ báo cáo trên meeting point;
  báo cáo bị giữ (`campaign_id`, `INPROCESS`) khi nộp. Không đổi logic này.
- Luật ≥48 h, một báo cáo/một chiến dịch, bán kính meeting point… nằm ở `campaign-submit-validation.ts` — không đụng.
- `severity_level` 1..5 (nullable). `moderated_at` = lúc duyệt.
- Lưới 100 m và 250 m cùng gốc UTM 48N nhưng 250 không chia hết cho 100 → ô 100 m có thể vắt qua hai ô 250 m.
  Vì vậy: **báo cáo** gom theo `grid_cell_key(report.lat, report.lng, 250)` (chính xác); **grid_cells** (ngày dọn) gom
  theo `grid_cell_key(center_lat, center_lng, 250)` như yêu cầu (xấp xỉ, đủ cho "lần dọn gần nhất").
- Client: form `react-hook-form`, i18n `react-i18next` (`i18n/locales/{en,vi}/common.json`), bảng `components/ui/table.tsx`.
  `useAddressPicker` giữ `position` riêng, chỉ hydrate một lần → đổi lat/lng trong form **không** di chuyển bản đồ;
  cần thêm đồng bộ.

## Backend (incident-service)

Module mới `src/modules/campaign_planning/` (không đụng file của UC01/UC03):

| File | Nội dung |
|---|---|
| `area-suggestion.ts` | Hàm thuần: phân loại hành động + điểm xếp hạng + `buildAreaSuggestions(rows, ctx)` |
| `area-suggestion.repository.ts` | 3 truy vấn SQL thô (báo cáo trống, risk cells, grid cells) + ngưỡng "nguy cơ cao" |
| `area-suggestion.service.ts` | Kiểm quyền, gọi repo, gộp |
| `area-suggestion.controller.ts` | express-validator + `sendSuccess` |
| `__tests__/area-suggestion.test.ts` | Unit test hàm thuần |

Route (thêm vào `campaign.routes.ts`, **trước** `/:id`):
`GET /api/v1/campaigns/area-suggestions?organizationId&latitude&longitude&radiusKm=5(≤15)&limit=20(≤50)&campaignId?`
- Quyền: `campaignEligibilityService.get(...)`; `hidden` → 403 (cần `CAMPAIGN_CREATE`). Không cần org verified.
- `campaignId` (tuỳ chọn, chiến dịch đang sửa): báo cáo nó đang giữ cũng tính là "trống" (giống `assertReportsSelectable`).
- Endpoint gợi ý không cần migration (migration duy nhất là bảng ghi nhận bên dưới). Nếu không có run active → `risk = null`, vẫn trả khu vực có báo cáo.

Truy vấn (bán kính quanh tâm, PostGIS `ST_DWithin` trên geography):
1. Báo cáo trống → nhóm theo ô 250 m: `count`, `max(severity)`, `min(coalesce(moderated_at, created_at))`, `array_agg(id)`, tâm trung bình.
2. `risk_cells` của run active trong bán kính.
3. `grid_cells` trong bán kính → nhóm theo ô 250 m: `max(last_cleaned_at)`, `sum(cleanup_count)`, `sum(submitted_count)`.
4. Mức nguy cơ = `riskTier(risk, await activeRiskThresholds())` từ `risk_cell/risk-tier.ts` (high ≥ p90, medium ≥ p50 của run active, có cache). Không tự tính ngưỡng riêng.

Tập khu vực trả về = ô có báo cáo trống ∪ ô nguy cơ cao ∪ ô có lịch sử (từng có báo cáo/đã dọn). Ô nguy cơ thấp, chưa từng có gì: bỏ (vô số).

Hành động gợi ý (theo thứ tự ưu tiên):

| Điều kiện | `suggestedAction` | Hiển thị |
|---|---|---|
| có báo cáo trống + nguy cơ cao | `PRIORITIZE_CAMPAIGN` | Ưu tiên tổ chức chiến dịch |
| có báo cáo trống + nguy cơ trung bình/thấp/không có | `HANDLE_EXISTING` | Xử lý điểm hiện hữu |
| không có báo cáo + vừa dọn (≤30 ngày) + nguy cơ cao | `MONITOR_RECONTAMINATION` | Theo dõi tái ô nhiễm |
| không có báo cáo + nguy cơ cao | `INVITE_VERIFICATION` | Mời cộng đồng xác minh |
| còn lại | `KEEP_MONITORING` | Tiếp tục theo dõi |

("nhiều điểm rác" hiểu là ≥1 báo cáo trống, vì phần bù là "chưa có điểm rác". "Nguy cơ cao" trong bảng = `high`; `medium` xử lý như thấp khi chọn hành động, chỉ khác ở điểm thưởng.)

Xếp hạng:
- Tầng 1: khu có báo cáo trống (tổ chức chỉ chọn được báo cáo); tầng 2: khu không có, xếp theo risk rồi khoảng cách.
- Trong tầng 1: `score = mức nghiêm trọng (max severity, null=3) + số báo cáo (log) + thời gian chờ (≤60 ngày) − khoảng cách (chuẩn hoá theo bán kính) + thưởng nguy cơ (high > medium > low = 0)`.
  Nguy cơ chỉ **cộng** (không nhân, không trừ) và thưởng < 1 bậc severity → nguy cơ thấp không bao giờ đẩy một bãi rác nghiêm trọng xuống. Có unit test cho bất biến này.

Phản hồi (snake_case qua middleware):
```
{ model_version, grid_size_m, areas: [{ cell_key, center_lat, center_lng, distance_km,
  risk_level: 'high'|'medium'|'low'|null, free_report_count, max_severity, waiting_since, report_ids,
  last_cleaned_at, suggested_action, score }] }
```
Không trả `risk` dạng % (chỉ `risk_level`). AI không tạo điểm rác: endpoint chỉ đọc.

### Ghi nhận chiến dịch khởi tạo từ gợi ý (CampaignForecast)

Migration `20261222200000_campaign_area_suggestions`, model mới **thêm vào cuối** `schema.prisma`:
```
model CampaignAreaSuggestion {   // @@map("campaign_area_suggestions")
  campaignId      String   @db.Uuid      // FK campaigns, onDelete Cascade
  cellKey         String   @db.VarChar(48)
  version         String?  @db.VarChar(40)  // run active lúc đó; null nếu chưa có run
  suggestedAction String   @db.VarChar(32)
  riskLevel       String?  @db.VarChar(8)
  createdAt       DateTime @default(now())
  @@id([campaignId, cellKey])
}
```
`POST /api/v1/campaigns/:id/area-suggestions { cell_key }` — chỉ người quản lý chiến dịch. Server **tự tính lại**
`version`, `risk_level`, `suggested_action` của ô đó lúc ghi (không tin giá trị client gửi); upsert theo `(campaign_id, cell_key)`
(lần ghi đầu giữ nguyên ảnh chụp). Client gọi sau khi lưu nháp/nộp thành công, cho mỗi khu đã chọn từ bảng gợi ý.
Không đổi DTO tạo/sửa chiến dịch, không đổi luật BR-110/BR-169/≥48 h. Đếm "số chiến dịch khởi tạo từ gợi ý AI" =
`SELECT count(DISTINCT campaign_id) FROM campaign_area_suggestions` (có thể lọc theo trạng thái chiến dịch).

## Client (ecolink-client)

- `apis/campaign/getAreaSuggestions.ts` + model (theo mẫu `useGet`).
- `campaigns/create/_components/AreaSuggestions.tsx`: khối thu gọn "Gợi ý khu vực" trong mỗi meeting point (trên bản đồ/danh sách điểm rác).
  Tâm tìm kiếm = vị trí meeting point lúc mở (cố định, có nút "Tìm quanh vị trí hiện tại"), chọn bán kính 2/5/10 km.
  Cột: Khu vực (khoảng cách), Điểm rác trống, Mức nghiêm trọng, Chờ từ, Nguy cơ (Cao / Trung bình / Thấp / Chưa có dự báo — chữ, không %), Lần dọn gần nhất, Gợi ý.
- Chọn một khu có báo cáo → đặt lat/lng của meeting point vào tâm các báo cáo trống và `radius_km` đủ phủ ô (giữ nếu đã lớn hơn).
  Bản đồ di chuyển (thêm effect đồng bộ form→`position` trong `useAddressPicker`, có reverse geocode địa chỉ),
  `IncidentList` tự tải lại báo cáo trong bán kính, người tổ chức chọn như hiện tại. Khu không có báo cáo: không chọn được làm khu dọn.
- Khu `INVITE_VERIFICATION` (chưa có report, nguy cơ cao — như dòng "Hồ Đá"): nút **[Đề nghị xác minh]** gọi
  `POST /api/v1/risk-sites/verification-requests { cell_key, organization_id }` (organization_id bắt buộc = tổ chức đang tạo chiến dịch, đã chốt với UC01), sau khi gọi thành công hiện "Đã đề nghị" (nhớ theo cell_key trong phiên;
  nếu API trả trạng thái đã đề nghị thì dùng luôn). **Endpoint này do UC01 làm (`feat/uc01-verify-forecast`); nút chỉ chạy được sau khi merge UC01** —
  trước đó gọi sẽ lỗi 404 và hiện thông báo lỗi chung.
- Khu đã chọn được nhớ trong form state (không gửi lên DTO chiến dịch); sau khi lưu/nộp thành công, `useCampaignPersist` gọi
  `POST /campaigns/:id/area-suggestions` cho từng khu (lỗi ghi nhận không chặn việc lưu).
- Chuỗi mới vào `i18n/locales/{vi,en}/common.json`.

## DB cục bộ

`incidentdb_uc02` trên `postgres-postgis:5433` + `CREATE EXTENSION postgis`, `DATABASE_URL` trong `.env` của worktree,
`prisma migrate deploy`, `npm run risk-cells:import -- …/risk_grid.csv hcm-2026-11-08 --grid-size 250 --activate`, seed vài báo cáo để thử SQL.

## Kiểm tra

1. `npx tsc --noEmit`, `npm test` (incident-service) — gồm test hành động (3 mức nguy cơ) + bất biến xếp hạng.
   `prisma migrate deploy` trên `incidentdb_uc02` áp được migration mới.
2. Gọi thử SQL/endpoint trên `incidentdb_uc02`.
3. `npm run build` + lint (ecolink-client).
4. Commit trên cả hai branch, không push.

## Ngoài phạm vi
- Không đổi luật nộp/giữ báo cáo, không hiển thị điểm risk dạng phần trăm.
- Không làm backend của "Đề nghị xác minh" (thuộc UC01).
