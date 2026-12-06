/**
 * "Cuộc Phiêu Lưu Vương Quốc Đồ Sộ" — Colossal Open-World Adventure.
 *
 * Deterministic regions and landmarks, landmark revisit tracking, 4-chapter
 * wonder progression, and nearest-undiscovered-wonder compass lookup.
 */
import { computeLeaderboard } from './bots';
import { DEFAULT_CONFIG } from './config';
import { appendEvents, applyXpAndScore, type EventDraft } from './quests';
import type {
  AdventureRegion,
  AdventureRegionId,
  AgeProfile,
  GameState,
  RegionClimate,
  ShelterKind,
  Vec2,
  WorldLandmark,
} from './types';

export const LANDMARK_DISCOVERY_SCORE = 200;
export const LANDMARK_DISCOVERY_XP = 12;
export const LANDMARK_BUTTERFLY_CHARGE_BONUS = 25;
export const CHAPTER_XP_REWARD = 15;

export const FAIRY_REALM_CENTER: Vec2 = { x: 205, z: 205 };
export const FAIRY_REALM_RADIUS = 70;
export const FAIRY_PALACE_SHELTER_ID = 'shelter-fairy-palace';

const NOEL_VILLAGE_CENTER: Vec2 = { x: 34, z: -221 };
const NOEL_VILLAGE_RADIUS = 47;

export const ADVENTURE_REGIONS: Readonly<Record<AdventureRegionId, AdventureRegion>> = {
  royal_citadel: {
    id: 'royal_citadel',
    nameVi: '🏰 Hoàng Thành Ánh Vàng',
    icon: '🏰',
    colorHex: 0xffd700,
  },
  fairy_realm: {
    id: 'fairy_realm',
    nameVi: '🧚‍♀️ Vương Quốc Thần Tiên',
    icon: '🧚‍♀️',
    colorHex: 0xff9cf5,
  },
  mushroom_woods: {
    id: 'mushroom_woods',
    nameVi: '🍄 Rừng Nấm Cổ Thụ',
    icon: '🍄',
    colorHex: 0xff69b4,
  },
  crystal_sanctum: {
    id: 'crystal_sanctum',
    nameVi: '💎 Thánh Điện Pha Lê',
    icon: '💎',
    colorHex: 0x00ffff,
  },
  mermaid_lagoon: {
    id: 'mermaid_lagoon',
    nameVi: '🧜‍♀️ Vịnh Tiên Cá Ngọc Bích',
    icon: '🧜‍♀️',
    colorHex: 0x00e5ff,
  },
  candy_highlands: {
    id: 'candy_highlands',
    nameVi: '🍭 Đồi Kẹo Cầu Vồng',
    icon: '🍭',
    colorHex: 0xff69b4,
  },
  blossom_valley: {
    id: 'blossom_valley',
    nameVi: '🌸 Thung Lũng Hoa Anh Đào',
    icon: '🌸',
    colorHex: 0xff85c0,
  },
  starlight_peaks: {
    id: 'starlight_peaks',
    nameVi: '⭐ Đỉnh Tinh Tú Ánh Sao',
    icon: '⭐',
    colorHex: 0xb388ff,
  },
  noel_village: {
    id: 'noel_village',
    nameVi: '🎄 Vùng Đất Noel',
    icon: '🎄',
    colorHex: 0x38c993,
  },
};

export const REGION_CLIMATES: Readonly<Record<AdventureRegionId, RegionClimate>> = {
  royal_citadel: {
    id: 'temperate_sunny',
    regionId: 'royal_citadel',
    nameVi: 'Ôn Đới Nắng Vàng',
    weatherVi: 'Nắng ấm • Phấn hoa vàng',
    icon: '☀️',
    temperatureC: 24,
    accentHex: 0xffd54f,
  },
  fairy_realm: {
    id: 'enchanted_twilight',
    regionId: 'fairy_realm',
    nameVi: 'Hoàng Hôn Lấp Lánh',
    weatherVi: 'Vương Quốc Thần Tiên • Hoàng Hôn Lấp Lánh • 22°C',
    icon: '🧚‍♀️',
    temperatureC: 22,
    accentHex: 0xff9cf5,
  },
  mushroom_woods: {
    id: 'misty_rainforest',
    regionId: 'mushroom_woods',
    nameVi: 'Rừng Mưa Ẩm',
    weatherVi: 'Sương mù • Đom đóm rừng',
    icon: '🌫️',
    temperatureC: 21,
    accentHex: 0x4ee6a8,
  },
  blossom_valley: {
    id: 'spring_blossom',
    regionId: 'blossom_valley',
    nameVi: 'Mùa Xuân Anh Đào',
    weatherVi: 'Gió xuân • Mưa cánh hoa',
    icon: '🌸',
    temperatureC: 19,
    accentHex: 0xff8ec7,
  },
  crystal_sanctum: {
    id: 'alpine_frost',
    regionId: 'crystal_sanctum',
    nameVi: 'Hàn Đới Băng Tuyết',
    weatherVi: 'Giá rét • Tuyết rơi lấp lánh',
    icon: '❄️',
    temperatureC: -6,
    accentHex: 0x7ce8ff,
  },
  mermaid_lagoon: {
    id: 'tropical_lagoon',
    regionId: 'mermaid_lagoon',
    nameVi: 'Nhiệt Đới Biển Đảo',
    weatherVi: 'Nắng biển • Bọt sóng xanh',
    icon: '🏝️',
    temperatureC: 29,
    accentHex: 0x26e8ff,
  },
  candy_highlands: {
    id: 'golden_highlands',
    regionId: 'candy_highlands',
    nameVi: 'Cao Nguyên Nắng Ấm',
    weatherVi: 'Chiều vàng • Bụi nắng mật ong',
    icon: '🌤️',
    temperatureC: 26,
    accentHex: 0xffb36b,
  },
  starlight_peaks: {
    id: 'aurora_peaks',
    regionId: 'starlight_peaks',
    nameVi: 'Núi Cao Cực Quang',
    weatherVi: 'Chạng vạng • Tuyết sao cực quang',
    icon: '🌌',
    temperatureC: -2,
    accentHex: 0xb78cff,
  },
  noel_village: {
    id: 'winter_noel',
    regionId: 'noel_village',
    nameVi: 'Mùa Đông Noel',
    weatherVi: 'Tuyết rơi • Đèn Giáng sinh ấm áp',
    icon: '❄️',
    temperatureC: -4,
    accentHex: 0xffc48a,
  },
};

