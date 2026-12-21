import type { Sport } from './supabase';
import { formatTeamShort } from './teams';

export type Lang = 'vi' | 'en' | 'zh';

export const LANG_OPTIONS: Array<{ code: Lang; label: string }> = [
  { code: 'en', label: 'EN' },
  { code: 'vi', label: 'VI' },
  { code: 'zh', label: '中文' },
];

const DICT = {
  vi: {
    brandSubtitle: 'Thông số trận đấu & Dòng tiền thị trường',
    liveSync: 'Live Sync',
    dbError: 'Lỗi DB',
    tabTips: 'Tín hiệu (Tips)',
    tabBookMap: 'Kịch bản nhà cái',
    kpiTotalMatches: 'Tổng trận (24h+)',
    kpiUpdated: 'Cập nhật',
    kpiSoccer: 'Bóng đá',
    kpiSoccerSub: '1X2 · Over 2.5 · Handicap',
    kpiUsSub: 'Mô phỏng · Splits · Dòng tiền',
    kpiBookMap: 'Kịch bản nhà cái',
    kpiSharpCount: 'Tín hiệu Sharp',
    filterAll: 'Tất cả',
    filterSoccer: 'Bóng đá',
    filterUpcoming: 'Sắp đá',
    filterRecent24h: 'Đã đá (24h)',
    filterToday: 'Hôm nay',
    filterTomorrow: 'Ngày mai',
    filterAllDays: 'Tất cả (24h+)',
    filterStrongOnly: 'Tín hiệu mạnh',
    sortLabel: 'Xếp',
    sortKickoff: 'Giờ đá',
    sortSignal: 'Độ mạnh tín hiệu',
    searchPlaceholder: 'Tìm đội hoặc giải...',
    showing: 'Hiển thị',
    matchesUnit: 'trận',
    paywallOn: 'Đang bật chế độ khóa VIP',
    paywallOff: 'Chế độ kiểm tra (mở toàn bộ thông số)',
    noMatchesDb: 'Chưa có trận đấu nào trong 24h gần nhất',
    noMatchesFilter: 'Không có trận nào khớp bộ lọc hiện tại',
    noMatchesHint: 'Thử bấm "Tất cả (24h+)" hoặc "Đã đá (24h)" để xem lại các trận vừa kết thúc.',
    collapse: 'Thu gọn',
    preview: 'Xem trước',
    details: 'Chi tiết thông số',
    vipLockedTitle: 'Nội dung VIP đã được khóa trên máy chủ',
    vipLockedDesc: 'Kèo chốt, tỉ lệ Over 2.5, thông số Tài/Xỉu & Asian Handicap và mô phỏng NBA chỉ mở cho thành viên VIP.',
    vipSectionTitle: 'Chi tiết dữ liệu phân tích',
    openBookMapBtn: 'Mở Kịch bản nhà cái',
    soccerBox1: 'Thông số 1X2 & Over 2.5',
    soccerBox2: 'Phân tích Over 2.5 & Asian Handicap',
    soccerO25Prob: 'Tỉ lệ Over 2.5',
    soccerFav: 'Cửa trên',
    soccerMarketHint: 'Gợi ý thị trường',
    soccerPolyFlow: 'Dòng tiền lớn',
    soccerPending: 'Đang chờ duyệt thông số',
    soccerFairAh: 'Kèo hợp lý',
    soccerMarketLine: 'Thị trường',
    soccerDeepTrap: 'Cảnh báo kèo chấp sâu (Deep Trap) — cần thận trọng khi chọn cửa dưới.',
    usBox1: 'Dự báo mô hình (10.000 kịch bản)',
    usBox2: 'Tỷ lệ vé / tiền & Định hướng nhà cái',
    homeWinProb: 'Xác suất thắng của',
    projScore: 'Dự kiến',
    simId: 'Mã mô phỏng',
    tickets: 'vé',
    money: 'tiền',
    lineup: 'Đội hình',
    note: 'Ghi chú',
    deltaNote: 'Ghi chú chênh lệch',
    wallets: 'ví',
    footerText: 'Sir Handicap — Dữ liệu thể thao & Kịch bản nhà cái',
    // Book Map & Treemap
    bmTitle: 'Kịch bản nhà cái',
    bmSubtitle: 'Diện tích ô = thanh khoản ($) · Xanh = nhà cái lời · Đỏ = rủi ro · Chạm ô để soi ma trận 2D',
    bmModeEv: 'Rủi ro (EV)',
    bmModeStake: 'Thanh khoản $',
    bmScopeLive: 'Sắp đá / Đang đá',
    bmScope24h: '24h gần nhất',
    bmEmpty: 'Chưa có trận nào trong nhóm này có dữ liệu Kịch bản nhà cái.',
    bmLiquidity: 'Thanh khoản',
    downloadCard: 'Tải ảnh Kịch bản nhà cái (PNG)',
    exportingCard: 'Đang tạo ảnh...',
    vegasNeeds: 'Phe Chị cái muốn (để nhà cái có lời)',
    totalCounted: 'Tiền vào trận',
    lineMovement: 'Biến động kèo',
    bestCase: 'Chị cái thích nhất (Lời nhiều nhất)',
    worstCase: 'Chị cái sợ nhất (Lỗ nhiều nhất)',
    vegasLoss: 'Vegas lỗ',
    vegasProfit: 'Vegas lời',
    expectedPl: 'Expected P/L',
    heatmapTitle: 'Kịch bản lời / lỗ của Chị cái',
    heatmapLegend: 'Xanh lá (+) = Chị cái lời · Đỏ (-) = Chị cái lỗ · Khung vàng = Chị cái thích / sợ',
    heatmapDeltaLegend: 'Chênh lệch Live = Cộng dồn In-game trừ Snapshot Trước trận (tiền mới đổ vào trong trận)',
    totalCombinedPoints: 'Tổng điểm 2 đội',
    marginAxis: 'Cách biệt',
    rowTotalCol: 'Tổng hàng',
    rowTotalHint: '(bất kể O/U)',
    ifUnder: 'Nếu trận Under',
    ifOver: 'Nếu trận Over',
    vegasExpProfit: 'Nhà cái lời',
    vegasExpLoss: 'Nhà cái lỗ',
    regardlessWinner: 'bất kể thắng/thua',
    regardlessOu: 'bất kể Over/Under',
    coverSummaryPrefix: 'Tổng cửa',
    liquidityBreakdown: 'Phân rã thanh khoản thị trường',
    liquiditySource: 'Nguồn thanh khoản',
    liquidityVolume: 'Khối lượng',
    bettingSplitsTitle: 'Góc nhìn người chơi: Số người chọn vs Lượng tiền',
    soccerFlowTitle: 'Thông số Tài/Xỉu & Dòng tiền',
    refOdds1x2: 'Tỷ lệ 1X2 tham khảo',
    // Snapshot bar
    snapPregame: 'Snapshot Trước trận',
    snapIngame: 'Cộng dồn In-game',
    snapDelta: 'Δ Biến động Live',
    snapFrozenAt: 'Đã đóng băng lúc',
    snapPreLive: 'Chưa đá — tự đóng băng đúng giờ bóng lăn',
    snapNoIngameYet: 'Trận chưa bắt đầu hoặc chưa có thêm dữ liệu In-game.',
    snapDeltaStake: 'Tiền phát sinh trong trận',
    booksBest: 'CHỊ CÁI THÍCH',
    booksWorst: 'CHỊ CÁI SỢ',
    view4x4: 'Chuẩn 4×4',
    viewCompact: 'Gọn theo Line',
    viewSoccerPl: 'P/L Nhà cái (1X2 × O/U)',
    viewSoccerDc: 'Xác suất Dixon-Coles 4×4',
    notPossible: 'Không thể',
    // Tiers & statuses
    tierSharp: 'Sharp · Đồng thuận',
    tierGood: 'Tín hiệu tốt',
    tierWatch: 'Theo dõi',
    tierNone: 'Cơ bản',
    sigOver25: 'Tài 2.5',
    sigOver25Btts: 'Tài 2.5 hoặc BTTS',
    o25Pass: 'Đạt chuẩn Over 2.5',
    o25Loose: 'Cân nhắc Over 2.5',
    o25Skip: 'Bỏ qua Over 2.5',
    diagAgree: 'Đồng thuận đa sàn',
    diagConflict: 'Lệch pha giữa các sàn',
    diagDeep: 'Kèo chấp sâu',
    diagSingle: 'Tham khảo 1 sàn',
    underDeep: 'Under sâu',
    underNear: 'Under sát',
    overNear: 'Over sát',
    overDeep: 'Over sâu',
    winWord: 'thắng',
    drawWord: 'Hòa',
    noCoverWord: 'thắng, k.cover',
    winOrTieWord: 'thắng / Hòa',
    // Phase 3A Auth & Access Control
    authLoginBtn: 'Đăng nhập',
    authLogoutBtn: 'Đăng xuất',
    authAdminBtn: 'Quản trị',
    authModalLoginTitle: 'Đăng nhập tài khoản',
    authModalRegTitle: 'Tạo tài khoản mới',
    authTabLogin: 'Đăng nhập',
    authTabRegister: 'Đăng ký',
    authEmailLabel: 'Email',
    authPasswordLabel: 'Mật khẩu',
    authPasswordHint: 'Tối thiểu 6 ký tự',
    authSubmitLogin: 'Đăng nhập ngay',
    authSubmitRegister: 'Tạo tài khoản',
    authProcessing: 'Đang xử lý...',
    authClose: 'Đóng',
    roleAdmin: 'Admin',
    roleVip: 'VIP',
    roleFree: 'Free',
    vipDaysLeft: 'ngày',
    badgePublicFree: 'Miễn phí',
    badgeVipOnly: 'VIP',
    filterPublicOnly: 'Kèo mở (Free)',
    lockedTipsTitle: 'Kèo phân tích dành riêng cho thành viên VIP',
    lockedTipsGuestDesc: 'Đăng nhập tài khoản VIP để xem toàn bộ thông số kèo chốt, mô phỏng và xác suất. Các trận gắn nhãn "Miễn phí" luôn mở công khai.',
    lockedTipsFreeDesc: 'Tài khoản của bạn đang ở gói Free. Hãy liên hệ quản trị viên để kích hoạt quyền VIP, hoặc xem các trận gắn nhãn "Miễn phí".',
    lockedBmTitle: 'Kịch bản nhà cái chi tiết dành riêng cho VIP',
    lockedBmDesc: 'Ma trận nhiệt 2D và phân tích định hướng nhà cái của trận này đang được khóa ở máy chủ. Hãy đăng nhập tài khoản VIP hoặc chọn trận gắn nhãn "Miễn phí".',
    statusVipUnlocked: 'Tài khoản VIP · Mở khóa toàn bộ',
    statusAdminUnlocked: 'Quyền Admin · Mở khóa toàn bộ',
    statusFreeLimited: 'Gói Free · Xem công khai các trận Admin mở',
    kickoffTbd: 'Chưa rõ giờ',
    simDisclaimer: 'Lưu ý: Các con số P/L và thanh khoản là mô phỏng độ lớn thị trường để tham khảo xu hướng, không phải số liệu kế toán chính xác của nhà cái.',
    moneyRecordedAt: 'Dòng tiền ghi nhận',
    moneyChangedAt: 'Đổi số liệu gần nhất',
    justNow: 'vừa xong',
    minsAgo: 'phút trước',
    hoursAgo: 'giờ trước',
    batchExportBtn: 'Tải nhiều ảnh (Admin)',
    batchExportTitle: 'Chọn các trận cần xuất ảnh Heatmap (PNG)',
    batchSelectAll: 'Chọn tất cả',
    batchClear: 'Bỏ chọn',
    batchStart: 'Tải ảnh đã chọn',
    batchProgress: 'Đang xuất',
    batchHint: 'Ảnh sẽ tải lần lượt theo ngôn ngữ đang chọn. Nếu trình duyệt hỏi cho phép tải nhiều tệp, hãy chọn Cho phép.',
    flowDirTitle: 'Dòng tiền cá mập chọn (phe người chơi)',
    flowDirStrong: 'Mạnh',
    flowDirLean: 'Nghiêng nhẹ',
    flowDirConflict: 'Xung đột',
    flowDirNeutral: 'Cân bằng — chưa có tín hiệu lệch rõ',
    splitsPeopleLabel: 'Số người',
    splitsMoneyLabel: 'Lượng tiền',
    splitsSpreadPrefix: 'Kèo cách biệt',
    splitsTotalPrefix: 'Tổng điểm',
    splitsLineWord: 'mốc',
    splitsAboveWord: 'Trên',
    splitsBelowWord: 'Dưới',
    copyMatchTitle: 'Sao chép tên trận',
    copiedLabel: 'Đã chép',
  },
  en: {
    brandSubtitle: 'Sports Analytics & Market Book Map',
    liveSync: 'Live Sync',
    dbError: 'DB Error',
    tabTips: 'Signals (Tips)',
    tabBookMap: 'Book Map',
    kpiTotalMatches: 'Tracked Games (24h+)',
    kpiUpdated: 'Updated',
    kpiSoccer: 'Soccer',
    kpiSoccerSub: '1X2 · Over 2.5 · Handicap',
    kpiUsSub: 'Sim · Splits · Money Flow',
    kpiBookMap: 'Book Maps Ready',
    kpiSharpCount: 'Sharp Signals',
    filterAll: 'All',
    filterSoccer: 'Soccer',
    filterUpcoming: 'Upcoming',
    filterRecent24h: 'Finished (24h)',
    filterToday: 'Today',
    filterTomorrow: 'Tomorrow',
    filterAllDays: 'All (24h+)',
    filterStrongOnly: 'Strong Only',
    sortLabel: 'Sort',
    sortKickoff: 'Kickoff',
    sortSignal: 'Signal Strength',
    searchPlaceholder: 'Search team or league...',
    showing: 'Showing',
    matchesUnit: 'games',
    paywallOn: 'VIP Paywall Active',
    paywallOff: 'Preview Mode (All Stats Unlocked)',
    noMatchesDb: 'No matches synced in the last 24 hours',
    noMatchesFilter: 'No matches match the current filters',
    noMatchesHint: 'Try switching to "All (24h+)" or "Finished (24h)" to review recent games.',
    collapse: 'Collapse',
    preview: 'Preview',
    details: 'Match Stats',
    vipLockedTitle: 'VIP Analysis Locked on Server',
    vipLockedDesc: 'Final picks, Over 2.5 probabilities, Asian Handicap fair lines, and NBA simulations are exclusive to VIP members.',
    vipSectionTitle: 'Detailed Match Analysis',
    openBookMapBtn: 'Open Book Map',
    soccerBox1: '1X2 & Over 2.5 Metrics',
    soccerBox2: 'Over 2.5 & Asian Handicap',
    soccerO25Prob: 'Over 2.5 Probability',
    soccerFav: 'Favorite',
    soccerMarketHint: 'Market Direction',
    soccerPolyFlow: 'Whale Flow',
    soccerPending: 'Pending review',
    soccerFairAh: 'Fair Line',
    soccerMarketLine: 'Market',
    soccerDeepTrap: 'Deep Trap Warning — use caution backing the underdog on deep lines.',
    usBox1: 'Model Projection (10,000 Sims)',
    usBox2: 'Betting Splits & Market Exposure',
    homeWinProb: 'Win Prob:',
    projScore: 'Projected',
    simId: 'Sim ID',
    tickets: 'tickets',
    money: 'money',
    lineup: 'Lineup',
    note: 'Note',
    deltaNote: 'Delta Note',
    wallets: 'wallets',
    footerText: 'Sir Handicap — Sports Analytics & Market Book Map',
    bmTitle: 'Market Book Map',
    bmSubtitle: 'Tile size = liquidity ($) · Green = Books profit · Red = Books exposure · Tap any tile for 2D Matrix',
    bmModeEv: 'Exposure (EV)',
    bmModeStake: 'Liquidity $',
    bmScopeLive: 'Upcoming / Live',
    bmScope24h: 'Last 24h',
    bmEmpty: 'No Book Map data available in this filter.',
    bmLiquidity: 'Liquidity',
    downloadCard: 'Download Card (PNG)',
    exportingCard: 'Generating...',
    vegasNeeds: 'What the House Wants (books side)',
    totalCounted: 'Tracked Liquidity',
    lineMovement: 'Line Movement',
    bestCase: 'House Dream (Max Profit)',
    worstCase: 'House Nightmare (Max Loss)',
    vegasLoss: 'Vegas Loss',
    vegasProfit: 'Vegas Profit',
    expectedPl: 'Expected P/L',
    heatmapTitle: 'House Profit / Loss Scenarios',
    heatmapLegend: 'Green (+) = House profit · Red (-) = House loss · Gold border = House Dream / Nightmare',
    heatmapDeltaLegend: 'Live Delta = In-game Cumulative minus Pre-game Snapshot (in-play money shift)',
    totalCombinedPoints: 'Total Combined Points',
    marginAxis: 'Margin',
    rowTotalCol: 'Row Total',
    rowTotalHint: '(any O/U)',
    ifUnder: 'If Under',
    ifOver: 'If Over',
    vegasExpProfit: 'House Profit',
    vegasExpLoss: 'House Loss',
    regardlessWinner: 'regardless of spread',
    regardlessOu: 'regardless of O/U',
    coverSummaryPrefix: 'Total',
    liquidityBreakdown: 'Market Liquidity Breakdown',
    liquiditySource: 'Source / Venue',
    liquidityVolume: 'Volume',
    bettingSplitsTitle: 'Bettors Side: Crowd vs Money',
    soccerFlowTitle: 'Totals & Market Flow',
    refOdds1x2: 'Reference 1X2 Odds',
    snapPregame: 'Pre-game Snapshot',
    snapIngame: 'In-game Cumulative',
    snapDelta: 'Live Delta (Δ)',
    snapFrozenAt: 'Frozen at',
    snapPreLive: 'Pre-game — auto-freezes at kickoff',
    snapNoIngameYet: 'Game has not started yet or no live trade updates received.',
    snapDeltaStake: 'In-game volume added',
    booksBest: 'HOUSE DREAM',
    booksWorst: 'HOUSE NIGHTMARE',
    view4x4: '4×4 Grid',
    viewCompact: 'Compact Line',
    viewSoccerPl: 'Books P/L (1X2 × O/U)',
    viewSoccerDc: 'Dixon-Coles 4×4',
    notPossible: 'Not possible',
    tierSharp: 'Sharp · Consensus',
    tierGood: 'Strong Signal',
    tierWatch: 'Watchlist',
    tierNone: 'Standard',
    sigOver25: 'Over 2.5',
    sigOver25Btts: 'Over 2.5 or BTTS',
    o25Pass: 'Over 2.5 Pass',
    o25Loose: 'Over 2.5 Lean',
    o25Skip: 'Skip Over 2.5',
    diagAgree: 'Multi-Venue Consensus',
    diagConflict: 'Venue Split / Conflict',
    diagDeep: 'Deep Handicap',
    diagSingle: 'Single Venue Reference',
    underDeep: 'Deep Under',
    underNear: 'Near Under',
    overNear: 'Near Over',
    overDeep: 'Deep Over',
    winWord: 'win',
    drawWord: 'Draw',
    noCoverWord: 'win, no cover',
    winOrTieWord: 'win / Tie',
    // Phase 3A Auth & Access Control
    authLoginBtn: 'Sign In',
    authLogoutBtn: 'Sign Out',
    authAdminBtn: 'Admin',
    authModalLoginTitle: 'Sign In to Sir Handicap',
    authModalRegTitle: 'Create Free Account',
    authTabLogin: 'Sign In',
    authTabRegister: 'Register',
    authEmailLabel: 'Email',
    authPasswordLabel: 'Password',
    authPasswordHint: 'Minimum 6 characters',
    authSubmitLogin: 'Sign In',
    authSubmitRegister: 'Create Account',
    authProcessing: 'Processing...',
    authClose: 'Close',
    roleAdmin: 'Admin',
    roleVip: 'VIP',
    roleFree: 'Free',
    vipDaysLeft: 'd left',
    badgePublicFree: 'Free Pick',
    badgeVipOnly: 'VIP',
    filterPublicOnly: 'Free Picks',
    lockedTipsTitle: 'VIP Members Only Analysis',
    lockedTipsGuestDesc: 'Sign in with a VIP account to unlock full picks, projections, and probabilities. Games tagged "Free Pick" are open to everyone.',
    lockedTipsFreeDesc: 'Your account is currently on the Free tier. Contact Admin to activate VIP access, or browse games tagged "Free Pick".',
    lockedBmTitle: 'Detailed Book Map is VIP Only',
    lockedBmDesc: 'The 2D Exposure Heatmap, Vegas Needs, and liquidity breakdown for this matchup are locked on the server. Sign in as VIP or select a Free Pick match.',
    statusVipUnlocked: 'VIP Active · Full Access',
    statusAdminUnlocked: 'Admin Mode · Full Access',
    statusFreeLimited: 'Free Tier · Viewing Public Matches',
    kickoffTbd: 'TBD',
    simDisclaimer: 'Note: P/L and liquidity figures are simulated market-size estimates for directional reference, not exact sportsbook accounting.',
    moneyRecordedAt: 'Flow recorded',
    moneyChangedAt: 'Last flow shift',
    justNow: 'just now',
    minsAgo: 'm ago',
    hoursAgo: 'h ago',
    batchExportBtn: 'Batch Export PNG (Admin)',
    batchExportTitle: 'Select matches to export Heatmap PNGs',
    batchSelectAll: 'Select All',
    batchClear: 'Clear',
    batchStart: 'Download Selected',
    batchProgress: 'Exporting',
    batchHint: 'Images download sequentially in the selected language. Click Allow if your browser prompts for multiple downloads.',
    flowDirTitle: 'Shark Money Pick (bettors side)',
    flowDirStrong: 'Strong',
    flowDirLean: 'Lean',
    flowDirConflict: 'Split',
    flowDirNeutral: 'Balanced — no clear shark-money pick',
    splitsPeopleLabel: 'Crowd',
    splitsMoneyLabel: 'Money',
    splitsSpreadPrefix: 'Point Spread',
    splitsTotalPrefix: 'Total Points',
    splitsLineWord: 'line',
    splitsAboveWord: 'Over',
    splitsBelowWord: 'Under',
    copyMatchTitle: 'Copy matchup name',
    copiedLabel: 'Copied',
  },
  zh: {
    brandSubtitle: '体育数据分析 & 市场资金热力图',
    liveSync: '实时同步',
    dbError: '数据库异常',
    tabTips: '信号列表 (Tips)',
    tabBookMap: '市场热力图',
    kpiTotalMatches: '近24h+场次',
    kpiUpdated: '更新于',
    kpiSoccer: '足球',
    kpiSoccerSub: '胜平负 · 大2.5球 · 亚盘',
    kpiUsSub: '模型 · 投注分布 · 资金流',
    kpiBookMap: 'Book Map 场次',
    kpiSharpCount: '锐钱信号',
    filterAll: '全部',
    filterSoccer: '足球',
    filterUpcoming: '即将开赛',
    filterRecent24h: '已完赛 (24h)',
    filterToday: '今天',
    filterTomorrow: '明天',
    filterAllDays: '全部 (24h+)',
    filterStrongOnly: '仅看强信号',
    sortLabel: '排序',
    sortKickoff: '开赛时间',
    sortSignal: '信号强度',
    searchPlaceholder: '搜索球队或联赛...',
    showing: '显示',
    matchesUnit: '场',
    paywallOn: 'VIP 权限保护已开启',
    paywallOff: '测试模式 (完整数据开放)',
    noMatchesDb: '最近24小时内暂无同步赛事',
    noMatchesFilter: '当前筛选条件下无匹配赛事',
    noMatchesHint: '可切换至「全部 (24h+)」或「已完赛 (24h)」复盘近期比赛。',
    collapse: '收起',
    preview: '预览',
    details: '详细数据',
    vipLockedTitle: 'VIP 核心数据已加密锁定',
    vipLockedDesc: '精选推荐、大2.5球概率、亚盘公平盘口与 NBA 模拟数据仅对 VIP 会员开放。',
    vipSectionTitle: '详细赛事数据分析',
    openBookMapBtn: '查看本场 Book Map',
    soccerBox1: '1X2 与大2.5球数据',
    soccerBox2: '大2.5球与亚盘分析',
    soccerO25Prob: '大2.5球概率',
    soccerFav: '热门方',
    soccerMarketHint: '市场方向参考',
    soccerPolyFlow: '大额资金流',
    soccerPending: '等待审核数据',
    soccerFairAh: '公平亚盘',
    soccerMarketLine: '市场盘口',
    soccerDeepTrap: '深盘陷阱警告 (Deep Trap) — 深盘下盘需谨慎。',
    usBox1: '模型预测 (10,000次模拟)',
    usBox2: '投注分布、巨鲸流 & 庄家需求',
    homeWinProb: '胜率:',
    projScore: '预测比分',
    simId: '模拟编号',
    tickets: '票数',
    money: '资金',
    lineup: '阵容状态',
    note: '备注',
    deltaNote: '偏差说明',
    wallets: '个钱包',
    footerText: 'Sir Handicap — 体育数据分析 & 市场资金热力图',
    bmTitle: '市场资金热力图 (Book Map)',
    bmSubtitle: '面积 = 流动性 ($) · 绿色 = 庄家盈利 · 红色 = 庄家敞口风险 · 点击任意赛事查看 2D 热力图',
    bmModeEv: '敞口风险 (EV)',
    bmModeStake: '流动性 $',
    bmScopeLive: '赛前 / 滚球',
    bmScope24h: '近24小时',
    bmEmpty: '当前筛选下暂无 Book Map 数据。',
    bmLiquidity: '流动性',
    downloadCard: '下载数据卡片 (PNG)',
    exportingCard: '生成图片中...',
    vegasNeeds: '庄家想要的结果 (庄家端)',
    totalCounted: '统计资金量',
    lineMovement: '盘口变动',
    bestCase: '庄家最爱剧本 (最大盈利)',
    worstCase: '庄家最怕剧本 (最大亏损)',
    vegasLoss: '庄家亏损',
    vegasProfit: '庄家盈利',
    expectedPl: '庄家预期盈亏',
    heatmapTitle: '庄家盈亏剧本',
    heatmapLegend: '绿色 (+) = 庄家盈利 · 红色 (-) = 庄家亏损 · 金框 = 庄家最爱 / 最怕',
    heatmapDeltaLegend: '滚球变化 (Δ) = 滚球累计减去赛前快照，直观反映赛中资金流向',
    totalCombinedPoints: '全场总分',
    marginAxis: '分差',
    rowTotalCol: '分差汇总',
    rowTotalHint: '(不论大小分)',
    ifUnder: '若打出小分',
    ifOver: '若打出大分',
    vegasExpProfit: '庄家盈利',
    vegasExpLoss: '庄家亏损',
    regardlessWinner: '不论让分胜负',
    regardlessOu: '不论大小分',
    coverSummaryPrefix: '汇总',
    liquidityBreakdown: '市场流动性分布',
    liquiditySource: '资金来源 / 平台',
    liquidityVolume: '成交量',
    bettingSplitsTitle: '玩家端视角：人数 vs 资金占比',
    soccerFlowTitle: '大小球与市场资金流',
    refOdds1x2: '参考胜平负赔率',
    snapPregame: '赛前快照',
    snapIngame: '滚球累计',
    snapDelta: '滚球变化 (Δ)',
    snapFrozenAt: '已冻结于',
    snapPreLive: '赛前更新中 — 开赛自动冻结',
    snapNoIngameYet: '比赛尚未开赛或暂无滚球新增成交数据。',
    snapDeltaStake: '滚球新增资金',
    booksBest: '庄家最爱',
    booksWorst: '庄家最怕',
    view4x4: '标准 4×4',
    viewCompact: '盘口简表',
    viewSoccerPl: '庄家盈亏 (1X2 × 大小球)',
    viewSoccerDc: 'Dixon-Coles 4×4 概率',
    notPossible: '不可能',
    tierSharp: '锐钱 · 多源共振',
    tierGood: '优质信号',
    tierWatch: '重点观察',
    tierNone: '基础',
    sigOver25: '大2.5球',
    sigOver25Btts: '大2.5球或双方进球',
    o25Pass: '大2.5球达标',
    o25Loose: '大2.5球轻度关注',
    o25Skip: '跳过大2.5球',
    diagAgree: '多平台资金一致',
    diagConflict: '平台方向分歧',
    diagDeep: '深盘赛事',
    diagSingle: '单平台参考',
    underDeep: '深小分',
    underNear: '浅小分',
    overNear: '浅大分',
    overDeep: '深大分',
    winWord: '胜',
    drawWord: '平局',
    noCoverWord: '胜但未赢盘',
    winOrTieWord: '胜 / 平',
    // Phase 3A Auth & Access Control
    authLoginBtn: '登录',
    authLogoutBtn: '退出',
    authAdminBtn: '后台管理',
    authModalLoginTitle: '登录 Sir Handicap',
    authModalRegTitle: '注册免费账号',
    authTabLogin: '登录',
    authTabRegister: '注册',
    authEmailLabel: '邮箱',
    authPasswordLabel: '密码',
    authPasswordHint: '至少 6 位字符',
    authSubmitLogin: '立即登录',
    authSubmitRegister: '注册账号',
    authProcessing: '处理中...',
    authClose: '关闭',
    roleAdmin: '管理员',
    roleVip: 'VIP',
    roleFree: '免费版',
    vipDaysLeft: '天',
    badgePublicFree: '免费公开',
    badgeVipOnly: 'VIP',
    filterPublicOnly: '免费公开场次',
    lockedTipsTitle: 'VIP 会员专属深度分析',
    lockedTipsGuestDesc: '登录 VIP 账号即可解锁全部精选推荐、模型预测与概率数据。带有「免费公开」标签的赛事对所有人开放。',
    lockedTipsFreeDesc: '您当前为免费账号，请联系管理员开通 VIP 权限，或先浏览「免费公开」场次。',
    lockedBmTitle: '完整 Book Map 仅限 VIP 查看',
    lockedBmDesc: '本场的 2D 风险敞口热力图、庄家需求及资金分布已在服务器端锁定。请登录 VIP 账号或查看免费公开场次。',
    statusVipUnlocked: 'VIP 会员 · 全部数据已解锁',
    statusAdminUnlocked: '管理员权限 · 全部数据已解锁',
    statusFreeLimited: '免费模式 · 仅展示公开场次',
    kickoffTbd: '待定',
    simDisclaimer: '注：盈亏与流动性数据为市场规模估算模型，仅供资金流向参考，非庄家实际账面数据。',
    moneyRecordedAt: '资金数据更新于',
    moneyChangedAt: '最近资金变动',
    justNow: '刚刚',
    minsAgo: '分钟前',
    hoursAgo: '小时前',
    batchExportBtn: '批量导出图片 (管理员)',
    batchExportTitle: '选择要导出热力图 PNG 的场次',
    batchSelectAll: '全选',
    batchClear: '清空',
    batchStart: '下载所选图片',
    batchProgress: '正在导出',
    batchHint: '图片将按当前语言依次下载，如浏览器提示允许多文件下载请点击允许。',
    flowDirTitle: '大鳄资金倾向 (玩家端)',
    flowDirStrong: '强信号',
    flowDirLean: '轻度倾向',
    flowDirConflict: '信号分歧',
    flowDirNeutral: '盘口均衡 — 暂无明显大鳄倾向',
    splitsPeopleLabel: '人数',
    splitsMoneyLabel: '资金',
    splitsSpreadPrefix: '让分盘',
    splitsTotalPrefix: '总分',
    splitsLineWord: '盘口',
    splitsAboveWord: '高于',
    splitsBelowWord: '低于',
    copyMatchTitle: '复制对阵名称',
    copiedLabel: '已复制',
  },
} as const;

