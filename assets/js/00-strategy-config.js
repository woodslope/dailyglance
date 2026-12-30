/* DailyGlance [0] - production strategy configuration. Keep classic script order. */
// Strategy parameters live here so ordinary UI changes do not imply a strategy-file change.

const APP_BUILD = '2026-12-30-02';
const SIGNAL_VERSION = 'v4.2.55';
const WAVE_GOVERNANCE_VERSION = 'wave-regime-v21';
window.__DG_BUILD__ = APP_BUILD;

const ACTIVE_STRATEGY_NAME = '波段抄底型';
const STRATEGIES = {
    [ACTIVE_STRATEGY_NAME]: { buySignals: ['B5','B6','B7','B8','B9','B11','B16','B17'], exitSignals: ['L3','L5','L10'], warningSignals: ['W1','L9'], scoreGroups: [['B5','B6','B11','B16'],['B7','B8'],['B17']], windowSignalGuards: { B8: { recentDays: 3, companionSignals: ['B5','B6','B9','B11','B16','B17'] } }, windowDays: 10, buyThreshold: 4, holdThreshold: 3, watchPosition: 30, softInvalidationGraceDays: 1, monotonicSignalLifecycle: true, b11StructureDefense: { lookbackDays: 20, pivotDays: 2 }, waveB6TrendAdd: { stocksOnly: true, sourcePosition: 30, targetPosition: 50, movingAveragePeriod: 20, slopeLookbackDays: 1 }, waveMA20PullbackObservation: { stocksOnly: true, position: 30, movingAveragePeriod: 20, slopeLookbackDays: 1, maximumCloseGapRatio: 0.005, minimumLowerShadowBodyRatio: 1.5, minimumLowerShadowRangeRatio: 0.35, takeoverSignals: ['B6','B11'], trendDefense: { stocksOnly: true, movingAveragePeriod: 20, longMovingAveragePeriod: 60, completeTrendSlopeLookbackDays: 5, breakoutLookbackDays: 3, maximumBreakoutPullbackGapRatio: 0.005, maximumBreakoutLowGapRatio: 0.005, maximumCloseBelowMovingAverageRatio: 0.005, maximumCloseBelowMovingAverageAtr: 0.5, maximumInvalidationGapAtr: 1, standaloneExitSignal: 'L3', blockingSignals: ['L4','L9','L10'], takeoverSignals: ['B6','B11'] } }, l10TrendHandoff: { stocksOnly: true, blockingSignals: ['L3','L4','L9'], movingAverageSlopeLookbackDays: 5, warningPositionCap: 30 }, waveExpiryHandoff: { position: 30, holdTradingDays: 1, movingAveragePeriod: 5, defensiveObservation: { stocksOnly: true, trendMovingAveragePeriod: 20, longMovingAveragePeriod: 60, trendSlopeLookbackDays: 1, establishedTrendSlopeLookbackDays: 5, requirePositiveMacdBar: true, nextDayMovingAveragePeriods: [5,20], establishedTrendMaxTradingDays: 2, maximumCloseGapRatio: 0.03, maximumCloseGapAtr: 1 } }, waveExpiryB11TakeoverAdd: { stocksOnly: true, sourcePosition: 30, targetPosition: 50, triggerSignal: 'B11', shortMovingAveragePeriod: 5, trendMovingAveragePeriod: 20, trendSlopeLookbackDays: 1 }, waveRejectionProtection: { minimumProfitRatio: 0.08, minimumVolumeRatio: 1.5, minimumUpperShadowBodyRatio: 1.5, minimumUpperShadowRangeRatio: 0.35, requireUpperShadowDominance: true, maximumCloseLocation: 0.5, pressureLookbackDays: 20, pressureToleranceRatio: 0.98, minimumLockTradingDays: 2, blockingSignals: ['W2','W3'], recoveryPositionCap: 30, recoveryHoldTradingDays: 1, positionSteps: [0,30,50,80], pullbackRecovery: { stocksOnly: true, eventTypes: ['mature_profit_rejection'], sourcePositions: [30,50], minimumEventAgeTradingDays: 2, signals: ['B6','B11'], movingAveragePeriod: 20, slopeLookbackDays: 1, requireHoldEventLow: true }, strongFreshRecovery: { eventTypes: ['fresh_entry_hard_break'], minimumScoreGroups: 2 }, entryDayPressureVeto: { stocksOnly: true, requireMediumDowntrend: true, minimumUpperShadowRangeRatio: 0.35, maximumCloseLocation: 0.35, requireUpperShadowDominance: true, pressureToleranceRatio: 0.005, pressureCloseToleranceRatio: 0, movingAveragePeriods: [20,60], movingAverageSlopeLookbackDays: 5 }, freshEntryFailure: { maximumEntryAgeTradingDays: 2, secondDayMinimumHighAdvanceRatio: 0.01, minimumIntradayProfitRatio: 0, maximumCloseProfitRatio: 0, minimumGivebackRatio: 0.60, minimumVolumeRatio: 0, minimumUpperShadowRangeRatio: 0.35, maximumCloseLocation: 0.35, pressureLookbackDays: 20, pressureToleranceRatio: 0.03, pressureCloseToleranceRatio: 0.005, movingAveragePeriods: [20,60], movingAverageSlopeLookbackDays: 5, pivotConfirmationDays: 2 }, freshEntryDownsideFailure: { maximumEntryAgeTradingDays: 2, exitOnCloseBelowEntryLow: true, maximumCloseDefenseGapRatio: 0.0015, minimumBearBodyRangeRatio: 0.5, maximumCloseLocation: 0.25, minimumVolumeRatio: 1.0, hardBreakConfirmTradingDays: 1, hardBreakPendingPositionCap: 30 }, indexFreshEntryDownsideFailure: { maximumEntryAgeTradingDays: 2, exitOnCloseBelowEntryLow: true, maximumCloseDefenseGapRatio: 0.005, minimumBearBodyRangeRatio: 0.4, maximumCloseLocation: 0.25, minimumVolumeRatio: 0 } }, desc: '关注超卖、背离、大级别支撑和回踩企稳，适合回调末端的修复观察' },
};