/**
 * Wonders are distributed across the 560×560 kingdom, at least 80 units from
 * spawn and 40 units from every shelter and other wonder.
 */
export const DEFAULT_LANDMARKS: readonly WorldLandmark[] = [
  {
    id: 'landmark-world-tree',
    kind: 'world_tree',
    nameVi: '🌳 Đại Thụ Thế Giới Ngàn Năm',
    icon: '🌳',
    x: -82,
    z: -62,
    radius: 14,
    colorHex: 0x6ef29a,
    isRealWonder: false,
    factShortVi: 'Cây cổ thụ phép thuật tỏa lá phát sáng, che chở muôn loài trong rừng thần tiên.',
    voiceAge6Vi:
      'Oa! Bé tìm thấy Đại Thụ Thế Giới rồi! Cây thần khổng lồ có hàng nghìn chiếc lá phát sáng lung linh đấy!',
    voiceAge9Vi:
      'Chào mừng bé đến Đại Thụ Thế Giới Ngàn Năm! Trong truyền thuyết, rễ cây kết nối dòng năng lượng của cả vương quốc và nuôi dưỡng muôn loài.',
  },
  {
    id: 'landmark-rainbow-arch',
    kind: 'rainbow_arch',
    nameVi: '🌈 Cổng Cầu Vồng Ngân Hà',
    icon: '🌈',
    x: 82,
    z: -62,
    radius: 14,
    colorHex: 0xff85d0,
    isRealWonder: false,
    factShortVi:
      'Cầu vồng 7 sắc rực rỡ hình thành khi ánh nắng đi qua muôn ngàn giọt sương trong không khí.',
    voiceAge6Vi:
      'Đẹp quá! Cổng Cầu Vồng Ngân Hà có đủ bảy sắc màu lấp lánh như bầu trời sau cơn mưa nắng đấy bé!',
    voiceAge9Vi:
      'Cổng Cầu Vồng Ngân Hà rực rỡ bảy dải màu! Ngoài đời thật, cầu vồng xuất hiện khi ánh sáng mặt trời khúc xạ và tách sắc qua hàng triệu giọt nước nhỏ trong không khí.',
  },
  {
    id: 'landmark-crystal-falls',
    kind: 'crystal_falls',
    nameVi: '💎 Thác Pha Lê Vĩnh Cửu',
    icon: '💎',
    x: -88,
    z: 68,
    radius: 14,
    colorHex: 0x38f6ff,
    isRealWonder: false,
    factShortVi: 'Dòng thác băng trong suốt phản chiếu ánh sáng tạo nên cầu vồng pha lê lấp lánh.',
    voiceAge6Vi:
      'Mát lạnh quá! Bé vừa đến Thác Pha Lê Vĩnh Cửu, nơi dòng nước long lanh như những viên kim cương đấy!',
    voiceAge9Vi:
      'Thác Pha Lê Vĩnh Cửu tỏa sáng nhờ tinh thể băng và thạch anh trong suốt! Khi ánh sáng đi qua các tinh thể này, chúng tán sắc thành muôn tia sáng rực rỡ.',
  },
  {
    id: 'landmark-astral-observatory',
    kind: 'astral_observatory',
    nameVi: '🔭 Đài Thiên Văn Tinh Tú',
    icon: '🔭',
    x: 88,
    z: 68,
    radius: 14,
    colorHex: 0xffd700,
    isRealWonder: false,
    factShortVi:
      'Nơi các nhà thám hiểm dùng kính thiên văn ngắm mặt trăng, hành tinh và dải ngân hà.',
    voiceAge6Vi:
      'Kìa bé ơi! Đài Thiên Văn Tinh Tú có chiếc kính khổng lồ giúp chúng mình nhìn thật gần các ngôi sao và mặt trăng đấy!',
    voiceAge9Vi:
      'Đài Thiên Văn Tinh Tú là nơi quan sát bầu trời đêm! Các kính thiên văn khổng lồ thu thập ánh sáng từ những ngôi sao cách Trái Đất hàng triệu năm ánh sáng.',
  },
  {
    id: 'landmark-moon-shrine',
    kind: 'moon_shrine',
    nameVi: '🌙 Đền Cổ Ánh Trăng',
    icon: '🌙',
    x: 0,
    z: -92,
    radius: 13,
    colorHex: 0xc792ff,
    isRealWonder: false,
    factShortVi:
      'Ngôi đền cổ soi bóng mặt trăng, nơi kể những câu chuyện về thủy triều và tuần trăng.',
    voiceAge6Vi:
      'Lung linh quá! Đền Cổ Ánh Trăng sáng dịu dàng như chị Hằng trên bầu trời đêm vậy!',
    voiceAge9Vi:
      'Đền Cổ Ánh Trăng tôn vinh vẻ đẹp của Mặt Trăng! Bé có biết lực hấp dẫn của Mặt Trăng chính là nguyên nhân tạo ra thủy triều lên xuống trên các đại dương Trái Đất không?',
  },
  {
    id: 'landmark-dragon-colosseum',
    kind: 'dragon_colosseum',
    nameVi: '🐉 Đấu Trường Rồng Cổ Đại',
    icon: '🐉',
    x: 0,
    z: 92,
    radius: 14,
    colorHex: 0xff7043,
    isRealWonder: false,
    factShortVi:
      'Đấu trường huyền thoại với những cột đá cổ kính, nơi các chiến binh rồng thử sức bền bỉ.',
    voiceAge6Vi:
      'Oai phong quá! Bé đến Đấu Trường Rồng Cổ Đại rồi, nơi những chú rồng dũng cảm luyện tập bay lượn đấy!',
    voiceAge9Vi:
      'Chào mừng đến Đấu Trường Rồng Cổ Đại! Công trình hình tròn này lấy cảm hứng từ những đấu trường cổ đại, nơi các hiệp sĩ rèn luyện lòng dũng cảm và tinh thần thượng võ.',
  },
  {
    id: 'landmark-eiffel-tower',
    kind: 'eiffel_tower',
    nameVi: '🗼 Tháp Eiffel',
    icon: '🗼',
    x: 128,
    z: -195,
    radius: 15,
    colorHex: 0xffd166,
    isRealWonder: true,
    countryVi: 'Pháp',
    continentVi: 'Châu Âu',
    factShortVi:
      'Tháp sắt cao 330m tại Paris, nước Pháp — mùa hè tháp có thể cao thêm khoảng 15cm vì giãn nở nhiệt!',
    voiceAge6Vi:
      'Oa! Đây là Tháp Eiffel ở nước Pháp! Tháp bằng sắt cao vút như chạm tới mây và tối đến lại sáng đèn lấp lánh đấy bé ơi!',
    voiceAge9Vi:
      'Tháp Eiffel nằm tại thủ đô Paris, nước Pháp, cao khoảng ba trăm ba mươi mét và được ghép từ hơn mười tám nghìn thanh sắt! Điều kỳ diệu là vào mùa hè nắng nóng, kim loại giãn nở khiến tháp có thể cao thêm tới mười lăm xăng-ti-mét đấy!',
  },
  {
    id: 'landmark-great-pyramid',
    kind: 'great_pyramid',
    nameVi: '🔺 Đại Kim Tự Tháp Giza',
    icon: '🔺',
    x: 215,
    z: -55,
    radius: 16,
    colorHex: 0xf4b942,
    isRealWonder: true,
    countryVi: 'Ai Cập',
    continentVi: 'Châu Phi',
    factShortVi: 'Kỳ quan 4.500 năm tuổi ở Ai Cập, được xếp từ hơn 2 triệu khối đá vôi khổng lồ!',
    voiceAge6Vi:
      'Tuyệt quá! Đây là Đại Kim Tự Tháp Giza ở Ai Cập! Người xưa đã xếp hàng triệu viên đá khổng lồ thành hình tam giác siêu cao giữa sa mạc đấy!',
    voiceAge9Vi:
      'Đại Kim Tự Tháp Giza ở Ai Cập đã khoảng bốn nghìn năm trăm năm tuổi và là kỳ quan cổ đại duy nhất còn tồn tại đến ngày nay! Công trình được xây từ hơn hai triệu khối đá vôi khổng lồ, nặng hàng tấn mỗi khối.',
  },
  {
    id: 'landmark-great-wall',
    kind: 'great_wall',
    nameVi: '🏯 Vạn Lý Trường Thành',
    icon: '🏯',
    x: -62,
    z: -218,
    radius: 15,
    colorHex: 0xd9a05b,
    isRealWonder: true,
    countryVi: 'Trung Quốc',
    continentVi: 'Châu Á',
    factShortVi:
      'Bức tường đá dài hơn 21.000 km uốn lượn qua núi non Trung Quốc với hàng nghìn tháp canh báo hiệu.',
    voiceAge6Vi:
      'Kìa bé! Đây là Vạn Lý Trường Thành ở Trung Quốc! Bức tường đá dài ngoằng uốn lượn trên đỉnh núi giống như một chú rồng khổng lồ vậy!',
    voiceAge9Vi:
      'Vạn Lý Trường Thành của Trung Quốc trải dài hơn hai mươi mốt nghìn ki-lô-mét dọc theo các dãy núi hùng vĩ! Ngày xưa, người lính đứng trên các tháp canh dùng khói ban ngày và lửa ban đêm để truyền tin đi rất xa.',
  },
  {
    id: 'landmark-taj-mahal',
    kind: 'taj_mahal',
    nameVi: '🕌 Đền Taj Mahal',
    icon: '🕌',
    x: -215,
    z: -80,
    radius: 16,
    colorHex: 0xffe4ec,
    isRealWonder: true,
    countryVi: 'Ấn Độ',
    continentVi: 'Châu Á',
    factShortVi:
      'Cung điện cẩm thạch trắng ở Ấn Độ đổi sắc hồng lúc bình minh, trắng trưa nắng và ánh vàng dưới trăng.',
    voiceAge6Vi:
      'Đẹp như cổ tích! Đây là Đền Taj Mahal bằng đá cẩm thạch trắng tinh ở Ấn Độ, mái vòm tròn cứ lấp lánh dưới nắng đấy bé!',
    voiceAge9Vi:
      'Đền Taj Mahal tại Ấn Độ được xây bằng đá cẩm thạch trắng tinh xảo, là biểu tượng tình yêu nổi tiếng thế giới! Điều kỳ thú là màu đá của ngôi đền đổi sắc theo ánh mặt trời: hồng dịu lúc bình minh, trắng rực giữa trưa và ánh vàng dưới trăng.',
  },
  {
    id: 'landmark-roman-colosseum',
    kind: 'roman_colosseum',
    nameVi: '🏛️ Đấu Trường La Mã Colosseum',
    icon: '🏛️',
    x: 212,
    z: 82,
    radius: 16,
    colorHex: 0xe6b88a,
    isRealWonder: true,
    countryVi: 'Ý',
    continentVi: 'Châu Âu',
    factShortVi:
      'Khán đài đá hình bầu dục gần 2.000 năm tuổi tại Rome, nước Ý với 80 cổng vòm cho 50.000 khán giả.',
    voiceAge6Vi:
      'Oai nghiêm quá! Đây là Đấu Trường La Mã Colosseum ở nước Ý, có rất nhiều ô cửa vòm tròn nối tiếp nhau chứa được cả biển người đấy!',
    voiceAge9Vi:
      'Đấu Trường La Mã Colosseum nằm ở thủ đô Rome, nước Ý, có tuổi đời gần hai nghìn năm! Công trình hình bầu dục vĩ đại này sở hữu tới tám mươi cổng vòm giúp năm mươi nghìn khán giả ra vào nhanh chóng chỉ trong vài phút.',
  },
  {
    id: 'landmark-statue-of-liberty',
    kind: 'statue_of_liberty',
    nameVi: '🗽 Tượng Nữ Thần Tự Do',
    icon: '🗽',
    x: -212,
    z: 45,
    radius: 15,
    colorHex: 0x62e6c8,
    isRealWonder: true,
    countryVi: 'Hoa Kỳ',
    continentVi: 'Châu Mỹ',
    factShortVi:
      'Bức tượng đồng cao 93m ở New York, Mỹ do Pháp tặng — gió biển đã nhuộm lớp đồng thành màu xanh ngọc!',
    voiceAge6Vi:
      'Chào bé! Đây là Tượng Nữ Thần Tự Do ở Hoa Kỳ! Cô giơ cao ngọn đuốc sáng rực để chào đón tàu thuyền từ khắp thế giới đấy!',
    voiceAge9Vi:
      'Tượng Nữ Thần Tự Do đứng sừng sững tại cảng New York, Hoa Kỳ, là món quà tình hữu nghị mà nước Pháp trao tặng! Ban đầu tượng có màu đồng đỏ óng ánh, nhưng qua nhiều năm gặp không khí và hơi muối biển, lớp đồng oxy hóa thành màu xanh ngọc đặc trưng.',
  },
  {
    id: 'landmark-sydney-opera',
    kind: 'sydney_opera',
    nameVi: '⛵ Nhà Hát Con Sò Sydney',
    icon: '⛵',
    x: -88,
    z: 205,
    radius: 15,
    colorHex: 0x9ef0ff,
    isRealWonder: true,
    countryVi: 'Úc',
    continentVi: 'Châu Đại Dương',
    factShortVi:
      'Nhà hát biểu tượng bên vịnh Sydney, nước Úc với mái vòm hình cánh buồm trắng của kiến trúc sư Jørn Utzon.',
    voiceAge6Vi:
      'Hay quá! Đây là Nhà Hát Con Sò Sydney ở nước Úc! Những mái nhà màu trắng cong cong bên biển trông giống hệt cánh buồm và vỏ sò khổng lồ đấy!',
    voiceAge9Vi:
      'Nhà Hát Con Sò Sydney là niềm tự hào của nước Úc tại Châu Đại Dương, do kiến trúc sư Jørn Utzon thiết kế! Các mái vòm hình cánh buồm vươn cao bên vịnh biển được phủ hơn một triệu viên gạch men Thụy Điển lấp lánh dưới nắng.',
  },
  {
    id: 'landmark-ha-long-bay',
    kind: 'ha_long_bay',
    nameVi: '🇻🇳 Vịnh Hạ Long',
    icon: '⛵',
    x: 65,
    z: 218,
    radius: 16,
    colorHex: 0x2ee6b8,
    isRealWonder: true,
    countryVi: 'Việt Nam',
    continentVi: 'Châu Á',
    factShortVi:
      'Di sản Thiên nhiên Thế giới UNESCO của Việt Nam với khoảng 1.600 đảo đá vôi xanh ngọc và Hòn Trống Mái nổi tiếng!',
    voiceAge6Vi:
      'Tự hào quá bé ơi! Đây là Vịnh Hạ Long ở Việt Nam mình đấy! Biển xanh ngọc bích có rất nhiều hòn đảo đá vôi và Hòn Trống Mái siêu đẹp luôn!',
    voiceAge9Vi:
      'Vịnh Hạ Long của Việt Nam được UNESCO công nhận là Di sản Thiên nhiên Thế giới! Vịnh sở hữu khoảng một nghìn sáu trăm hòn đảo đá vôi kỳ vĩ nhô lên từ làn nước xanh ngọc, nổi bật với hang động lung linh và biểu tượng Hòn Trống Mái.',
  },
  {
    id: 'landmark-aurora-palace',
    kind: 'aurora_palace',
    nameVi: '✨ Cung Điện Cực Quang',
    icon: '✨',
    x: 70,
    z: 128,
    radius: 25,
    colorHex: 0x79ffe4,
    isRealWonder: false,
    factShortVi: 'Những dải cực quang xanh tím uốn lượn trên các ngọn tháp băng.',
    voiceAge6Vi: 'Bé nhìn lên các tháp băng kìa! Trên cao có những dải sáng xanh tím đang múa.',
    voiceAge9Vi:
      'Chào mừng bé đến Cung Điện Cực Quang. Các tháp băng phản chiếu những dải sáng uốn lượn phía trên. Hãy thử đi theo Đường Sao để ngắm cung điện từ nhiều phía nhé!',
  },
  {
    id: 'landmark-skywater-isles',
    kind: 'skywater_isles',
    nameVi: '💧 Đảo Thác Ngược',
    icon: '💧',
    x: -92,
    z: 126,
    radius: 25,
    colorHex: 0x47e0ff,
    isRealWonder: false,
    factShortVi: 'Nước từ hồ dưới chân đảo chảy ngược lên những vách đá lơ lửng trên trời.',
    voiceAge6Vi:
      'Kìa bé! Nước đang chảy từ hồ lên những hòn đảo bay. Bé có thấy các giọt sáng đang bay lên không?',
    voiceAge9Vi:
      'Đảo Thác Ngược có ba mỏm đá trôi trên cao. Các luồng nước từ mặt hồ bên dưới xoắn mình lên đảo, cuốn theo những giọt sáng như sao.',
  },
  {
    id: 'landmark-moonlit-mushrooms',
    kind: 'moonlit_mushrooms',
    nameVi: '🍄 Vườn Nấm Ánh Trăng',
    icon: '🍄',
    x: -45,
    z: -126,
    radius: 25,
    colorHex: 0xca94ff,
    isRealWonder: false,
    factShortVi:
      'Những tán nấm khổng lồ tỏa ánh tím hồng, bên dưới là một lối mòn phủ bào tử lấp lánh.',
    voiceAge6Vi:
      'Bé đã đến Vườn Nấm Ánh Trăng! Nhìn những chấm nhỏ bay dưới tán nấm kìa, trông cứ như đom đóm.',
    voiceAge9Vi:
      'Đây là Vườn Nấm Ánh Trăng. Hãy nhìn các phiến sáng xòe ra dưới mũ nấm và những bào tử bé li ti bay dọc lối mòn.',
  },
  {
    id: 'landmark-noel-village',
    kind: 'noel_village',
    ...NOEL_VILLAGE_CENTER,
    nameVi: ADVENTURE_REGIONS.noel_village.nameVi,
    icon: ADVENTURE_REGIONS.noel_village.icon,
    colorHex: ADVENTURE_REGIONS.noel_village.colorHex,
    radius: 24,
    isRealWonder: false,
    factShortVi:
      'Vương quốc của Ông già Noel có xưởng quà, cây thông và khu vui chơi tuyết. Mở bản đồ, chọn Trò chơi để tìm Trượt Tuyết Noel hoặc Tung Tuyết Noel.',
    voiceAge6Vi:
      'Chào bé đến Vùng Đất Noel của Ông già Noel! Bé hãy khám phá xưởng quà, tìm quà quanh cây thông và cùng chơi tuyết nhé!',
    voiceAge9Vi:
      'Tuyết rơi trên xưởng quà của Ông già Noel. Bé có thể săn quà quanh cây thông, trượt qua các cổng cờ hoặc chơi tung tuyết. Mở bản đồ và chọn Trò chơi để tìm đường đến khu vui chơi nhé!',
  },
];