export type DictKey = keyof typeof DICT.vi;

export function tr(lang: Lang, key: DictKey): string {
  return DICT[lang]?.[key] || DICT.vi[key];
}

export function translateTierLabel(lang: Lang, tier: string): string {
  const t = String(tier || 'NONE').toUpperCase();
  if (t === 'SHARP') return tr(lang, 'tierSharp');
  if (t === 'GOOD') return tr(lang, 'tierGood');
  if (t === 'WATCH') return tr(lang, 'tierWatch');
  return tr(lang, 'tierNone');
}

export function translateSoccerSignal(lang: Lang, raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/BTTS|Iddaa1|Tight|LaLiga2|Ekstraklasa|UNL|UWCL|SuperLig|SaudiD1/i.test(s)) {
    return tr(lang, 'sigOver25Btts');
  }
  return tr(lang, 'sigOver25');
}

export function translateSoccerO25Verdict(lang: Lang, verdict: 'PASS' | 'PASS LỎNG' | 'SKIP'): string {
  if (verdict === 'PASS') return tr(lang, 'o25Pass');
  if (verdict === 'PASS LỎNG') return tr(lang, 'o25Loose');
  return tr(lang, 'o25Skip');
}

export function translateColKey(lang: Lang, key: string, fallback?: string): string {
  if (key === 'U_FAR') return tr(lang, 'underDeep');
  if (key === 'U_NEAR') return tr(lang, 'underNear');
  if (key === 'O_NEAR') return tr(lang, 'overNear');
  if (key === 'O_FAR') return tr(lang, 'overDeep');
  const fb = String(fallback || key);
  return fb
    .replace(/\bU xa\b/g, tr(lang, 'underDeep'))
    .replace(/\bU sát\b/g, tr(lang, 'underNear'))
    .replace(/\bO sát\b/g, tr(lang, 'overNear'))
    .replace(/\bO xa\b/g, tr(lang, 'overDeep'));
}