// 仅补充原有30%试探仓的单独L3次日观察，不改变原始信号。
STRATEGIES[ACTIVE_STRATEGY_NAME].waveMA20PullbackObservation.standaloneL3TrialExtension = { shortMovingAveragePeriod: 5 };

// 双底突破确认仅作为波段个股日线的独立修复组，不扩散到其他策略。
STRATEGIES['波段抄底型'].buySignals.push('B19');
STRATEGIES['波段抄底型'].buySignals.push('B20', 'B21');
STRATEGIES['波段抄底型'].scoreGroups.push(['B19'], ['B20'], ['B21']);

// 回踩已确认支撑收复是执行类买点：并入 B5/B6/B11/B16 同组去重，不新增独立计分组，也不单独放行建仓。
STRATEGIES['波段抄底型'].buySignals.push('B22');
STRATEGIES['波段抄底型'].scoreGroups.find(group => group.includes('B6')).push('B22');
STRATEGIES['波段抄底型'].wavePositionStages = {
    stocksOnly: true,
    entryCap: 30,
    strongEntryCap: 50,
    structureEntrySignals: ['B19'],
    strongReversalSignals: ['B9'],
    minimumStrongReversalGroups: 2,
    confirmationCap: 50,
    confirmationSignals: ['B6','B11','B19'],
    trendCap: 80,
    trendContinuationSignals: ['B4','B14'],
    breakoutPullbackWait: {
        triggerSignals: ['B19'],
        takeoverSignals: ['B6','B11']
    },
    trendMovingAveragePeriod: 20,
    longMovingAveragePeriod: 60,
    trendSlopeLookbackDays: 5,
    // 下跌/过渡短期修复只放行开仓或加仓资格；按统一目标仓位执行，50%是上限而非必达仓位。
    shortRepair: {
        stocksOnly: true,
        shortMovingAveragePeriod: 5,
        trendMovingAveragePeriod: 20,
        directSignals: ['B6', 'B11'],
        structuralSignals: ['B16', 'B20']
    }
};