interface ChapterThreshold {
  readonly chapter: number;
  readonly minWonders: number;
  readonly bonusScore: number;
  readonly titleVi: string;
}

const CHAPTER_THRESHOLDS: readonly ChapterThreshold[] = [
  { chapter: 1, minWonders: 2, bonusScore: 250, titleVi: 'Chương 1: Khởi Hành Thám Hiểm' },
  { chapter: 2, minWonders: 5, bonusScore: 400, titleVi: 'Chương 2: Dấu Chân Bốn Phương' },
  { chapter: 3, minWonders: 8, bonusScore: 600, titleVi: 'Chương 3: Hiệp Sĩ Kỳ Quan' },
  { chapter: 4, minWonders: 12, bonusScore: 1000, titleVi: 'Chương 4: Huyền Thoại Vương Quốc' },
];

const SHELTER_KIND_ICONS: Readonly<Record<ShelterKind, string>> = {
  castle: '🏰',
  fairy: '🧚‍♀️',
  mushroom: '🍄',
  crystal: '💎',
  mermaid: '🧜‍♀️',
  candy: '🍭',
  blossom: '🌸',
  starlight: '⭐',
  princess: '👑',
};

/** Create a fresh copy of the colossal landmarks, scaled proportionally with `worldRadius`. */
export function createInitialLandmarks(worldRadius?: number): WorldLandmark[] {
  if (!worldRadius || Math.abs(worldRadius - DEFAULT_CONFIG.worldRadius) < 1) {
    return DEFAULT_LANDMARKS.map((lm) => ({ ...lm }));
  }
  const scale = worldRadius / DEFAULT_CONFIG.worldRadius;
  return DEFAULT_LANDMARKS.map((lm) => ({
    ...lm,
    x: Math.round(lm.x * scale),
    z: Math.round(lm.z * scale),
    radius: Math.max(8, Math.round(lm.radius * Math.min(1.2, Math.max(0.7, scale)))),
  }));
}