export function translate4x4RowLabel(
  lang: Lang,
  sport: Sport,
  rowKey: string,
  range: string,
  favCode: string,
  dogCode: string
): string {
  const fav = formatTeamShort(sport, favCode);
  const dog = formatTeamShort(sport, dogCode);
  if (rowKey === 'FAV_BLOWOUT' || rowKey === 'FAV_COVER_NEAR' || rowKey === 'FAV_WIN_NEAR') {
    if (lang === 'en') return `${fav} by ${range}`;
    if (lang === 'zh') return `${fav} 赢 ${range}`;
    return `${fav} thắng ${range}`;
  }
  if (rowKey === 'FAV_WIN_NO_COV') {
    if (lang === 'en') return `${fav} ${range} (no cov)`;
    if (lang === 'zh') return `${fav} 赢 ${range} (未赢盘)`;
    return `${fav} thắng ${range}`;
  }
  if (rowKey === 'DOG_WIN') {
    if (sport === 'NFL') return `${dog} ${tr(lang, 'winOrTieWord')}`;
    return `${dog} ${tr(lang, 'winWord')}`;
  }
  if (rowKey === 'DOG_WIN_NEAR' || rowKey === 'DOG_BLOWOUT') {
    if (lang === 'en') return `${dog} by ${range}`;
    if (lang === 'zh') return `${dog} 赢 ${range}`;
    return `${dog} thắng ${range}`;
  }
  return `${fav} ${range}`;
}