// 波段个股日线的统一三趋势治理参数。周线通常作为支撑来源；仅双底共振试探可作为资格背景参与判断。
STRATEGIES['波段抄底型'].waveRegimePolicy = {
    stocksOnly: true,
    slopeLookbackDays: 5,
    slopeThresholds: { up: 0.005, down: -0.005, flat: 0.005 },
    confirmationDays: { up: 2, down: 2, range: 3 },
    positionCaps: { down: 30, range: 50, up: 80, transition: 30, unknown: 0 },
    box: {
        windowDays: 40,
        pivotDays: 2,
        minimumSupportTouches: 2,
        minimumPressureTouches: 2,
        clusterToleranceAtr: 0.75,
        minimumWidthAtr: 3,
        maximumWidthRatio: 0.15,
        edgeToleranceAtr: 0.75
    },
    // 首次试探只用当次信号的局部失效位检查风险距离；结构硬防守仍在生命周期内保留为二级失效线。
    entry: { minimumScore: 4, minimumDefenseDistanceRatio: 0.06, maximumDefenseAtr: 2, useLocalDefenseForDistance: true },
    // 硬防守随已确认结构上移时，必须给收盘价留出的最小缓冲；缓冲不足说明防守位已进入当日噪音带，本次不上移。
    ratchet: { minimumBufferAtr: 0.5 },
    down: { entrySignals: ['B9','B16','B20'], repairSignals: ['B7','B8','B9','B16','B17','B20'], minimumRepairGroups: 2 },
    range: { entrySignals: ['B5','B6','B7','B8','B9','B11','B16','B17','B20'], confirmationSignals: ['B5','B6','B7','B8','B9','B11','B16','B17','B20'], defenseUsesBoxLowerEdge: true },
    up: { entrySignals: ['B6','B11'], confirmationSignals: ['B6','B11'], trendSignals: ['B4','B14'] }
};

// 周线双底与日线第二底共振时，只开放个股日线30%试探，不改变普通4分建仓门槛。
STRATEGIES['波段抄底型'].waveRegimePolicy.multiTimeframeBottomProbe = {
    stocksOnly: true,
    dailySignal: 'B20',
    allowedRegimes: ['down', 'range', 'transition'],
    weeklyRepair: { lookbackDays: 52, minimumGap: 4, maximumGap: 26, tolerance: 0.07, pivotDays: 1, allowNearbyRecentLow: true, recentLowTolerance: 0.03 }
};

// 回踩已确认支撑收复：把治理层已在使用的四来源支撑模型提升到信号层，只补均线覆盖不到的支撑位。
STRATEGIES['波段抄底型'].waveSupportReclaim = {
    stocksOnly: true,
    touchToleranceAtr: 0.5,
    breakToleranceAtr: 1,
    movingAverageClearanceAtr: 0.5,
    movingAveragePeriod: 20,
    pivotLookbackDays: 120,
    pivotDays: 2,
    weeklyLookbackWeeks: 52,
    weeklyPivotDays: 1
};

Object.assign(STRATEGIES['波段抄底型'].waveRejectionProtection.freshEntryFailure, {
    requireCloseBelowMovingAveragePeriod: 20,
    requireFrozenDefenseBreakForPressureFailure: true,
    ma20RejectionExit: {
        movingAveragePeriod: 20,
        longMovingAveragePeriod: 60,
        slopeLookbackDays: 5,
        minimumUpperShadowRangeRatio: 0.35,
        maximumCloseLocation: 0.50,
        requireUpperShadowDominance: true,
        holdPositionCap: 30
    }
});