/** Look up a landmark by its `id` in `landmarks` (defaults to `DEFAULT_LANDMARKS`). */
export function findLandmarkById(
  id: string | undefined,
  landmarks: readonly WorldLandmark[] = DEFAULT_LANDMARKS,
): WorldLandmark | null {
  if (!id) return null;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i]!;
    if (lm.id === id) return lm;
  }
  return null;
}

/** Return the age-adapted Vietnamese educational narration string for a landmark. */
export function getLandmarkNarrationVi(landmark: WorldLandmark, ageProfile: AgeProfile): string {
  if (ageProfile === 'age9') {
    return (
      landmark.voiceAge9Vi ??
      landmark.factShortVi ??
      landmark.voiceAge6Vi ??
      `Khám phá kỳ quan ${landmark.nameVi}!`
    );
  }
  return (
    landmark.voiceAge6Vi ??
    landmark.factShortVi ??
    landmark.voiceAge9Vi ??
    `Khám phá kỳ quan ${landmark.nameVi}!`
  );
}

/** Map a world coordinate to a kingdom region. */
export function getRegionAt(pos: Vec2, worldRadius = DEFAULT_CONFIG.worldRadius): AdventureRegion {
  const { x, z } = pos;
  const scale = worldRadius / DEFAULT_CONFIG.worldRadius;
  const noelDx = x - NOEL_VILLAGE_CENTER.x * scale;
  const noelDz = z - NOEL_VILLAGE_CENTER.z * scale;
  if (noelDx * noelDx + noelDz * noelDz < (NOEL_VILLAGE_RADIUS * scale) ** 2) {
    return ADVENTURE_REGIONS.noel_village;
  }
  if (Math.hypot(x, z) < 62) {
    return ADVENTURE_REGIONS.royal_citadel;
  }
  if (Math.hypot(x - FAIRY_REALM_CENTER.x, z - FAIRY_REALM_CENTER.z) < FAIRY_REALM_RADIUS) {
    return ADVENTURE_REGIONS.fairy_realm;
  }
  if (z <= -62 && Math.abs(x) <= 85) {
    return ADVENTURE_REGIONS.mushroom_woods;
  }
  if (x < -40 && z < -20) {
    return ADVENTURE_REGIONS.blossom_valley;
  }
  if (x > 40 && z < -20) {
    return ADVENTURE_REGIONS.candy_highlands;
  }
  if (x < -40 && z >= -20) {
    return ADVENTURE_REGIONS.mermaid_lagoon;
  }
  if (x > 40 && z >= 40) {
    return ADVENTURE_REGIONS.starlight_peaks;
  }
  return ADVENTURE_REGIONS.crystal_sanctum;
}

