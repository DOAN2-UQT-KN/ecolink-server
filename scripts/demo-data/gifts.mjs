// Gift catalogue, its stock and a few redemptions. Sponsors are fictional.
// Dates are Vietnam time (UTC+7); a missing year means 2026.
export const sources = [
  ['ecolink', 'Kho quà EcoLink', 'ECOLINK', 'Bộ phận quà tặng', '10-12 09:00'],
  ['nhanh', 'Vườn ươm Nhánh Nhỏ', 'DONATION', 'Chị Hoa', '10-14 14:20'],
  ['mocnhien', 'Tiệm đồ thủ công Mộc Nhiên', 'SPONSOR', 'Anh Vũ', '10-15 10:45'],
];

// batches: [source, quantity, unit value (VND), received, expires or null]
export const gifts = [
  { key: 'seedling', image: 'f92c6b51', points: 15, vi: ['Bộ 3 cây rau giống', 'Ba bầu cây rau giống khỏe, đã quen nắng, chỉ cần sang chậu và tưới mỗi ngày.'], en: ['Set of 3 vegetable seedlings', 'Three healthy, sun-hardened vegetable seedlings. Just repot and water daily.'], batches: [['nhanh', 40, 25000, '12-08 09:00', '2027-02-10 23:59']] },
  { key: 'compost', image: 'eeccc379', points: 15, vi: ['Phân trùn quế 2 kg', 'Phân trùn quế tơi mịn, không mùi, hợp với cây trồng chậu trên ban công.'], en: ['Worm compost 2 kg', 'Fine, odourless worm compost for balcony pots.'], batches: [['nhanh', 60, 30000, '10-20 09:30', null]] },
  { key: 'coleus', image: '2d6ed770', points: 25, vi: ['Chậu tía tô cảnh', 'Cây tía tô cảnh lá tím viền xanh trong chậu đất nung, dễ chăm, ưa nắng nhẹ.'], en: ['Potted coleus', 'A coleus with purple leaves and green edges in a clay pot. Easy to care for, likes gentle sun.'], batches: [['nhanh', 15, 55000, '11-16 08:15', null]] },
  { key: 'netbag', image: 'a42479a4', points: 30, vi: ['Túi lưới móc tay', 'Túi cotton móc tay, co giãn tốt, đựng rau củ đi chợ thay cho túi nilon.'], en: ['Hand-crocheted net bag', 'Stretchy hand-crocheted cotton bag for fruit and vegetables instead of plastic bags.'], batches: [['mocnhien', 20, 85000, '10-22 15:00', null]] },
  { key: 'coffee', image: '61ffab3b', points: 35, vi: ['Cà phê rang mộc 250 g', 'Cà phê hạt rang mộc, đóng trong túi giấy, có thể xay theo yêu cầu.'], en: ['Plain-roasted coffee 250 g', 'Whole bean coffee roasted without additives, in a paper bag. Can be ground on request.'], batches: [['ecolink', 30, 90000, '11-02 10:00', '2027-05-01 23:59'], ['ecolink', 20, 92000, '12-15 10:00', '2027-06-15 23:59']] },
  { key: 'tote', image: '2e13173f', points: 40, vi: ['Túi vải canvas dày', 'Túi canvas dày quai dài, có nắp gập, đi làm hay đi chợ đều tiện.'], en: ['Heavy canvas tote', 'Thick canvas tote with long handles and a fold-over flap, for work or the market.'], batches: [['ecolink', 25, 120000, '10-25 09:00', null]] },
  { key: 'phin', image: '6308d90d', points: 45, vi: ['Phin pha cà phê inox', 'Phin inox dùng nhiều năm, không cần giấy lọc dùng một lần.'], en: ['Stainless steel phin filter', 'A Vietnamese coffee filter that lasts for years, no disposable paper needed.'], batches: [['ecolink', 18, 65000, '11-05 13:30', null]] },
  { key: 'basket', image: '2e8ad0c9', points: 80, vi: ['Giỏ đan thủ công', 'Giỏ xách đan tay chắc chắn, mỗi chiếc có hoa văn hơi khác nhau.'], en: ['Hand-woven basket', 'A sturdy hand-woven shopping basket; every piece has a slightly different pattern.'], batches: [['mocnhien', 3, 220000, '11-12 16:10', null]] },
  { key: 'flask', image: '46d066a8', points: 120, vi: ['Bình giữ nhiệt inox 500 ml', 'Bình inox hai lớp giữ nóng, giữ lạnh cả ngày, thay cho chai nhựa dùng một lần.'], en: ['Stainless steel flask 500 ml', 'Double-walled flask that keeps drinks hot or cold all day and replaces single-use bottles.'], batches: [['ecolink', 10, 260000, '11-20 11:00', null]] },
];

// status: DELIVERED | SHIPPED | PROCESSING
export const redemptions = [
  { user: 'khoa', gift: 'coffee', quantity: 1, at: '12-17 12:40', status: 'DELIVERED', shipped: '12-18 15:10', delivered: '12-20 10:25', code: 'EL-D7K2M9QA', address: 'Phường Bình Thạnh, TP. Hồ Chí Minh' },
  { user: 'mai', gift: 'compost', quantity: 2, at: '12-23 20:15', status: 'SHIPPED', shipped: '12-25 09:40', code: 'EL-P4W8N3TX', address: 'Xã Xuân Thới Sơn, TP. Hồ Chí Minh' },
  { user: 'hai', gift: 'tote', quantity: 1, at: '12-27 21:30', status: 'PROCESSING', code: 'EL-H6R5D2VY', address: 'Phường Nhiêu Lộc, TP. Hồ Chí Minh' },
];
