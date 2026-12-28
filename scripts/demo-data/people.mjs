// Users and organizations. All names, organizations and addresses are fictional.
// Dates are Vietnam time (UTC+7); a missing year means 2026.

// key, name, gender, date of birth, joined, avatar image (or null), bio
export const users = [
  // organization owners
  ['khanh', 'Nguyễn Minh Khánh', 'male', '1991-04-12', '09-20 09:15', 'eda8d333', 'Dân quận 3, sáng nào cũng chạy bộ dọc kênh Nhiêu Lộc.'],
  ['thao', 'Trần Thị Phương Thảo', 'female', '1988-08-03', '09-22 20:10', 'a9dcf199', 'Lớn lên ở Long Hải, mong bãi biển quê mình sạch như hồi nhỏ.'],
  ['duc', 'Lê Hoàng Đức', 'male', '1985-11-27', '09-25 08:40', null, 'Kỹ sư môi trường, mê chèo SUP trên sông Sài Gòn.'],
  ['vy', 'Phạm Ngọc Tường Vy', 'female', '1994-02-18', '09-26 12:05', null, 'Bán đồ gốm ở Chợ Lớn, cuối tuần đi vớt rác kênh.'],
  ['phuc', 'Võ Thành Phúc', 'male', '2004-06-09', '09-28 21:30', null, 'Sinh viên năm ba, thích mấy việc tay chân ngoài trời.'],
  ['huong', 'Đặng Thu Hương', 'female', '1990-12-01', '10-01 07:50', null, 'Làm du lịch sinh thái ở Cần Giờ.'],
  ['long', 'Huỳnh Bảo Long', 'male', '1987-05-22', '10-02 10:20', null, 'Thu gom và tái chế nhựa ở Thủ Dầu Một.'],
  ['my', 'Bùi Diễm My', 'female', '1993-09-14', '10-03 19:00', '6f4007af', 'Giáo viên tiểu học, nhà gần kênh Nước Đen.'],
  // campaign managers
  ['tuan', 'Đỗ Anh Tuấn', 'male', '1996-01-30', '10-04 08:00', null, 'Phụ trách hậu cần, lúc nào cũng có sẵn bao tay dự phòng.'],
  ['lan', 'Ngô Thị Lan', 'female', '1992-07-07', '10-05 13:25', '7e317e26', null],
  ['quang', 'Hồ Nhật Quang', 'male', '1998-03-16', '10-05 18:45', null, null],
  ['tram', 'Dương Bảo Trâm', 'female', '1997-10-25', '10-06 09:35', null, 'Điều phối tình nguyện viên khu Chợ Lớn.'],
  // residents and volunteers
  ['hai', 'Lý Thanh Hải', 'male', '1979-02-11', '10-07 06:30', null, 'Chạy xe công nghệ, thấy rác ở đâu là chụp ở đó.'],
  ['nhi', 'Phan Yến Nhi', 'female', '2002-05-19', '10-08 22:15', null, null],
  ['son', 'Trương Công Sơn', 'male', '1983-08-28', '10-09 07:20', null, 'Đi biển là chính, sửa ghe là phụ.'],
  ['mai', 'Lâm Xuân Mai', 'female', '1995-01-05', '10-10 11:40', null, null],
  ['khoa', 'Đinh Đăng Khoa', 'male', '2000-11-11', '10-10 17:55', 'f0997642', 'Nhà ở Bình Thạnh, hay đạp xe quanh Thanh Đa.'],
  ['hanh', 'Tạ Mỹ Hạnh', 'female', '1989-04-23', '10-11 08:10', null, null],
  ['binh', 'Cao Văn Bình', 'male', '1968-06-17', '10-12 15:30', null, 'Về hưu, làm tổ trưởng dân phố.'],
  ['thu', 'Châu Anh Thư', 'female', '1999-09-09', '10-12 20:45', null, null],
  ['nam', 'Mai Hoài Nam', 'male', '1994-12-20', '10-13 09:05', null, null],
  ['lien', 'Kiều Thị Liên', 'female', '1975-03-08', '10-14 06:50', null, 'Buôn bán nhỏ ở chợ, ghét nhất là nước cống tràn.'],
  // a new account whose two copied photos get rejected automatically
  ['khai', 'Vũ Quốc Khải', 'male', '2005-02-02', '12-17 21:10', null, null],
];