// 完整观察期结束后，压力失败/下跌失败与结构硬失效都只允许用事件后的完整新信号重入。
STRATEGIES['波段抄底型'].waveRejectionProtection.strongFreshRecovery.eventTypes = [
    'fresh_entry_hard_break',
    'fresh_entry_failure',
    'fresh_entry_downside_failure',
    'structure_hard_break'
];
STRATEGIES['波段抄底型'].waveRejectionProtection.strongFreshRecovery.minimumEventAgeTradingDays = 5;

// 盈利波段本轮曾达浮盈门槛后，确认日收阴（或跳空一字跌停）有效跌破MA5与前一日低点即止盈，沿用成熟止盈恢复规则。
STRATEGIES['波段抄底型'].waveRejectionProtection.ma5ProfitExit = {
    minimumHoldingDays: 3,
    priorBarsAboveMA5: 3,
    supportLookback: 1,
    sourcePositions: [30, 50],
    minimumPriorCloseProfit: 0.08,
    requireCloseBelowYesterdayLow: true,
    requireBearishOrGapDown: true
};

// 波峰防守仅采用前一日收盘尚未突破的上方确认压力位，排除脚下旧高点与收盘真突破K线。
STRATEGIES['波段抄底型'].wavePeakPressure = {
    approachToleranceRatio: 0.02,
    maximumCloseBreakoutRatio: 0.02,
    requirePreviousCloseNotAbove: true
};

// 波峰确认减仓后压力未收复前，仅 B6/B11 回踩确认不加回；站回压力、B4/B14 突破或旧压力衰减后解除。
STRATEGIES['波段抄底型'].wavePeakReclaimGuard = {
    confirmationSignals: ['B6', 'B11'],
    breakoutSignals: ['B4', 'B14'],
    requireConfirmedPeak: true,
    distanceAtr: 2,
    maximumAgeTradingDays: 20,
    releaseOnNewConfirmedPivot: true
};

// 止盈类S后收复止盈日高点并放量站上MA20，建立30%试探仓；底仓只认 max(冻结硬防守, MA20) 收盘破位。
STRATEGIES['波段抄底型'].waveProfitReclaimReentry = {
    stocksOnly: true,
    minimumVolumeRatio: 1.2,
    movingAveragePeriod: 20,
    maximumWaitTradingDays: 60,
    entryPosition: 30,
    requireProtectionReleased: true,
    requireNoWarningOrExit: true
};
STRATEGIES['波段抄底型'].waveProfitReclaimHold = {
    movingAveragePeriod: 20,
    requireCloseAboveHardDefense: true,
    requireCloseAboveMovingAverage: true
};

// 高浮盈+放量冲高回落：已有持仓仍有较高浮盈时放量触及近20日压力后回落，直接止盈清仓。
STRATEGIES['波段抄底型'].waveHighProfitBlowoffExit = {
    minimumCloseProfitRatio: 0.20,
    minimumVolumeRatio: 1.5,
    pressureLookbackDays: 20,
    pressureToleranceRatio: 0.98,
    minimumGivebackRangeRatio: 0.40
};

// 上涨趋势止盈后：允许此前两根K线回踩、当日企稳确认，只恢复30%，不改变原始B6/B11。
STRATEGIES['波段抄底型'].waveRejectionProtection.delayedPullbackRecovery = {
    "confirmationDays": 2,
    "touchToleranceAtr": 0.5,
    "targetPosition": 30,
    "requireExistingTarget": false
};

// 成熟止盈旧事件超过正常恢复窗口后，不再要求收复早已远离的止盈参考价：
// 当日新有效买入信号、事件后独立积分（≥4分且≥2个计分组）、事件后新确认枢轴、
// 当前环境资格与防守距离全部通过时，释放旧事件并只建立最多30%新一轮试探仓。
STRATEGIES['波段抄底型'].waveRejectionProtection.matureProfitStaleReset = {
    minimumEventAgeTradingDays: 11,
    minimumPostEventScore: 4,
    minimumScoreGroups: 2
};