export function translateSoccerDcRow(
  lang: Lang,
  rowKey: string,
  homeName: string,
  awayName: string
): string {
  const h = homeName.length > 12 ? homeName.slice(0, 12) + '…' : homeName;
  const a = awayName.length > 12 ? awayName.slice(0, 12) + '…' : awayName;
  if (rowKey === 'HOME_2P') return lang === 'en' ? `${h} 2+` : lang === 'zh' ? `${h} 赢2+` : `${h} +2+`;
  if (rowKey === 'HOME_1') return lang === 'en' ? `${h} by 1` : lang === 'zh' ? `${h} 赢1球` : `${h} thắng 1`;
  if (rowKey === 'HOME_WIN') return `${h} ${tr(lang, 'winWord')}`;
  if (rowKey === 'DRAW') return tr(lang, 'drawWord');
  if (rowKey === 'AWAY_1') return lang === 'en' ? `${a} by 1` : lang === 'zh' ? `${a} 赢1球` : `${a} thắng 1`;
  if (rowKey === 'AWAY_2P') return lang === 'en' ? `${a} 2+` : lang === 'zh' ? `${a} 赢2+` : `${a} +2+`;
  if (rowKey === 'AWAY_WIN') return `${a} ${tr(lang, 'winWord')}`;
  return rowKey;
}