// `members` are ordinary members; the owner is added on top. verified = Blue Tick.
export const orgs = [
  {
    key: 'dongkenh', name: 'Câu lạc bộ Dòng Kênh Trong', type: 'CLUB', verified: true, owner: 'khanh', managers: ['tuan'], members: ['quang'],
    logo: 'logo-tree', cover: 'cda55423', joined: '10-06 09:00', address: 'Đường Trường Sa, phường Nhiêu Lộc, TP. Hồ Chí Minh', lat: 10.7868, lng: 106.6825,
    vi: 'Nhóm cư dân sống dọc kênh Nhiêu Lộc – Thị Nghè, bắt đầu từ vài người rủ nhau nhặt rác sau giờ chạy bộ.\nMỗi tháng chúng tôi tổ chức ít nhất một buổi vớt rác, dọn bờ kè và nhắc hàng quán ven kênh giữ vỉa hè sạch.',
    en: 'Residents along the Nhieu Loc – Thi Nghe canal who started by picking up litter after their morning runs.\nEvery month we run at least one session to clear floating waste, tidy the embankment and remind canal-side shops to keep the pavement clean.',
  },
  {
    key: 'bienlang', name: 'Nhóm Biển Lặng Long Hải', type: 'NGO', verified: true, owner: 'thao', managers: ['lan'], members: ['tuan'],
    logo: 'logo-seaturtle', cover: '98800021', joined: '10-07 10:30', address: 'Đường Hải Trung, xã Long Hải, TP. Hồ Chí Minh', lat: 10.3812, lng: 107.2352,
    vi: 'Người Long Hải dọn biển Long Hải. Nhóm phối hợp với bà con làng chài gom lưới cũ, phao xốp và chai nhựa dạt vào bờ sau mỗi đợt gió mùa.',
    en: 'Long Hai locals cleaning Long Hai beach. We work with fishing families to collect old nets, foam floats and plastic bottles washed ashore after each monsoon spell.',
  },
  {
    key: 'songnuoc', name: 'Nhóm Sông Nước Thanh Đa', type: 'CLUB', verified: false, owner: 'duc', managers: ['quang'], members: ['lan'],
    logo: 'logo-fish', cover: '86957b55', joined: '10-09 14:00', address: 'Đường Bình Quới, phường Bình Quới, TP. Hồ Chí Minh', lat: 10.8171, lng: 106.7202,
    vi: 'Những người chơi SUP, kayak và câu cá quanh bán đảo Thanh Đa. Có thuyền, có vợt, có áo phao nên chúng tôi nhận phần rác nằm dưới nước.',
    en: 'SUP paddlers, kayakers and anglers around the Thanh Da peninsula. We have boats, nets and life jackets, so we take care of the waste that sits in the water.',
  },
  {
    key: 'phokenh', name: 'Câu lạc bộ Phố Kênh Chợ Lớn', type: 'CLUB', verified: true, owner: 'vy', managers: ['tram'], members: ['duc'],
    logo: 'logo-lotus-gold', cover: '00d62a68', joined: '10-10 16:20', address: 'Đường Bãi Sậy, phường Bình Tiên, TP. Hồ Chí Minh', lat: 10.7479, lng: 106.6468,
    vi: 'Câu lạc bộ của các hộ kinh doanh và người trẻ khu Chợ Lớn, lo phần kênh Hàng Bàng, kênh Tẻ và kênh Đôi.\nNgoài dọn rác, nhóm còn vận động tiểu thương gom rác đúng giờ và phân loại bìa carton.',
    en: 'Shop owners and young people of Cho Lon looking after the Hang Bang, Te and Doi canals.\nBesides cleanups, we encourage market traders to put waste out on time and to sort cardboard.',
  },
  {
    key: 'baloxanh', name: 'Nhóm sinh viên Ba Lô Xanh', type: 'CLUB', verified: false, owner: 'phuc', managers: ['quang'], members: ['tram'],
    logo: 'logo-turtle', cover: '2c439909', joined: '10-12 19:30', address: 'Đường Lê Văn Việt, phường Tăng Nhơn Phú, TP. Hồ Chí Minh', lat: 10.8459, lng: 106.7937,
    vi: 'Sinh viên ở trọ khu Thủ Đức, cuối tuần rảnh thì vác ba lô đi dọn rác. Ai cũng tham gia được, không cần kinh nghiệm.',
    en: 'Students renting around Thu Duc who shoulder a backpack and go cleaning at weekends. Anyone can join, no experience needed.',
  },
  {
    key: 'duoccon', name: 'Nhóm Đước Con Cần Giờ', type: 'NGO', verified: true, owner: 'huong', managers: ['lan'], members: ['thao'],
    logo: 'logo-hand', cover: 'fe005dda', joined: '10-14 08:45', address: 'Đường Lương Văn Nho, xã Cần Giờ, TP. Hồ Chí Minh', lat: 10.4102, lng: 106.9531,
    vi: 'Nhóm địa phương giữ sạch bãi biển và rìa rừng ngập mặn Cần Giờ. Rác nhựa mắc vào rễ đước rất khó gom, nên mỗi chuyến chúng tôi luôn cần thêm người.',
    en: 'A local group keeping the beach and mangrove edge of Can Gio clean. Plastic caught in mangrove roots is hard to collect, so every trip needs more hands.',
  },
  {
    key: 'vongdoi', name: 'Vòng Đời Nhựa Thủ Dầu Một', type: 'SOCIAL_ENTERPRISE', verified: true, owner: 'long', managers: ['tuan'], members: ['my'],
    logo: 'logo-lotus-green', cover: '47ecbcbf', joined: '10-15 11:10', address: 'Đường Phan Đình Giót, phường Thủ Dầu Một, TP. Hồ Chí Minh', lat: 10.9768, lng: 106.6588,
    vi: 'Doanh nghiệp xã hội nhỏ chuyên thu gom nhựa cứng để tái chế thành chậu cây. Sau mỗi buổi dọn, phần nhựa sạch được đưa về xưởng, phần còn lại giao đơn vị thu gom.',
    en: 'A small social enterprise that collects hard plastic and recycles it into plant pots. After each cleanup the clean plastic goes to our workshop and the rest to the waste collector.',
  },
  {
    key: 'phonho', name: 'Nhóm Phố Nhỏ Kênh Dài', type: 'CLUB', verified: false, owner: 'my', managers: ['tram'], members: ['phuc'],
    logo: 'logo-bicycle', cover: '65f8fc7f', joined: '10-18 17:00', address: 'Đường Tân Kỳ Tân Quý, phường Bình Hưng Hòa, TP. Hồ Chí Minh', lat: 10.7951, lng: 106.6119,
    vi: 'Phụ huynh, giáo viên và học sinh khu Bình Hưng Hòa cùng dọn những đoạn kênh nhỏ gần trường học.',
    en: 'Parents, teachers and pupils in Binh Hung Hoa clearing the small canal stretches near local schools.',
  },
];