// 指数与个股共用“新仓冲高失败”语义，但按指数波动特征使用独立阈值。
STRATEGIES['波段抄底型'].waveRejectionProtection.indexFreshEntryFailure = {
    maximumEntryAgeTradingDays: 2,
    minimumIntradayProfitRatio: -0.01,
    maximumCloseProfitRatio: 0,
    minimumGivebackRatio: 0,
    minimumVolumeRatio: 0,
    minimumUpperShadowRangeRatio: 0.50,
    maximumCloseLocation: 0.30,
    maximumCloseDefenseGapRatio: 0.015,
    requireBearishClose: true,
    pressureLookbackDays: 20,
    pressureToleranceRatio: 0.03,
    pressureCloseToleranceRatio: 0.005,
    movingAveragePeriods: [20,60],
    movingAverageSlopeLookbackDays: 5,
    pivotConfirmationDays: 2
};

// 唯一生产策略使用固定的可解释仓位档位。
const POSITION_STEPS = [0, 30, 50, 80];

// Quality metadata stays in shadow until forward evidence and manual approval are complete.
const WAVE_B_QUALITY_RULESET = Object.freeze({
    id: 'wave-b-quality-20260730-02-b8-b17',
    status: 'shadow',
    sourceRuleId: 'wave-b-quality-20260730-02-b8-b17',
    frozenAsOf: '2026-07-29',
    strategy: '波段抄底型',
    rules: Object.freeze([Object.freeze({
        id: 'wave-b-quality-20260730-02-b8-b17',
        requiredSignals: Object.freeze(['B8', 'B17']),
        reasons: Object.freeze(['KDJ 金叉确认短期动量修复', '超跌止跌反弹确认修复形态'])
    })])
});

let STRATEGY = {};

const SIGNAL_SCORES = { 'B1':3,'B2':3,'B3':2,'B4':2,'B5':2,'B6':2,'B7':1,'B8':1,'B9':4,'B10':2,'B11':2,'B12':3,'B13':3,'B14':2,'B15':2,'B16':3,'B17':3,'B18':2,'B19':3,'B20':3,'B21':3,'B22':3 };
const SIGNAL_DESC = {
    'B1':{desc:'均线多头'}, 'B2':{desc:'MACD金叉'}, 'B3':{desc:'上穿20日线'}, 'B4':{desc:'放量突破新高'}, 'B5':{desc:'阳包阴'}, 'B6':{desc:'缩量回踩不破'}, 'B7':{desc:'RSI超卖回升'}, 'B8':{desc:'KDJ金叉'}, 'B9':{desc:'MACD底背离'}, 'B10':{desc:'MA20上穿MA60'}, 'B11':{desc:'均线回踩不破'}, 'B12':{desc:'零轴上金叉'}, 'B13':{desc:'长级别走强'}, 'B14':{desc:'平台放量突破'}, 'B15':{desc:'均线二次金叉'}, 'B16':{desc:'回踩周线支撑企稳'}, 'B17':{desc:'超跌止跌反弹'}, 'B18':{desc:'BOLL下轨止跌收回'}, 'B19':{desc:'双底突破确认'}, 'B20':{desc:'大级别双底第二底修复'}, 'B21':{desc:'周线双底第二底修复'}, 'B22':{desc:'回踩已确认支撑收复'},
    'L1':{desc:'跌破短期趋势'}, 'L2':{desc:'均线死叉'}, 'L3':{desc:'MACD死叉'}, 'L4':{desc:'跌破20日线'}, 'L5':{desc:'阴包阳'}, 'L6':{desc:'连阳后首阴'}, 'L7':{desc:'RSI超买回落'}, 'L8':{desc:'布林上轨受阻'}, 'L9':{desc:'高点回撤破位'}, 'L10':{desc:'MACD顶背离'}, 'W1':{desc:'偏离均线过大'}, 'W2':{desc:'连阳缩量迹象'}, 'W3':{desc:'放量滞涨'}, 'W4':{desc:'缩量上涨背离'}
};