export function formatKickoffLabel(iso: string | null, lang: Lang): string {
  if (!iso) return tr(lang, 'kickoffTbd');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return tr(lang, 'kickoffTbd');
  const formatted = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
  return `${formatted} +07`;
}

/**
 * Dịch các chuỗi động sinh ra từ Google Sheets / Hub / Vegas / SoccerEval
 * sang EN hoặc 中文 giản thể để giao diện đa ngôn ngữ không bị sót tiếng Việt.
 */
export function sanitizeBookmakerNames(lang: Lang, raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const marketWord = lang === 'en' ? 'Market' : lang === 'zh' ? '市场' : 'Thị trường';
  return s
    .replace(/Betfair\s*(?:cần|needs|需要)\s*:\s*/gi, '')
    .replace(/Theo dõi thanh khoản Betfair/gi, lang === 'en' ? 'Market Liquidity Watch' : lang === 'zh' ? '市场流动性追踪' : 'Theo dõi thanh khoản thị trường')
    .replace(/Tham khảo Betfair/gi, lang === 'en' ? 'Market reference' : lang === 'zh' ? '市场参考' : 'Tham khảo thị trường')
    .replace(/Betfair\s*\(ước tính\)/gi, lang === 'en' ? 'Market (est.)' : lang === 'zh' ? '市场 (估算)' : 'Thị trường (ước tính)')
    .replace(/\b(?:Betfair|Polymarket|Kalshi|Pinnacle|1xBet|SBOBET|OddsPapi|MakeYourStats|RotoWire)\b/gi, marketWord)
    .replace(/\bPoly\b/g, marketWord)
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function translateDynamicText(lang: Lang, raw: string | null | undefined): string {
  const s = sanitizeBookmakerNames(lang, raw);
  if (!s || lang === 'vi') return s;

  let out = s;

  if (lang === 'en') {
    const exactMap: Record<string, string> = {
      'Chờ': 'Pending',
      'Đã xác nhận': 'Confirmed',
      'Không có': 'None',
      'Cân bằng': 'Balanced',
      'Kèo sát — Bỏ qua': 'Tight Line — Skip',
      'Các sàn đang dồn tiền vào cửa khác nhau.': 'Venues are split on different sides.',
    };
    if (exactMap[out]) return exactMap[out];

    const rules: Array<[RegExp, string]> = [
      [/Chỉ có 1X2 \(chờ đối chiếu\)/g, '1X2 Only (Pending Cross-check)'],
      [/Một nguồn Poly/g, 'Single-source signal'],
      [/Một nguồn/g, 'Single source'],
      [/Khác thị trường/g, 'Cross-market'],
      [/1X2 Tài/g, '1X2 Over'],
      [/Đồng thuận đa sàn/g, 'Multi-venue consensus'],
      [/Đồng thuận dồn tiền/g, 'Consensus flow on'],
      [/Đồng thuận/g, 'Consensus'],
      [/Mâu thuẫn/g, 'Conflict'],
      [/KIỂM DỮ LIỆU/g, 'Check Data'],
      [/Kèo chấp sâu/g, 'Deep Handicap'],
      [/— nên đọc theo kèo chấp, hạn chế đọc 1X2\./g, '— focus on Asian Handicap rather than 1X2.'],
      [/Kèo sát — Bỏ qua/g, 'Tight Line — Skip'],
      [/Value nhẹ/g, 'Slight Value'],
      [/Cân bằng/g, 'Balanced'],
      [/Không có/g, 'None'],
      [/Under sâu/g, 'Deep Under'],
      [/Under sát/g, 'Near Under'],
      [/Over sát/g, 'Near Over'],
      [/Over sâu/g, 'Deep Over'],
      [/\bU xa\b/g, 'Deep Under'],
      [/\bU sát\b/g, 'Near Under'],
      [/\bO sát\b/g, 'Near Over'],
      [/\bO xa\b/g, 'Deep Over'],
      [/thắng, không cover/g, 'win (no cover)'],
      [/thắng, k\.cover/g, 'win (no cover)'],
      [/không cover/g, 'no cover'],
      [/thắng \/ Hòa/g, 'win / Tie'],
      [/thắng/g, 'win'],
      [/Hòa/g, 'Draw'],
      [/Tổng\s+/g, 'Total '],
      [/Chưa rõ giờ/g, 'TBD'],
      [/Đạt tiêu chuẩn Over 2\.5/g, 'Over 2.5 Pass'],
      [/Cân nhắc Over 2\.5/g, 'Over 2.5 Lean'],
      [/Bỏ qua Over 2\.5/g, 'Skip Over 2.5'],
    ];
    for (const [rx, rep] of rules) out = out.replace(rx, rep);
    return out;
  }

  // Simplified Chinese (zh)
  const exactZh: Record<string, string> = {
    'Chờ': '待定',
    'Đã xác nhận': '已确认',
    'Không có': '无',
    'Cân bằng': '盘口均衡',
    'Kèo sát — Bỏ qua': '盘口贴合 — 跳过',
    'Các sàn đang dồn tiền vào cửa khác nhau.': '各平台资金方向存在分歧。',
  };
  if (exactZh[out]) return exactZh[out];

  const rulesZh: Array<[RegExp, string]> = [
    [/Chỉ có 1X2 \(chờ đối chiếu\)/g, '仅1X2 (待交叉验证)'],
    [/Một nguồn Poly/g, '单一信号来源'],
    [/Một nguồn/g, '单一来源'],
    [/Khác thị trường/g, '跨盘口'],
    [/1X2 Tài/g, '1X2 大球'],
    [/Đồng thuận đa sàn/g, '多平台资金一致'],
    [/Đồng thuận dồn tiền/g, '资金一致倾向'],
    [/Đồng thuận/g, '多源共振'],
    [/Mâu thuẫn/g, '方向分歧'],
    [/KIỂM DỮ LIỆU/g, '核对数据'],
    [/Kèo chấp sâu/g, '深盘'],
    [/— nên đọc theo kèo chấp, hạn chế đọc 1X2\./g, '— 建议参考亚盘而非胜平负。'],
    [/Kèo sát — Bỏ qua/g, '盘口贴合 — 跳过'],
    [/Value nhẹ/g, '轻度价值'],
    [/Cân bằng/g, '盘口均衡'],
    [/Không có/g, '无'],
    [/Under sâu/g, '深小分'],
    [/Under sát/g, '浅小分'],
    [/Over sát/g, '浅大分'],
    [/Over sâu/g, '深大分'],
    [/\bU xa\b/g, '深小分'],
    [/\bU sát\b/g, '浅小分'],
    [/\bO sát\b/g, '浅大分'],
    [/\bO xa\b/g, '深大分'],
    [/thắng, không cover/g, '胜但未赢盘'],
    [/thắng, k\.cover/g, '胜但未赢盘'],
    [/không cover/g, '未赢盘'],
    [/thắng \/ Hòa/g, '胜 / 平'],
    [/thắng/g, '胜'],
    [/Hòa/g, '平局'],
    [/Tổng\s+/g, '总分 '],
    [/Chưa rõ giờ/g, '待定'],
    [/Đạt tiêu chuẩn Over 2\.5/g, '大2.5球达标'],
    [/Cân nhắc Over 2\.5/g, '大2.5球轻度关注'],
    [/Bỏ qua Over 2\.5/g, '跳过大2.5球'],
  ];
  for (const [rx, rep] of rulesZh) out = out.replace(rx, rep);
  return out;
}

export function formatRelativeAge(
  iso: string | null | undefined,
  nowMs: number,
  lang: Lang
): { text: string; level: 'fresh' | 'warm' | 'stale' } | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return null;
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60000));
  const level: 'fresh' | 'warm' | 'stale' =
    diffMin <= 30 ? 'fresh' : diffMin <= 120 ? 'warm' : 'stale';

  if (diffMin < 2) {
    return { text: tr(lang, 'justNow'), level };
  }
  if (diffMin < 60) {
    return {
      text: lang === 'en' ? `${diffMin}${tr(lang, 'minsAgo')}` : `${diffMin} ${tr(lang, 'minsAgo')}`,
      level,
    };
  }
  const hrs = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (hrs < 24) {
    const unit = tr(lang, 'hoursAgo');
    const txt =
      remMin >= 10
        ? lang === 'en'
          ? `${hrs}h ${remMin}m ago`
          : lang === 'zh'
          ? `${hrs}小时${remMin}分钟前`
          : `${hrs} giờ ${remMin} phút trước`
        : lang === 'en'
        ? `${hrs}${unit}`
        : `${hrs} ${unit}`;
    return { text: txt, level };
  }
  const days = Math.floor(hrs / 24);
  const dTxt = lang === 'en' ? `${days}d ago` : lang === 'zh' ? `${days}天前` : `${days} ngày trước`;
  return { text: dTxt, level: 'stale' };
}

