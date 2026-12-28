// The reports. status: accepted | review | pending | rejected; a report in a campaign gets its
// status from the campaign. `campaign` = key in campaigns.mjs; `after` = result photo of a finished
// campaign. All pictures come from images.json.
const H = 'HOUSEHOLD', C = 'CONSTRUCTION', I = 'INDUSTRIAL', Z = 'HAZARDOUS';
const NEW = 'newly-appeared', OLD = 'long-standing', BACK = 'reappeared';
const HCM = 'TP. Hồ Chí Minh';

export const reports = [
  // ---- Nhiêu Lộc – Thị Nghè canal (completed campaign)
  { n: 1, by: 'hai', at: '10-22 06:42', lat: 10.78745, lng: 106.67139, addr: `Đường Hoàng Sa, phường Nhiêu Lộc, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: BACK, photos: ['223ed42a'], campaign: 'c1', after: '09be5169', result: 'cleaned', votes: 13,
    vi: ['Rác lại dồn thành mảng trên kênh Nhiêu Lộc', 'Đoạn này mới được vớt hồi tháng trước mà giờ túi nilon, hộp xốp lại dồn thành mảng sát bờ kè. Sáng sớm nước ròng mùi rất nặng, người tập thể dục phải né qua bên kia đường.'],
    en: ['Rubbish has piled up again on the Nhieu Loc canal', 'This stretch was cleared only last month, but plastic bags and foam boxes have gathered against the embankment again. At low tide in the early morning the smell is strong and joggers cross to the other side.'] },
  { n: 2, by: 'nhi', at: '10-25 17:20', lat: 10.78625, lng: 106.68110, addr: `Đường Trường Sa, phường Nhiêu Lộc, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 3, cond: NEW, photos: ['127f5db9'], campaign: 'c1', after: '620b07e2', result: 'cleaned', votes: 6,
    vi: ['Lá cây và rác nhựa kẹt ở góc bờ kè Trường Sa', 'Sau mấy trận mưa lớn, lá cây, chai nhựa và một bao rác đen trôi về kẹt ngay góc bờ kè. Hôm qua chưa có, hôm nay đã thành một mảng khoảng 4 mét.'],
    en: ['Leaves and plastic stuck at the corner of the Truong Sa embankment', 'After several heavy rains, leaves, plastic bottles and a black bin bag drifted into the corner of the embankment. It was not there yesterday; today it is a patch about 4 metres wide.'] },
  { n: 3, by: 'hai', at: '10-29 11:05', lat: 10.79358, lng: 106.69753, addr: `Gần cầu Bùi Hữu Nghĩa, phường Tân Định, ${HCM}`, cat: 'WATERWAY', wt: [H, C], sev: 2, cond: OLD, photos: ['cc2ba5c3'], campaign: 'c1', after: '04391b08', result: 'cleaned', votes: 4,
    vi: ['Vật liệu thừa và rác vứt sát mép nước gần cầu Bùi Hữu Nghĩa', 'Có đống đá dăm, bao nilon và khay nhựa bỏ ngay mép nước, để đây từ trước Trung thu đến giờ. Mưa xuống là trôi hết xuống kênh.'],
    en: ['Leftover gravel and litter at the water edge near Bui Huu Nghia bridge', 'A heap of gravel, plastic bags and plastic trays has been left right at the water edge since before the Mid-Autumn Festival. Every rain washes more of it into the canal.'] },

  // ---- Long Hải beach (completed campaign)
  { n: 4, by: 'son', at: '11-08 06:15', lat: 10.3800, lng: 107.2340, addr: `Đường Hai Bà Trưng, xã Long Hải, ${HCM}`, cat: 'BEACH', wt: [H], sev: 3, cond: NEW, photos: ['54c3a38c'], campaign: 'c2', after: 'fd72d3d7', result: 'cleaned', votes: 7,
    vi: ['Chai nhựa và phao xốp dạt thành đống ở bãi Long Hải', 'Gió chướng về mấy hôm nay, chai nhựa, can nhựa, phao xốp dạt vào đầy bãi. Mình gom tạm lại một đống nhưng nhiều quá, một người không mang đi nổi.'],
    en: ['Bottles and foam floats piled up on Long Hai beach', 'With the onshore wind of the last few days, bottles, jerrycans and foam floats have washed up all over the beach. I pulled some into a pile but there is far too much for one person to carry.'] },
  { n: 5, by: 'mai', at: '11-11 16:48', lat: 10.3790, lng: 107.2300, addr: `Đường Hải Trung, xã Long Hải, ${HCM}`, cat: 'BEACH', wt: [H], sev: 4, cond: OLD, photos: ['4782fc75'], campaign: 'c2', after: '2a1a4ce1', result: 'cleaned', votes: 9,
    vi: ['Bãi ghe Hải Trung ngập túi nilon', 'Chỗ ghe đậu gần xóm chài lúc nào cũng đầy túi nilon với quần áo cũ, sóng đánh ra rồi lại tấp vào. Con nít trong xóm vẫn chơi ở đây.'],
    en: ['Boat landing at Hai Trung covered in plastic bags', 'The boat landing next to the fishing hamlet is always full of plastic bags and old clothes; the waves take them out and bring them back. Local children still play here.'] },
  { n: 6, by: 'son', at: '11-15 07:30', lat: 10.3862, lng: 107.2440, addr: `Ấp Hải Tân, xã Long Hải, ${HCM}`, cat: 'BEACH', wt: [H], sev: 5, cond: OLD, photos: ['4da631fa'], campaign: 'c2', after: '356de45b', result: 'partial', votes: 8,
    vi: ['Lớp rác dày phủ kín bãi tàu Hải Tân', 'Rác phủ kín cả bãi chỗ lên xuống tàu, có chỗ dày gần nửa mét, đào xuống vẫn còn. Phải có nhiều người và xe chở mới xử lý được.'],
    en: ['Thick layer of waste covering the Hai Tan boat beach', 'Waste covers the whole boat landing, almost half a metre deep in places, and there is more when you dig. It needs many people and a truck.'] },

  // ---- Thanh Đa canal (completed campaign)
  { n: 7, by: 'khoa', at: '11-18 17:05', lat: 10.81299, lng: 106.71593, addr: `Gần cầu Kinh Thanh Đa, phường Bình Thạnh, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: OLD, photos: ['b7f9eb59'], campaign: 'c3', after: '86957b55', result: 'cleaned', votes: 8,
    vi: ['Rạch nhỏ gần cầu Kinh đen đặc, hai bờ toàn rác', 'Con rạch nhỏ đổ ra kinh Thanh Đa nước đen, hai bên bờ chất đầy bao rác và tấm bạt cũ. Tình trạng này kéo dài cả năm rồi.'],
    en: ['Black creek near Kinh bridge with rubbish on both banks', 'The small creek running into the Thanh Da canal is black, and both banks are piled with rubbish sacks and old tarpaulin. It has been like this for a year.'] },
  { n: 8, by: 'hanh', at: '11-20 08:12', lat: 10.8165, lng: 106.7185, addr: `Đường Bình Quới, phường Bình Quới, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: NEW, photos: ['0fc65683'], campaign: 'c3', after: 'cccfffde', result: 'cleaned', votes: 5,
    vi: ['Ai đó đổ cả xe rác xuống bãi cỏ ven sông', 'Tuần trước chỗ này vẫn là bãi cỏ, sáng nay đi ngang thấy nguyên một xe rác đổ xuống mé sông. Nước lên là cuốn đi hết.'],
    en: ['A truckload of waste dumped on the grass by the river', 'Last week this was still a grass strip. This morning a whole truckload of waste had been tipped at the river edge, and the next high tide will carry it away.'] },
  { n: 9, by: 'binh', at: '11-23 09:40', lat: 10.8075, lng: 106.7165, addr: `Đường Ung Văn Khiêm, phường Thạnh Mỹ Tây, ${HCM}`, cat: 'WATERWAY', wt: [H, C], sev: 4, cond: BACK, photos: ['71363df5'], campaign: 'c3', after: '7c1d0407', result: 'cleaned', votes: 6,
    vi: ['Ván gỗ, vỏ xe và rác lấn ra lòng kinh', 'Chỗ này phường từng cho dọn một lần, nay người ta lại đổ ván gỗ, vỏ xe, bao tải lấn ra tới giữa dòng. Ghe đi qua phải lách.'],
    en: ['Planks, tyres and waste spreading into the canal', 'The ward had this spot cleared once, but planks, tyres and sacks have been dumped again and now reach halfway across. Boats have to squeeze past.'] },

  // ---- Hàng Bàng canal (campaign waiting for residents to confirm)
  { n: 10, by: 'thu', at: '11-28 07:25', lat: 10.74754, lng: 106.64594, addr: `Đường Bãi Sậy, phường Bình Tiên, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 3, cond: BACK, photos: ['362c1ca8'], campaign: 'c4', after: 'dc663967', result: 'cleaned', votes: 5,
    vi: ['Rác nổi dạt vào góc kênh Hàng Bàng', 'Kênh mới làm lại rất đẹp nhưng cứ vài tuần rác nổi lại dạt vào góc này: hộp xốp, vỏ chai, lục bình. Cần người vớt định kỳ.'],
    en: ['Floating waste gathering in a corner of the Hang Bang canal', 'The canal was beautifully rebuilt, but every few weeks foam boxes, bottles and water hyacinth collect in this corner again. It needs regular clearing.'] },
  { n: 11, by: 'nam', at: '12-01 12:33', lat: 10.7492, lng: 106.6500, addr: `Đường Nguyễn Xuân Phụng, phường Bình Tây, ${HCM}`, cat: 'WATERWAY', wt: [H, C], sev: 4, cond: OLD, photos: ['90f4fb0c'], campaign: 'c4', after: '05e629f7', result: 'cleaned', votes: 7,
    vi: ['Miệng cống hộp bị xà bần và rác bít hai bên', 'Hai bên miệng cống hộp chất đầy gạch vỡ, tấm lợp và rác sinh hoạt, nước đen gần như đứng yên. Mưa lớn là cả hẻm ngập.'],
    en: ['Box culvert mouth blocked by rubble and waste on both sides', 'Broken bricks, roofing sheets and household waste are piled on both sides of the culvert and the black water barely moves. In heavy rain the whole alley floods.'] },

  // ---- Kênh Tẻ – kênh Đôi (active campaign)
  { n: 12, by: 'lien', at: '12-04 06:55', lat: 10.75117, lng: 106.70234, addr: `Gần cầu Kênh Tẻ, phường Tân Hưng, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 5, cond: OLD, photos: ['c6315882'], campaign: 'c5', votes: 12,
    vi: ['Bè rác khổng lồ kẹt dưới bờ tường kênh Tẻ', 'Hộp xốp, túi nilon, cả thùng đá cũ kết thành bè dài hơn chục mét sát tường kênh. Đứng trên đường cũng ngửi thấy mùi, muỗi rất nhiều.'],
    en: ['Huge raft of waste trapped along the Te canal wall', 'Foam boxes, plastic bags and an old cool box have formed a raft more than ten metres long against the wall. You can smell it from the road and there are a lot of mosquitoes.'] },
  { n: 13, by: 'nam', at: '12-06 16:10', lat: 10.74003, lng: 106.69294, addr: `Gần cầu Him Lam, xã Bình Hưng, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: BACK, photos: ['e4b6a608'], campaign: 'c5', votes: 5,
    vi: ['Rác chất trên lưới chắn mương gần cầu Him Lam', 'Lưới chắn rác giữ được khá nhiều nhưng không ai lấy đi, giờ chất cao và bắt đầu rơi lại xuống nước. Tháng trước đã dọn một lần.'],
    en: ['Waste piled on the trash screen near Him Lam bridge', 'The screen catches a lot, but nobody removes it, so the pile is now high and falling back into the water. It was cleared once last month.'] },
  { n: 14, by: 'hanh', at: '12-07 10:02', lat: 10.74214, lng: 106.66618, addr: `Đường Dương Quang Đông, phường Chánh Hưng, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: OLD, photos: ['7bb61630'], campaign: 'c5', votes: 6,
    vi: ['Nhánh rạch sau nhà dân bị rác lấp kín', 'Nhánh rạch này ngày xưa còn thấy nước, giờ rác lấp gần kín từ đầu tới cuối. Nhà nào cũng phải đóng cửa sổ phía sau.'],
    en: ['Creek branch behind houses completely filled with waste', 'You used to be able to see water here; now the branch is almost entirely filled with waste. Every house keeps its back windows shut.'] },

  // ---- Thủ Đức (active campaign)
  { n: 15, by: 'khoa', at: '12-02 15:37', lat: 10.82828, lng: 106.79006, addr: `Đường Bưng Ông Thoàn, phường Tăng Nhơn Phú, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 3, cond: NEW, photos: ['4e2b0fa6'], campaign: 'c6', votes: 4,
    vi: ['Rác bị ném xuống mương cỏ đường Bưng Ông Thoàn', 'Khoảng hai tuần nay có người tiện tay ném bịch rác xuống mương cạnh đường, giờ thành một bãi dài. Mương này thoát nước cho cả khu trọ.'],
    en: ['Bags of rubbish thrown into the ditch on Bung Ong Thoan street', 'For about two weeks people have been throwing rubbish bags into the roadside ditch and it has become a long dump. The ditch drains the whole lodging area.'] },
  { n: 16, by: 'nhi', at: '12-03 18:22', lat: 10.79191, lng: 106.79922, addr: `Đường số 44, gần chợ Phú Hữu, phường Long Trường, ${HCM}`, cat: 'MARKET', wt: [H], sev: 3, cond: BACK, photos: ['9dec7410'], campaign: 'c6', votes: 5,
    vi: ['Rác chợ đổ tràn lòng đường gần chợ Phú Hữu', 'Cứ tan chợ là rác bị dồn ra lề, tràn xuống lòng đường. Xe rác lấy buổi sáng thì chiều lại y như cũ.'],
    en: ['Market waste spilling into the road near Phu Huu market', 'When the market closes, waste is pushed to the kerb and spills into the road. The truck takes it in the morning and by the afternoon it is back.'] },
  { n: 17, by: 'binh', at: '12-05 07:48', lat: 10.78886, lng: 106.79276, addr: `Đường Võ Chí Công, phường Long Trường, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [I, H], sev: 4, cond: OLD, photos: ['a1be35a6'], campaign: 'c6', votes: 3,
    vi: ['Bãi vỏ xe cũ và nệm ghế bỏ ven đường Võ Chí Công', 'Có tới mấy chục vỏ xe tải, kèm nệm ghế và đồ hư, nằm đây từ mùa mưa. Vỏ xe đọng nước, lăng quăng rất nhiều.'],
    en: ['Old tyres and seat cushions dumped along Vo Chi Cong road', 'Dozens of truck tyres, plus seat cushions and broken items, have been here since the rainy season. The tyres hold water and are full of mosquito larvae.'] },

  // ---- Cần Giờ (upcoming campaign)
  { n: 18, by: 'son', at: '12-08 06:20', lat: 10.3870, lng: 106.9180, addr: `Ấp Long Hòa, xã Cần Giờ, ${HCM}`, cat: 'BEACH', wt: [H], sev: 4, cond: OLD, photos: ['3fc5a60c'], campaign: 'c7', votes: 6,
    vi: ['Lưới cũ và rác nhựa phủ dài bãi biển Long Hòa', 'Lưới đánh cá cũ quấn lẫn bao nilon, gáo dừa, tấm cao su kéo dài cả đoạn bãi. Lưới vùi trong cát rất khó gỡ, nên mang theo kéo.'],
    en: ['Old nets and plastic along Long Hoa beach', 'Old fishing nets tangled with plastic bags, coconut shells and rubber sheets stretch along the beach. The nets are buried in sand and hard to pull out, so bring scissors.'] },
  { n: 19, by: 'thu', at: '12-14 08:05', lat: 10.3935, lng: 106.9400, addr: `Ấp Cần Thạnh, xã Cần Giờ, ${HCM}`, cat: 'BEACH', wt: [H], sev: 3, cond: NEW, photos: ['98814c94'], campaign: 'c7', votes: 4,
    vi: ['Dép cũ, mốp xốp tấp vào sau đợt triều cường', 'Đợt triều cường vừa rồi đưa vào bờ rất nhiều dép, mốp xốp và gáo dừa. Rác nhỏ lẫn trong lá khô nên phải nhặt bằng tay.'],
    en: ['Old sandals and foam washed in by the spring tide', 'The recent spring tide brought in a lot of sandals, foam pieces and coconut shells. The litter is mixed with dry leaves, so it has to be picked by hand.'] },
  { n: 20, by: 'mai', at: '12-11 14:18', lat: 10.4110, lng: 106.9540, addr: `Đường Lương Văn Nho, xã Cần Giờ, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: OLD, photos: ['0e20e896'], campaign: 'c7', votes: 7,
    vi: ['Rác nhựa mắc trong rễ cây ngập mặn', 'Vỏ chai, đĩa nhựa, bịch snack mắc kín trong đám cây ngập mặn sát khu dân cư. Lâu nay chưa ai dọn vì phải lội bùn.'],
    en: ['Plastic caught among the mangrove roots', 'Bottles, plastic plates and snack bags are stuck all through the mangroves next to the houses. Nobody has cleared it because you have to wade through mud.'] },

  // ---- Thủ Dầu Một (upcoming campaign)
  { n: 21, by: 'binh', at: '12-13 08:55', lat: 10.98248, lng: 106.65341, addr: `Đường Cách Mạng Tháng Tám, phường Thủ Dầu Một, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [H], sev: 5, cond: OLD, photos: ['a2399458', '42e2f179'], campaign: 'c8', votes: 11,
    vi: ['Bãi rác tự phát lấp kín khu nhà xe bỏ hoang', 'Khu nhà xe bỏ hoang thành chỗ tập kết rác từ lúc nào không biết, bao rác chất đầy trong ngoài. Ruồi nhiều kinh khủng, nhà gần đó ăn cơm phải giăng mùng.'],
    en: ['Unofficial dump filling an abandoned vehicle shed', 'The abandoned vehicle shed has turned into a dump, with sacks of waste inside and out. The flies are terrible; neighbours eat their meals under a mosquito net.'] },
  { n: 22, by: 'nam', at: '12-15 13:40', lat: 10.9760, lng: 106.6600, addr: `Đường Phan Đình Giót, phường Thủ Dầu Một, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [C], sev: 3, cond: NEW, photos: ['e53d9010'], campaign: 'c8', votes: 3,
    vi: ['Xà bần sửa nhà đổ trộm ở lô đất trống', 'Gạch vỡ, gạch men, bê tông vụn mới bị đổ mấy đêm gần đây. Chắc nhà nào sửa chữa rồi thuê xe đổ trộm.'],
    en: ['Renovation rubble dumped on an empty lot', 'Broken bricks, tiles and concrete appeared over the last few nights, probably from a house renovation with a hired truck.'] },

  // ---- Bình Hưng Hòa (campaign waiting for approval)
  { n: 23, by: 'lien', at: '12-16 09:12', lat: 10.78902, lng: 106.61135, addr: `Kênh Nước Đen, phường Bình Hưng Hòa, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 5, cond: OLD, photos: ['d347ab3f'], campaign: 'c9', votes: 8,
    vi: ['Kênh Nước Đen nghẹt cứng vì rác', 'Rác phủ kín mặt nước giữa hai bức tường, nước chỉ còn một rãnh nhỏ. Người dân phản ánh nhiều lần mà chưa xử lý dứt điểm.'],
    en: ['Nuoc Den canal choked with waste', 'Waste covers the water between the two walls, leaving only a narrow stream. Residents have complained many times without a lasting solution.'] },
  { n: 24, by: 'thu', at: '12-17 16:25', lat: 10.79419, lng: 106.61023, addr: `Đường Tân Kỳ Tân Quý, phường Bình Hưng Hòa, ${HCM}`, cat: 'SCHOOL', wt: [H], sev: 4, cond: OLD, photos: ['f5b54469'], campaign: 'c9', votes: 5,
    vi: ['Bãi đất trống gần trường học thành nơi đổ rác', 'Bãi đất trống sát đường học sinh đi học về mỗi ngày bị đổ rác lan rộng, có cả sọt tre, bao nilon. Phụ huynh tụi mình rất lo.'],
    en: ['Empty lot near a school used as a dump', 'The empty lot beside the route pupils take every day keeps filling with waste, including bamboo baskets and plastic bags. We parents are worried.'] },

  // ---- Tham Lương (campaign sent back for changes)
  { n: 25, by: 'hai', at: '12-09 07:05', lat: 10.81887, lng: 106.62136, addr: `Kênh Tham Lương, phường Đông Hưng Thuận, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: BACK, photos: ['e0e8f385'], campaign: 'c10', votes: 4,
    vi: ['Rác dồn trước cửa cống kênh Tham Lương', 'Nước chảy tới cửa cống thì rác dồn lại một góc. Người ta vớt rồi nhưng vài hôm lại đầy.'],
    en: ['Waste collecting at the Tham Luong sluice gate', 'Waste gathers in one corner when the water reaches the sluice gate. It has been removed before but fills up again within days.'] },
  { n: 26, by: 'khoa', at: '12-12 17:44', lat: 10.80624, lng: 106.61240, addr: `Đường Kênh 19/5, phường Tây Thạnh, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 2, cond: OLD, photos: ['9f2e600e'], campaign: 'c10', votes: 2,
    vi: ['Mương nước xanh rêu, rác rải rác hai bên đường Kênh 19/5', 'Mương nhỏ cạnh lối đi nước xanh rì, rác và đất đá nằm rải rác hai bên. Chưa nghiêm trọng nhưng nên dọn trước mùa mưa.'],
    en: ['Green stagnant ditch with scattered litter on Kenh 19/5 street', 'The small ditch beside the path is green, with litter and rubble on both sides. Not serious yet, but it should be cleared before the rainy season.'] },

  // ---- Accepted, waiting for a campaign
  { n: 27, by: 'nam', at: '11-26 15:08', lat: 10.72339, lng: 106.70741, addr: `Rạch Đĩa, xã Nhà Bè, ${HCM}`, cat: 'WATERWAY', wt: [H, C], sev: 4, cond: NEW, photos: ['b5f10a86'], status: 'accepted', cancelledCampaign: 'c11', votes: 5,
    vi: ['Rạch Đĩa bị cát san lấp chặn dòng, rác ứ lại', 'Từ khi khu đất bên cạnh đổ cát, dòng chảy bị thu hẹp và rác bắt đầu ứ lại. Nước đen, bọt nổi, mùi hôi.'],
    en: ['Rach Dia narrowed by sand fill, waste piling up', 'Since the neighbouring plot was filled with sand, the stream has narrowed and waste has started to collect. The water is black and foamy and it smells.'] },
  { n: 28, by: 'hanh', at: '12-20 08:36', lat: 10.74138, lng: 106.72928, addr: `Đường Huỳnh Tấn Phát, phường Tân Thuận, ${HCM}`, cat: 'DRAIN', wt: [H], sev: 3, cond: OLD, photos: ['69324aef'], status: 'accepted', votes: 4,
    vi: ['Mương thoát nước đứng dòng, rác và rong rêu', 'Mương thoát nước sau dãy nhà không chảy, rong rêu lẫn túi nilon. Bên trong đường Huỳnh Tấn Phát cứ mưa là nước dềnh lên.'],
    en: ['Stagnant drainage ditch full of algae and litter', 'The drainage ditch behind the row of houses no longer flows and is full of algae and plastic bags. Whenever it rains the water rises behind Huynh Tan Phat street.'] },
  { n: 29, by: 'hai', at: '12-18 05:58', lat: 10.73044, lng: 106.57740, addr: `Đường Võ Trần Chí, phường Tân Tạo, ${HCM}`, cat: 'STREET', wt: [H, I], sev: 5, cond: NEW, photos: ['79282e89'], status: 'accepted', votes: 9,
    vi: ['Rác bao lớn đổ dài gần hết làn xe trên cầu', 'Sáng nay chạy qua thấy bao rác lớn, thùng xốp, phế liệu bao bì đổ dài gần hết một làn xe. Xe máy phải lách ra ngoài rất nguy hiểm.'],
    en: ['Large sacks of waste covering a lane on the bridge', 'This morning large sacks, foam boxes and packaging scrap covered almost a full lane. Motorbikes have to swerve out, which is very dangerous.'] },
  { n: 30, by: 'son', at: '12-10 17:30', lat: 10.3462, lng: 107.0735, addr: `Bãi Trước, phường Vũng Tàu, ${HCM}`, cat: 'BEACH', wt: [H, Z], sev: 2, cond: NEW, photos: ['26a0c5f8'], status: 'accepted', votes: 10,
    vi: ['Chai nhựa và bóng đèn vỡ trên cát Bãi Trước', 'Sau cuối tuần đông khách, chai nhựa vứt lại trên cát, có cả bóng đèn dễ vỡ. Đi chân trần là dễ đứt chân.'],
    en: ['Bottles and a light bulb left on the sand at Bai Truoc', 'After a busy weekend plastic bottles were left on the sand, along with a light bulb that could shatter. It is easy to get cut walking barefoot.'] },
  { n: 31, by: 'mai', at: '11-30 10:50', lat: 10.86112, lng: 106.60275, addr: `Đường Nguyễn Thị Sóc, xã Xuân Thới Sơn, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [H, C], sev: 3, cond: OLD, photos: ['0db8fcb6', '5106c9f3'], status: 'accepted', votes: 3,
    vi: ['Cành cây, ván ép và rác nhà bếp đổ chung một chỗ', 'Ven đường có đống cành cây khô, ván ép vỡ, thùng carton và rác nhà bếp. Người quanh đây quen đổ nên ngày càng lan rộng.'],
    en: ['Branches, broken panels and kitchen waste dumped together', 'By the road there is a heap of dry branches, broken panels, cartons and kitchen waste. People nearby are used to dumping here, so it keeps spreading.'] },
  { n: 32, by: 'nhi', at: '12-19 09:27', lat: 10.86014, lng: 106.70891, addr: `Đường An Phú Đông 27, phường An Phú Đông, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 4, cond: OLD, photos: ['098b5ce3'], status: 'accepted', votes: 5,
    vi: ['Con rạch cạn đầy túi nilon ở An Phú Đông', 'Rạch gần cạn nước, hai bên bờ dốc phủ túi nilon và vỏ hộp. Mùa khô thì hôi, mùa mưa thì rác trôi ra sông.'],
    en: ['Nearly dry creek full of plastic bags in An Phu Dong', 'The creek is almost dry and both banks are covered in plastic bags and cartons. It stinks in the dry season and washes out to the river in the rainy season.'] },
  { n: 33, by: 'binh', at: '12-08 14:15', lat: 10.98904, lng: 106.70955, addr: `Đường Bình Chuẩn 13, phường Thuận Giao, ${HCM}`, cat: 'INDUSTRIAL_ZONE', wt: [I, Z], sev: 4, cond: OLD, photos: ['0e49b7e2'], status: 'accepted', votes: 2,
    vi: ['Vựa phế liệu chất tràn lối đi, có can hóa chất cũ', 'Vựa phế liệu chất sắt, khung xe, can nhựa cũ tràn ra ngoài. Mấy can có mùi hóa chất, dầu nhớt chảy xuống nền đất.'],
    en: ['Scrap yard overflowing with metal and old chemical cans', 'The scrap yard is overflowing with iron, bicycle frames and old plastic cans. Some cans smell of chemicals and oil is leaking onto the ground.'] },
  { n: 34, by: 'lien', at: '12-21 11:11', lat: 10.79845, lng: 106.56072, addr: `Đường Lại Hùng Cường, xã Tân Vĩnh Lộc, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [C], sev: 3, cond: NEW, photos: ['7921489c'], status: 'accepted', votes: 2,
    vi: ['Đá, xà bần và tủ hỏng đổ xuống bãi đất ven đường', 'Đống đá lớn và xà bần mới đổ trong tuần, kèm tủ và cánh cửa hỏng. Để lâu là thành bãi rác thật.'],
    en: ['Rocks, rubble and broken cabinets on a roadside plot', 'A large heap of rocks and rubble was dumped this week together with broken cabinets and doors. If it stays, this will become a real dump.'] },
  { n: 35, by: 'thu', at: '12-22 07:16', lat: 10.85114, lng: 106.75496, addr: `Gần chợ Thủ Đức, phường Thủ Đức, ${HCM}`, cat: 'MARKET', wt: [H, C], sev: 4, cond: BACK, photos: ['2689a0ca'], status: 'accepted', votes: 8,
    vi: ['Có bảng cấm đổ rác mà rác vẫn chất thành đống', 'Bà con đã treo bảng cấm đổ rác, dọn sạch được đúng một tuần rồi rác lại chất đống: quần áo cũ, mốp xốp, gạch vụn.'],
    en: ['Waste piled up again right under the "no dumping" signs', 'Residents put up no-dumping signs and cleared the spot. It stayed clean for a week, then old clothes, foam and broken bricks piled up again.'] },
  { n: 36, by: 'son', at: '12-01 16:02', lat: 10.51713, lng: 107.16000, addr: `Đường Phước Tân 1, phường Long Hương, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [C, H], sev: 5, cond: OLD, photos: ['c7cde03a'], status: 'accepted', votes: 6,
    vi: ['Hai bờ mương bị đổ xà bần gần lấp kín dòng', 'Xà bần, gỗ mục, bao rác đổ từ hai phía, con mương chỉ còn một rãnh nước đen. Mưa lớn chắc chắn tràn vào nhà dân.'],
    en: ['Rubble from both banks has almost closed off a ditch', 'Rubble, rotten wood and rubbish sacks have been dumped from both sides, leaving only a trickle of black water. Heavy rain will certainly flood the houses.'] },
  { n: 40, by: 'nhi', at: '12-23 21:35', lat: 10.76087, lng: 106.69150, addr: `Hẻm 70 Trần Đình Xu, phường Cầu Ông Lãnh, ${HCM}`, cat: 'ALLEY', wt: [H], sev: 2, cond: BACK, photos: ['43bd0245'], status: 'accepted', votes: 3,
    vi: ['Rác bỏ cuối hẻm, chuột ra kiếm ăn', 'Rác để qua đêm ở cuối hẻm, tối nào cũng có chuột bới tung. Tổ dân phố nhắc rồi, đỡ được ít bữa lại vậy.'],
    en: ['Rubbish left at the end of the alley attracts rats', 'Rubbish is left overnight at the end of the alley and rats tear it apart every evening. The residents group gave a reminder; it helped for a few days.'] },
  { n: 45, by: 'khoa', at: '12-06 09:33', lat: 10.37935, lng: 107.09177, addr: `Đường 30 Tháng 4, phường Rạch Dừa, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 3, cond: BACK, photos: ['8704d286'], status: 'accepted', votes: 4,
    vi: ['Lục bình và rác kẹt ở cửa van đường 30 Tháng 4', 'Lục bình cuốn theo rác kẹt lại ngay cửa van. Đợt trước có đội vớt, giờ lại đầy như cũ.'],
    en: ['Water hyacinth and litter stuck at a sluice on 30 Thang 4 street', 'Water hyacinth and litter are stuck right at the sluice. A crew cleared it last time, but it is just as full again.'] },
  { n: 46, by: 'hanh', at: '11-27 06:44', lat: 10.70602, lng: 106.64070, addr: `Đường Nguyễn Văn Linh, xã Bình Hưng, ${HCM}`, cat: 'STREET', wt: [H], sev: 4, cond: OLD, photos: ['0e0983e0'], status: 'accepted', votes: 6,
    vi: ['Điểm rác ven đường Nguyễn Văn Linh tràn ra làn xe tải', 'Rác quanh thùng container cũ tràn ra tới làn xe tải. Chỗ này xe lớn chạy nhanh, người đi xe máy rất sợ.'],
    en: ['Roadside waste on Nguyen Van Linh spilling into the truck lane', 'Waste around an old container has spread into the truck lane. Heavy vehicles go fast here and motorbike riders are scared.'] },

  // ---- Waiting for a moderator
  { n: 37, by: 'nam', at: '12-26 17:52', lat: 10.86500, lng: 106.66570, addr: `Đường Thạnh Xuân 13, phường Thới An, ${HCM}`, cat: 'OPEN_BURNING', wt: [H], sev: 4, cond: BACK, photos: ['58cd6c5d'], status: 'review', duplicateFailed: true,
    vi: ['Đốt rác sát tường khu dân cư mỗi chiều', 'Chiều nào cũng có người gom rác lẫn đất rồi đốt âm ỉ sát tường, khói bay thẳng vào phòng trọ. Nhắc thì nghỉ vài hôm rồi đốt lại.'],
    en: ['Waste burned against a residential wall every afternoon', 'Every afternoon someone gathers waste mixed with soil and lets it smoulder against the wall, with smoke drifting into the lodgings. After a reminder it stops for a few days, then starts again.'] },
  { n: 38, by: 'lien', at: '12-26 19:20', lat: 10.83263, lng: 106.67068, addr: `Hẻm 1265 Phan Văn Trị, phường Gò Vấp, ${HCM}`, cat: 'ALLEY', wt: [H], sev: 2, cond: NEW, photos: ['cc3c0bff'], status: 'review', duplicateFailed: true,
    vi: ['Xe rác đầy ứ để qua đêm đầu hẻm', 'Xe gom rác đầy ứ, bịch rác treo cả ra ngoài mà để đầu hẻm từ tối qua. Chắc do cuối tuần rác nhiều hơn bình thường.'],
    en: ['Overfull waste cart left at the alley entrance overnight', 'The collection cart is overflowing with bags hanging off the sides, and it has been at the alley entrance since last night. There is probably more waste than usual this weekend.'] },
  { n: 39, by: 'thu', at: '12-24 12:08', lat: 10.74165, lng: 106.72950, addr: `Đường Huỳnh Tấn Phát, phường Tân Thuận, ${HCM}`, cat: 'DRAIN', wt: [H], sev: 3, cond: OLD, photos: ['88f37092'], status: 'review', similarTo: 28,
    vi: ['Mương sau nhà nước đứng, muỗi nhiều', 'Mương sau nhà nước không chảy, rác và ống thải nằm lẫn trong rong rêu. Con nhỏ trong xóm bị muỗi đốt suốt.'],
    en: ['Stagnant ditch behind the houses, many mosquitoes', 'The water in the ditch behind our houses does not flow; litter and a waste pipe lie among the algae. The children are bitten by mosquitoes all the time.'] },
  { n: 47, by: 'mai', at: '12-18 07:41', lat: 10.39385, lng: 106.94040, addr: `Ấp Cần Thạnh, xã Cần Giờ, ${HCM}`, cat: 'BEACH', wt: [H], sev: 3, cond: NEW, photos: ['e2543eb8'], status: 'review', similarTo: 19,
    vi: ['Bãi Cần Thạnh đầy dép nhựa và gáo dừa', 'Đi bộ buổi sáng đếm được hơn hai chục chiếc dép nhựa trong một đoạn ngắn. Rác mới tấp vào mấy hôm nay.'],
    en: ['Can Thanh beach littered with plastic sandals and coconut shells', 'On my morning walk I counted more than twenty plastic sandals on one short stretch. They washed in over the last few days.'] },

  // ---- Just submitted, not checked yet
  { n: 41, by: 'binh', at: '12-28 07:12', lat: 10.77326, lng: 106.76878, addr: `Đường Đồng Văn Cống, phường Cát Lái, ${HCM}`, cat: 'WATERWAY', wt: [H], sev: 5, cond: BACK, photos: ['2e4b3d07'], status: 'pending',
    vi: ['Rác theo triều tấp kín bờ sông Cát Lái', 'Triều lên đêm qua đưa rác vào kín cả đoạn bờ, chai nhựa nhiều vô kể. Tháng nào triều cường cũng lặp lại cảnh này.'],
    en: ['Tide has covered the Cat Lai river bank with waste', 'Last night the tide covered the whole bank with waste, with countless plastic bottles. The same thing happens with every spring tide.'] },
  { n: 42, by: 'khoa', at: '12-28 08:47', lat: 10.88177, lng: 106.80616, addr: `Khu đô thị Đại học, phường Đông Hòa, ${HCM}`, cat: 'PARK', wt: [H], sev: 2, cond: NEW, photos: ['5109abe1'], status: 'pending',
    vi: ['Rác picnic bỏ lại sát hàng rào khu cây xanh', 'Cuối tuần có nhóm nào đó ăn uống xong bỏ lại nguyên đống túi nilon, hộp giấy sát hàng rào tôn.'],
    en: ['Picnic waste left by the fence of the green area', 'At the weekend a group left a whole heap of plastic bags and paper boxes next to the corrugated fence after eating.'] },

  // ---- Rejected automatically: a new account sending near copies of other people's photos
  { n: 43, by: 'khai', at: '12-19 22:03', lat: 10.77498, lng: 106.62421, addr: `Hẻm 371 Thoại Ngọc Hầu, phường Phú Thạnh, ${HCM}`, cat: 'OTHER', wt: [H], sev: 5, cond: NEW, photos: ['f9772836'], status: 'rejected', copyOf: 12, distance: 4,
    vi: ['Rác nhiều quá', 'Rác đầy kênh, xử lý gấp.'],
    en: ['Too much rubbish', 'The canal is full of rubbish, please deal with it urgently.'] },
  { n: 44, by: 'khai', at: '12-20 22:26', lat: 10.82894, lng: 106.72005, addr: `Hẻm 179 Kha Vạn Cân, phường Hiệp Bình, ${HCM}`, cat: 'ILLEGAL_DUMP', wt: [H], sev: 5, cond: NEW, photos: ['b7e802b5'], status: 'rejected', copyOf: 21, distance: 5,
    vi: ['Bãi rác lớn cần dọn', 'Bãi rác rất lớn gần nhà.'],
    en: ['Big dump needs clearing', 'A very large dump near my house.'] },
];