/** Return the deterministic climate specification for a given kingdom region ID. */
export function getClimateForRegion(regionId: AdventureRegionId): RegionClimate {
  return REGION_CLIMATES[regionId];
}

/** Deterministically map any world coordinate `(x, z)` to its local regional climate. */
export function getClimateAt(pos: Vec2, worldRadius?: number): RegionClimate {
  return REGION_CLIMATES[getRegionAt(pos, worldRadius).id];
}

export interface NearestWonderTarget {
  readonly id: string;
  readonly nameVi: string;
  readonly icon: string;
  readonly x: number;
  readonly z: number;
  readonly distance: number;
  readonly isLandmark: boolean;
}

/** Find the closest undiscovered sanctuary palace or colossal landmark from `pos`. */
export function findNearestUndiscoveredWonder(
  pos: Vec2,
  state: Pick<
    GameState,
    'shelters' | 'discoveredShelterIds' | 'landmarks' | 'discoveredLandmarkIds'
  >,
): NearestWonderTarget | null {
  const shelters = state.shelters ?? [];
  const discoveredShelters = state.discoveredShelterIds ?? [];
  const landmarks = state.landmarks ?? [];
  const discoveredLandmarks = state.discoveredLandmarkIds ?? [];

  let best: NearestWonderTarget | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < shelters.length; i++) {
    const s = shelters[i]!;
    if (discoveredShelters.includes(s.id)) continue;
    const d = Math.hypot(pos.x - s.x, pos.z - s.z);
    if (d < bestDist) {
      bestDist = d;
      best = {
        id: s.id,
        nameVi: s.nameVi,
        icon: SHELTER_KIND_ICONS[s.kind],
        x: s.x,
        z: s.z,
        distance: d,
        isLandmark: false,
      };
    }
  }

  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i]!;
    if (discoveredLandmarks.includes(lm.id)) continue;
    const d = Math.hypot(pos.x - lm.x, pos.z - lm.z);
    if (d < bestDist) {
      bestDist = d;
      best = {
        id: lm.id,
        nameVi: lm.nameVi,
        icon: lm.icon,
        x: lm.x,
        z: lm.z,
        distance: d,
        isLandmark: true,
      };
    }
  }

  return best;
}