// ==================== EXPORT CARD PNG I18N NAMESPACE ====================
export const EXPORT_CARD_DICT = {
  en: {
    subtitle: 'House Profit/Loss Scenarios & Money Flow',
    sportSoccer: 'Soccer',
    stagePregameNBA: 'Before tip-off',
    stagePregameOther: 'Before kick-off',
    stageIngame: 'In-game',
    stageDelta: 'Live shift',
    updatedPrefix: 'Updated',
    houseSideTitle: 'WHAT THE HOUSE WANTS',
    houseSideSub: '(books side)',
    sharkSideTitle: 'SHARK MONEY PICK',
    sharkSideSub: '(bettors side)',
    sec1Title: '1. HOUSE PROFIT / LOSS SCENARIOS',
    sec2Title: '2. BETTORS SIDE: CROWD vs MONEY',
    balanced: 'Balanced',
    dreamTitle: 'House Dream',
    nightmareTitle: 'House Nightmare',
    legendGreen: 'Green (+) House profits',
    legendRed: 'Red (-) House loses',
    ifTotalPrefix: 'If total',
    totalPrefix: 'Total',
    goalsPrefix: 'Total',
    pointsWord: 'pts',
    goalsWord: 'goals',
    vegasProfits: 'House profits',
    vegasLoses: 'House loses',
    vegasEven: 'House breaks even',
    axisResult: 'GAME RESULT',
    axisTotalPoints: 'TOTAL POINTS',
    axisTotalGoals: 'TOTAL GOALS',
    anyMarginSub: 'any margin',
    anyMarginInline: 'win (any margin)',
    winWord: 'win',
    drawWord: 'Draw',
    badgeDream: 'HOUSE DREAM',
    badgeNightmare: 'HOUSE NIGHTMARE',
    splitsSpreadTitle: 'Point Margin',
    splitsTotalTitle: 'Total Points',
    splitsLineWord: 'line',
    splitsPeople: 'Crowd',
    splitsMoney: 'Money',
    splitsHighWord: 'Above',
    splitsLowWord: 'Below',
    flowDirNeutral: 'Balanced — no clear pick',
    flowDirConflict: 'Mixed flow',
    chipMargin: 'Margin',
    chipTotal: 'Total',
    disclaimer: 'Estimated from the market, not official sportsbook accounting.',
    brandLine: 'Sir Handicap Market Book Map',
  },
  vi: {
    subtitle: 'Kịch bản lời/lỗ Chị cái & Dòng tiền',
    sportSoccer: 'Bóng đá',
    stagePregameNBA: 'Trước trận',
    stagePregameOther: 'Trước trận',
    stageIngame: 'Trong trận',
    stageDelta: 'Biến động trực tiếp',
    updatedPrefix: 'Cập nhật',
    houseSideTitle: 'PHE CHỊ CÁI MUỐN',
    houseSideSub: '(để nhà cái có lời)',
    sharkSideTitle: 'DÒNG TIỀN CÁ MẬP CHỌN',
    sharkSideSub: '(phe người chơi)',
    sec1Title: '1. KỊCH BẢN LỜI / LỖ CỦA CHỊ CÁI',
    sec2Title: '2. GÓC NHÌN NGƯỜI CHƠI: SỐ NGƯỜI CHỌN vs LƯỢNG TIỀN',
    balanced: 'Cân bằng',
    dreamTitle: 'Chị cái thích nhất',
    nightmareTitle: 'Chị cái sợ nhất',
    legendGreen: 'Xanh (+) Chị cái lời',
    legendRed: 'Đỏ (-) Chị cái lỗ',
    ifTotalPrefix: 'Nếu tổng',
    totalPrefix: 'Tổng',
    goalsPrefix: 'Tổng',
    pointsWord: 'điểm',
    goalsWord: 'bàn',
    vegasProfits: 'Nhà cái lời',
    vegasLoses: 'Nhà cái lỗ',
    vegasEven: 'Nhà cái hòa',
    axisResult: 'KẾT QUẢ TRẬN',
    axisTotalPoints: 'TỔNG ĐIỂM',
    axisTotalGoals: 'TỔNG BÀN THẮNG',
    anyMarginSub: 'mọi cách biệt',
    anyMarginInline: 'thắng mọi cách biệt',
    winWord: 'thắng',
    drawWord: 'Hòa',
    badgeDream: 'CHỊ CÁI THÍCH',
    badgeNightmare: 'CHỊ CÁI SỢ',
    splitsSpreadTitle: 'Kèo cách biệt',
    splitsTotalTitle: 'Tổng điểm',
    splitsLineWord: 'mốc',
    splitsPeople: 'Số người',
    splitsMoney: 'Lượng tiền',
    splitsHighWord: 'Trên',
    splitsLowWord: 'Dưới',
    flowDirNeutral: 'Cân bằng — chưa có tín hiệu lệch',
    flowDirConflict: 'Dòng tiền trái chiều',
    chipMargin: 'Cách biệt',
    chipTotal: 'Tổng điểm',
    disclaimer: 'Ước tính từ thị trường, không phải số liệu chính thức của nhà cái.',
    brandLine: 'Sir Handicap · Kịch bản nhà cái',
  },
  zh: {
    subtitle: '庄家盈亏剧本与资金流向',
    sportSoccer: '足球',
    stagePregameNBA: '赛前',
    stagePregameOther: '赛前',
    stageIngame: '赛中',
    stageDelta: '实时变动',
    updatedPrefix: '更新',
    houseSideTitle: '庄家想要的结果',
    houseSideSub: '(庄家端)',
    sharkSideTitle: '大鳄资金倾向',
    sharkSideSub: '(玩家端)',
    sec1Title: '1. 庄家盈亏剧本',
    sec2Title: '2. 玩家端：人数 vs 资金占比',
    balanced: '盘口均衡',
    dreamTitle: '庄家最爱',
    nightmareTitle: '庄家最怕',
    legendGreen: '绿色 (+) 庄家盈利',
    legendRed: '红色 (-) 庄家亏损',
    ifTotalPrefix: '若总分',
    totalPrefix: '总分',
    goalsPrefix: '总进球',
    pointsWord: '分',
    goalsWord: '球',
    vegasProfits: '庄家盈利',
    vegasLoses: '庄家亏损',
    vegasEven: '庄家持平',
    axisResult: '比赛结果',
    axisTotalPoints: '全场总分',
    axisTotalGoals: '全场总进球',
    anyMarginSub: '任意分差',
    anyMarginInline: '获胜（任意分差）',
    winWord: '获胜',
    drawWord: '平局',
    badgeDream: '庄家最爱',
    badgeNightmare: '庄家最怕',
    splitsSpreadTitle: '分差盘',
    splitsTotalTitle: '总分',
    splitsLineWord: '盘口',
    splitsPeople: '人数',
    splitsMoney: '资金',
    splitsHighWord: '高于',
    splitsLowWord: '低于',
    flowDirNeutral: '均衡 — 暂无明显倾向',
    flowDirConflict: '资金方向分歧',
    chipMargin: '分差',
    chipTotal: '总分',
    disclaimer: '市场估算，非庄家官方数据。',
    brandLine: 'Sir Handicap · 市场资金图',
  },
} as const;

export type ExportCardDict = (typeof EXPORT_CARD_DICT)[Lang];

export function ecDict(lang: Lang): ExportCardDict {
  return EXPORT_CARD_DICT[lang] || EXPORT_CARD_DICT.vi;
}

/**
 * Ước lượng lượng tiền vào trận cộng dồn theo mốc T-x trước giờ bóng lăn.
 * Chỉ áp dụng cho NBA & NFL trước giờ đấu (tự ẩn khi đã bóng lăn hoặc Bóng đá).
 */
export function formatMoneyFlowPace(
  kickoffIso: string | null | undefined,
  recordedIso: string | null | undefined,
  sport: Sport | string,
  lang: Lang
): string | null {
  const sp = String(sport || '').toUpperCase();
  if (sp !== 'NBA' && sp !== 'NFL') return null;
  if (!kickoffIso) return null;
  const koMs = Date.parse(kickoffIso);
  if (Number.isNaN(koMs)) return null;
  const refMs = recordedIso ? Date.parse(recordedIso) : Date.now();
  const baseMs = Number.isNaN(refMs) ? Date.now() : refMs;
  const minsToKo = (koMs - baseMs) / 60000;
  if (minsToKo <= 0) return null;

  if (minsToKo > 180) {
    if (lang === 'en') return '~5–20% pre-game money in (early)';
    if (lang === 'zh') return '已入场资金约5–20%（早期）';
    return 'Tiền vào ~5–20% (giai đoạn sớm)';
  }
  if (minsToKo > 60) {
    if (lang === 'en') return '~20–30% money in (direction open)';
    if (lang === 'zh') return '已入场资金约20–30%（方向未定）';
    return 'Tiền vào ~20–30% (chưa khóa hướng)';
  }
  if (minsToKo > 30) {
    if (lang === 'en') return '~30–60% money in (peak inflow)';
    if (lang === 'zh') return '已入场资金约30–60%（主力入场）';
    return 'Tiền vào ~30–60% (nhịp đổ tiền mạnh)';
  }
  if (minsToKo > 15) {
    if (lang === 'en') return '~60–75% money in (near lock)';
    if (lang === 'zh') return '已入场资金约60–75%（接近锁定）';
    return 'Tiền vào ~60–75% (gần chốt)';
  }
  if (lang === 'en') return '~75–100% money in (final minutes)';
  if (lang === 'zh') return '已入场资金约75–100%（临近开赛）';
  return 'Tiền vào ~75–100% (sát giờ đá)';
}