function computeTargetChapter(totalWonders: number): number {
  let ch = 0;
  for (let i = 0; i < CHAPTER_THRESHOLDS.length; i++) {
    const spec = CHAPTER_THRESHOLDS[i]!;
    if (totalWonders >= spec.minWonders) {
      ch = spec.chapter;
    }
  }
  return ch;
}

/**
 * Pure per-tick adventure check (NEVER touches `state.rng`):
 * - Tracks current biome region and emits `region_discovered` (no score/XP) on first visit.
 * - Tracks `currentLandmarkId` inside `lm.radius` and emits `landmark_visit` (no score/XP) on revisit.
 * - Discovers colossal landmarks within `lm.radius` (+200 score, +12 XP, full dash, +25 butterfly).
 * - Advances `adventureChapter` across 2 / 5 / 8 / 12 total wonders with bonus score & XP.
 */
export function stepAdventure(state: GameState): GameState {
  const head = state.snake[0];
  if (head === undefined) return state;

  const landmarks = state.landmarks ?? DEFAULT_LANDMARKS;
  const prevDiscoveredLandmarks = state.discoveredLandmarkIds ?? [];
  const prevLandmarkId = state.currentLandmarkId ?? null;
  const discoveredShelters = state.discoveredShelterIds ?? [];
  const prevVisitedRegions = state.visitedRegionIds ?? ['royal_citadel'];
  const prevRegionId = state.currentRegionId ?? 'royal_citadel';
  const prevChapter = state.adventureChapter ?? 0;

  const region = getRegionAt(head, state.config.worldRadius);
  const nextRegionId = region.id;
  const isNewRegion = !prevVisitedRegions.includes(nextRegionId);

  let currentLandmark: WorldLandmark | null = null;
  let newlyDiscoveredLandmarks: WorldLandmark[] | null = null;
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i]!;
    const dx = head.x - lm.x;
    const dz = head.z - lm.z;
    if (dx * dx + dz * dz <= lm.radius * lm.radius) {
      if (currentLandmark === null) {
        currentLandmark = lm;
      }
      if (!prevDiscoveredLandmarks.includes(lm.id)) {
        if (newlyDiscoveredLandmarks === null) newlyDiscoveredLandmarks = [lm];
        else newlyDiscoveredLandmarks.push(lm);
      }
    }
  }

  const nextLandmarkId = currentLandmark ? currentLandmark.id : null;
  const revisitedLandmark =
    currentLandmark !== null &&
    prevLandmarkId !== currentLandmark.id &&
    prevDiscoveredLandmarks.includes(currentLandmark.id)
      ? currentLandmark
      : null;

  const nextLandmarkCount =
    prevDiscoveredLandmarks.length +
    (newlyDiscoveredLandmarks ? newlyDiscoveredLandmarks.length : 0);
  const totalWonders = discoveredShelters.length + nextLandmarkCount;
  const targetChapter = Math.max(prevChapter, computeTargetChapter(totalWonders));

  // Fast path: zero allocations when staying in the same region & same landmark with no new wonders/chapters.
  if (
    !isNewRegion &&
    nextRegionId === prevRegionId &&
    nextLandmarkId === prevLandmarkId &&
    newlyDiscoveredLandmarks === null &&
    revisitedLandmark === null &&
    targetChapter === prevChapter
  ) {
    return state;
  }

  let events = state.events;
  let eventSeq = state.eventSeq;
  let score = state.score;
  let best = state.best;
  let level = state.level;
  let xp = state.xp;
  let dashEnergy = state.dashEnergy;
  let butterflyCharge = state.butterflyCharge;

  const visitedRegionIds = isNewRegion ? [...prevVisitedRegions, nextRegionId] : prevVisitedRegions;
  if (isNewRegion) {
    const regionEv: EventDraft = {
      kind: 'region_discovered',
      regionId: nextRegionId,
      cell: head,
      messageVi:
        nextRegionId === 'fairy_realm'
          ? '🧚‍♀️ Chào mừng bé đến Vương Quốc Thần Tiên! Các chị tiên đang chờ bé đó ✨'
          : `🗺️ Khám phá vùng đất mới: ${region.nameVi}! ✨`,
    };
    const appended = appendEvents(events, eventSeq, [regionEv]);
    events = appended.events;
    eventSeq = appended.eventSeq;
  }

  let discoveredLandmarkIds = prevDiscoveredLandmarks;
  if (newlyDiscoveredLandmarks !== null) {
    const addedIds: string[] = [];
    for (const lm of newlyDiscoveredLandmarks) {
      addedIds.push(lm.id);
      const placeTag = lm.countryVi ? ` (${lm.countryVi})` : '';
      const lmDraft: EventDraft = {
        kind: 'landmark_discovered',
        landmarkId: lm.id,
        points: LANDMARK_DISCOVERY_SCORE,
        cell: head,
        messageVi: `✨ KHÁM PHÁ KỲ QUAN: ${lm.nameVi}${placeTag}! (+${LANDMARK_DISCOVERY_SCORE}đ) 🌟`,
      };
      const appended = appendEvents(events, eventSeq, [lmDraft]);
      const xpRes = applyXpAndScore({
        score,
        best,
        level,
        xp,
        gainXp: LANDMARK_DISCOVERY_XP,
        points: LANDMARK_DISCOVERY_SCORE,
        events: appended.events,
        eventSeq: appended.eventSeq,
        cell: head,
      });
      score = xpRes.score;
      best = xpRes.best;
      level = xpRes.level;
      xp = xpRes.xp;
      events = xpRes.events;
      eventSeq = xpRes.eventSeq;
      dashEnergy = 100;
      butterflyCharge = Math.min(100, butterflyCharge + LANDMARK_BUTTERFLY_CHARGE_BONUS);
    }
    discoveredLandmarkIds = [...prevDiscoveredLandmarks, ...addedIds];
  }

  if (revisitedLandmark !== null) {
    const placeTag = revisitedLandmark.countryVi ? ` (${revisitedLandmark.countryVi})` : '';
    const visitEv: EventDraft = {
      kind: 'landmark_visit',
      landmarkId: revisitedLandmark.id,
      cell: head,
      messageVi: `🧭 Ghé thăm ${revisitedLandmark.nameVi}${placeTag}! ✨`,
    };
    const appended = appendEvents(events, eventSeq, [visitEv]);
    events = appended.events;
    eventSeq = appended.eventSeq;
  }

  if (targetChapter > prevChapter) {
    for (let i = 0; i < CHAPTER_THRESHOLDS.length; i++) {
      const spec = CHAPTER_THRESHOLDS[i]!;
      if (spec.chapter <= prevChapter || spec.chapter > targetChapter) continue;
      const chDraft: EventDraft = {
        kind: 'chapter_complete',
        chapter: spec.chapter,
        points: spec.bonusScore,
        cell: head,
        messageVi: `👑 Hoàn thành ${spec.titleVi}! (+${spec.bonusScore}đ) 🏆`,
      };
      const appended = appendEvents(events, eventSeq, [chDraft]);
      const xpRes = applyXpAndScore({
        score,
        best,
        level,
        xp,
        gainXp: CHAPTER_XP_REWARD,
        points: spec.bonusScore,
        events: appended.events,
        eventSeq: appended.eventSeq,
        cell: head,
      });
      score = xpRes.score;
      best = xpRes.best;
      level = xpRes.level;
      xp = xpRes.xp;
      events = xpRes.events;
      eventSeq = xpRes.eventSeq;
    }
  }

  let leaderboard = state.leaderboard;
  let playerRank = state.playerRank;
  let crownTarget = state.crownTarget;
  if (level !== state.level) {
    const board = computeLeaderboard({
      playerName: state.playerName,
      playerLevel: level,
      bots: state.bots,
      activeBossId: state.activeBossId,
    });
    leaderboard = board.leaderboard;
    playerRank = board.playerRank;
    crownTarget = board.crownTarget;
  }

  return {
    ...state,
    discoveredLandmarkIds,
    currentLandmarkId: nextLandmarkId,
    visitedRegionIds,
    currentRegionId: nextRegionId,
    adventureChapter: targetChapter,
    score,
    best,
    level,
    xp,
    dashEnergy,
    butterflyCharge,
    leaderboard,
    playerRank,
    crownTarget,
    events,
    eventSeq,
  };
}
