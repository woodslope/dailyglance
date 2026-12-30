// [3C] 新手结论汇总 (Novice Decision Summary)
// 今天的动作只由最终仓位决定；信号和观察状态只能解释原因或持仓语气。
function getConclusionPositionFacts(decision) {
    const position = decision?.position ?? 0, previousPosition = Number(decision?.prevAdv) || 0;
    const kind = position === previousPosition ? (position ? 'hold' : 'flat')
        : !position ? 'exit' : !previousPosition ? 'entry' : position > previousPosition ? 'increase' : 'reduce';
    const hasChange = Number.isFinite(decision?.prevAdv) && previousPosition >= 0 && previousPosition <= 100
        && Number.isFinite(position) && position >= 0 && position <= 100 && position !== previousPosition;
    return { kind, position, previousPosition, hasChange, showPrevious: hasChange && previousPosition > 0, isEntry: kind === 'entry',
        isIncrease: kind === 'entry' || kind === 'increase', isReduce: kind === 'reduce' || kind === 'exit' };
}

function getConclusionAction({ kind, position }, mode, observation = '') {
    if (mode === 'index') {
        if (kind === 'entry' || kind === 'increase') return '可适度增加风险';
        if (kind === 'exit') return '风险仓位归零';
        if (kind === 'reduce') return '降低风险暴露';
        if (kind === 'flat') return '暂不增加风险';
        return position <= 30 ? '保持低风险暴露' : '维持当前风险仓位';
    }
    if (kind === 'entry') return position <= 30 ? '轻仓建仓' : '确认建仓';
    if (kind === 'increase') return '提高仓位';
    if (kind === 'reduce') return '降低仓位';
    if (kind === 'exit') return '离场观察';
    if (kind === 'flat') return ['暂不追价','继续观察'].includes(observation) ? observation : '暂时不买';
    return ['谨慎持有','轻仓观察','持仓观察'].includes(observation) ? observation : '继续持有';
}

function getStockDecisionSummary(meta, decision) {
    const facts = getConclusionPositionFacts(decision);
    const { position, previousPosition, isEntry, isIncrease, isReduce } = facts;
    const exitLevel = decision?.exit?.level || '无明确离场';
    const scoreReady = !!decision?.signalReady || (meta?.windowScore ?? 0) >= (STRATEGY?.buyThreshold ?? Infinity);
    const hasWarning = (meta?.warningSignals || []).length > 0;
    const hasHeatRisk = hasShortTermHeatRisk(meta, null);
    const isHighProfitBlowoffExit = isWaveHighProfitBlowoffExitDecision(decision, meta);
    const hasCriticalExit = !isHighProfitBlowoffExit && position === 0 && ([EXIT_STATE.HARD,EXIT_STATE.STRONG].includes(getDecisionExitStateCode(decision)) || hasDecisionActionFlag(decision,'hard-or-avoid'));
    const waveStructureExit = getWaveStructureExitFact(decision);
    const hasPositionExit = position === 0 && (facts.kind === 'exit' || hasCriticalExit || hasDecisionActionFlag(decision,'exit') || waveStructureExit);
    const directExitSignals = meta?.exitSignals || [];
    const waveRejection = decision?.waveRejectionProtection || { status: 'none', active: false };
    const waitBlock = ['locked','recovery_pending'].includes(waveRejection.status) ? getStockRecoveryWaitBlock(meta, waveRejection, position) : null;
    const entryDayVeto = waveRejection.entryDayVeto || (waveRejection.status === 'entry_blocked' ? waveRejection : null);
    const isFreshEntryFailure = ['fresh_entry_failure', 'fresh_entry_downside_failure', 'fresh_entry_hard_break'].includes(waveRejection.eventType);
    const isSignalHardInvalidation = waveRejection.eventType === 'signal_hard_invalidation';
    const isStructureHardBreak = waveRejection.eventType === 'structure_hard_break';
    const isFirstEntryPressure = waveRejection.eventType === 'entry_day_pressure_rejection';
    const isMA5ProfitExit = !!waveRejection.ma5ProfitExit;
    const isMatureProfitStaleReset = waveRejection.reentryRoute === 'mature-profit-stale-reset';
    const isHardInvalidationProtection = isSignalHardInvalidation || isStructureHardBreak || waveRejection.eventType === 'fresh_entry_hard_break';
    const waveEvidence = getWaveEventEvidenceText(waveRejection);
    const waveB6TrendAdd = decision?.waveB6TrendAdd || { eligible: false, applied: false };
    const wavePositionStage = decision?.wavePositionStage || { inScope: false, increaseApplied: false, stage: 'not-applicable' };
    const waveShortRepair = decision?.waveShortRepair || { qualified: false, triggerSignal: '', triggerSignals: [], reason: '' };
    const waveHoldingBaseline = decision?.waveHoldingBaseline || { applied: false };
    const multiTimeframeProbe = decision?.waveContext?.multiTimeframeBottomProbe || { qualified: false };
    const wavePeak = decision?.wavePeak || { status: 'none', candidate: false, confirmed: false, reason: '' };
    const waveExpiryB11TakeoverAdd = decision?.waveExpiryB11TakeoverAdd || { eligible: false, applied: false, active: false, status: 'none' };
    const waveMA20PullbackObservation = decision?.waveMA20PullbackObservation || { applied: false };
    const waveExpiryHandoff = decision?.waveExpiryHandoff || { applied: false };
    const localGuard = decision?.waveContext?.lifecycle?.localDefenseGuard;
    const waveL10Handoff = decision?.waveL10TrendHandoff || { applied: false };
    const threshold = Number(STRATEGY?.buyThreshold);
    const scoreBelowThreshold = Number.isFinite(threshold) && (meta?.windowScore ?? 0) < threshold;
    const basePosition = Number(decision?.basePosition);
    const basePositionIsEmpty = Number.isFinite(basePosition) ? basePosition <= 0 : scoreBelowThreshold;
    const peakApplied = didWavePeakSetPosition(decision);
    const peakHold = decision?.waveContext?.inScope && wavePeak.confirmed && position > 0 && position === previousPosition;
    const peakObservation = `价格在${wavePeak.level > 0 ? formatPriceLevel(wavePeak.level) : ''}压力位附近冲高回落`;
    const appliedRegimeCap = decision?.waveContext?.appliedRegimeCap;
    const regimeCapActive = position > 0 && Number.isFinite(appliedRegimeCap?.limit) && position === appliedRegimeCap.limit
        && (appliedRegimeCap.requestedPosition == null || appliedRegimeCap.requestedPosition > position);
    const isProbeEntry = multiTimeframeProbe.qualified && isEntry && position <= 30 && !wavePositionStage.shortRepairEligible;
    const isBreakoutPullbackEntry = isWaveBreakoutPullbackEntry(wavePositionStage, previousPosition, position);
    let stateLabel = '弱势观察';
    let observation = position > 0 && position <= 30 ? '轻仓观察' : '';
    if (hasCriticalExit) {
        stateLabel = '破位防守';
    } else if (position === 0) {
        stateLabel = meta?.inCooldown ? '离场冷静期' : (hasPositionExit ? (basePositionIsEmpty && directExitSignals.length === 0 ? '信号失效' : '风险防守') : '弱势观察');
    } else if (isReduce) {
        stateLabel = '风险观察';
    } else if (position <= 30) {
        stateLabel = hasDecisionActionFlag(decision,'reduce') || hasWarning ? '风险观察' : '试探观察';
        observation = '轻仓观察';
    } else if (scoreReady && position >= 50) {
        stateLabel = hasHeatRisk ? '转强但偏热' : (hasWarning ? '转强但风险未消' : '趋势转强');
        observation = '继续持有';
    } else {
        stateLabel = '持仓观察';
        observation = '继续持有';
    }

    const scoreText = `${meta?.windowScore ?? 0}/${STRATEGY?.buyThreshold ?? '-'}`;
    const strongExitSet = getStrongExitSignals(STRATEGY);
    const strongExitSignals = directExitSignals.filter(signal => strongExitSet.has(signal));
    const otherExitSignals = directExitSignals.filter(signal => !strongExitSet.has(signal));
    const formatExitSignal = signal => getUserSignalText(signal);
    const hasPreviousPosition = previousPosition > 0;
    const scoreIsEmpty = (meta?.windowScore ?? 0) <= 0;
    const positionToZeroText = hasPreviousPosition ? `当前从${previousPosition}%降至 0%` : '策略参考仓位保持 0%';
    const waveEntryBlocked = getWaveEntryBlockText(decision);
    const signalCause = getSignalCauseSummary(meta);
    const buyCauseText = signalCause.text || '当前有效买入信号';
    const lifecycleTransition = getSignalLifecycleTransition(meta, decision, 'stock', facts);
    const signalBreakKeepsStructure = lifecycleTransition.kind === 'local';
    const positionChange = getStockPositionChangeDetails(meta, decision, signalCause, previousPosition, position);
    if (!hasCriticalExit && lifecycleTransition.kind === 'hard' && !isIncrease) {
        stateLabel = '信号硬失效';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'local') {
        stateLabel = '结构未破';
        observation = '轻仓观察';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'soft') {
        stateLabel = '动能转弱';
        observation = '轻仓观察';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'soft-expired') {
        stateLabel = '信号失效';
    }
    // 在这里一次选定主因；仓位说明与后续条件只翻译该事件，不再分别挑选信号。
    let event = 'position-path', reason = '', eventFocus = '', profitWait = null;
    if (decision?.waveProfitReclaimReentry?.applied && isEntry) {
        event = 'profit-reclaim-reentry';
        stateLabel = '止盈后收复建仓';
        observation = '轻仓观察';
        reason = decision.waveContext?.mainEvent || '止盈清仓后收复止盈日高点并放量站上MA20，建立30%试探仓';
        eventFocus = `本轮按收复日低点重新冻结防守，收盘跌破冻结硬防守位${formatPriceLevel(decision.waveProfitReclaimReentry?.hardDefense)}或出现离场信号时再离场；首次最多30%，不按旧止盈保护回填。`;
    } else if (decision?.waveProfitReclaimHold?.applied && position > 0) {
        event = 'profit-reclaim-hold';
        stateLabel = '止盈底仓持有';
        observation = '轻仓观察';
        reason = decision.waveContext?.mainEvent || '止盈收复底仓仍守住max(冻结硬防守, MA20)，不按首次建仓破低/失败保护离场';
        eventFocus = `继续持有${position}%，收盘跌破max(冻结硬防守位${formatPriceLevel(decision.waveProfitReclaimHold?.hardDefense)}, MA20 ${formatPriceLevel(decision.waveProfitReclaimHold?.movingAverage)})或出现其他离场信号时，再按规则降至0%。`;
    } else if (waveStructureExit) {
        event = 'wave-structure-hard-break';
        stateLabel = '结构破位离场';
        reason = `收盘跌破${waveStructureExit.label}${waveStructureExit.price}，${positionToZeroText}，先空仓防守`;
    } else if (!hasCriticalExit && waveL10Handoff.applied && position > 0 && !isIncrease) {
        event = 'l10-trend-handoff';
        stateLabel = '趋势接管预警';
        observation = '轻仓观察';
        reason = '今日仅出现MACD顶背离，多头结构仍在，不直接清仓，先按趋势接管防守观察';
    } else if (!hasCriticalExit && entryDayVeto && facts.kind === 'flat') {
        event = 'rejection-entry-blocked';
        stateLabel = '压力受阻';
        const sourceText = (entryDayVeto.sourceSignals || []).includes('B16') ? '周线支撑企稳信号' : '当前买入信号';
        const vetoEvidence = entryDayVeto === waveRejection ? waveEvidence : getWaveEventEvidenceText(entryDayVeto);
        reason = `${vetoEvidence}，形成长上影；${sourceText}原本准备轻仓建仓，本次取消建仓且不画B`;
        if (waveRejection.entryDayVeto) reason += `；${waveRejection.triggerDate || '上次'}清仓后的保护仍有效`;
    } else if (!hasCriticalExit && waveRejection.status === 'pressure_hold' && position > 0 && !isIncrease) {
        event = 'rejection-pressure-hold';
        stateLabel = '压力受阻观察';
        observation = '轻仓观察';
        reason = `${waveEvidence}，收盘重新落回下降MA20下方，但本轮结构防守位${formatPriceLevel(waveRejection.structureDefense?.level)}未破，最多保留${position}%且不加仓`;
    } else if (!hasCriticalExit && waveRejection.status === 'ma20_hold' && position > 0 && !isIncrease) {
        event = 'rejection-ma20-hold';
        stateLabel = 'MA20上方观察';
        observation = '轻仓观察';
        reason = `${waveEvidence}，虽出现压力长上影，但收盘仍站在MA20上方，本次只保留${position}%观察且不加仓`;
    } else if (!hasCriticalExit && !meta?.inCooldown && waveRejection.status === 'pending_hard_break' && !isIncrease) {
        event = 'fresh-break-observation';
        stateLabel = '首破待确认';
        const low = waveRejection.entrySignalLow;
        const anchor = `买入日最低价${Number.isFinite(low) && low > 0 ? formatPriceLevel(low) : ''}`;
        reason = `新仓收盘首次跌破${anchor}，是否确认破位要看下一交易日收盘`;
        if (signalBreakKeepsStructure && position > 0) reason += '；局部信号已失效，但结构支撑未破';
        eventFocus = `下一交易日收盘回到${anchor}或更高，只解除首破锁定，不自动${position ? '加仓' : '建仓'}；若仍低于该价，${position ? '剩余观察仓位降至0%' : '维持空仓'}。其他离场条件仍优先。`;
    } else if (!hasCriticalExit && signalBreakKeepsStructure) {
        event = 'rejection-signal-local-hold';
        reason = lifecycleTransition.text;
    } else if (!hasCriticalExit && waveRejection.status === 'triggered' && !isIncrease) {
        event = ({ signal_hard_invalidation:'rejection-signal-hard-invalidation', fresh_entry_hard_break:'rejection-fresh-entry-hard-break', fresh_entry_failure:'rejection-fresh-entry-failure', fresh_entry_downside_failure:'rejection-fresh-entry-downside', structure_hard_break:'rejection-structure-hard-break' })[waveRejection.eventType] || 'rejection-triggered';
        stateLabel = isStructureHardBreak ? '结构破位离场' : (isSignalHardInvalidation ? '信号硬失效' : (isFreshEntryFailure ? (position === 0 ? '新仓失败离场' : (waveRejection.eventType === 'fresh_entry_downside_failure' ? '新仓下跌防守' : '新仓压力防守')) : '冲高回落止盈'));
        const riskChange = formatPositionChangeClause(previousPosition, position, '仓位');
        const blowoffExit = decision?.waveHighProfitBlowoffExit || waveRejection.highProfitBlowoffExit;
        if (blowoffExit?.applied && position === 0) {
            stateLabel = '冲高回落止盈';
            reason = `${blowoffExit.reason}，当前${riskChange}`;
        } else if (isMA5ProfitExit && position === 0) {
            stateLabel = '5日线止盈离场';
            reason = `${waveEvidence}，本轮持仓仍有浮盈，当前${riskChange}止盈`;
        } else if (isSignalHardInvalidation) {
            reason = `${waveEvidence}，买入信号硬失效，当前${riskChange}并进入局部重入保护`;
        } else if (isStructureHardBreak) {
            reason = `${waveEvidence}，持仓结构失效，当前${riskChange}并进入重入保护`;
        } else if (waveRejection.eventType === 'fresh_entry_hard_break') {
            reason = `${waveEvidence}，${waveRejection.confirmedDay != null ? '首破观察期结束仍未收复，确认新仓硬失效，当前' : '新仓硬失效，风险日'}${riskChange}`;
        } else if (waveRejection.eventType === 'fresh_entry_downside_failure') {
            reason = `${waveEvidence}，形成贴近防守位的大阴线，风险日${riskChange}`;
        } else if (waveRejection.eventType === 'fresh_entry_failure') {
            reason = `${waveEvidence}，${waveRejection.ma20RejectionExit ? '形成长上影且收盘重新落回MA20下方' : '形成长上影且收盘不高于买入日收盘'}，判定新仓冲击压力失败，风险日${riskChange}`;
        } else {
            reason = `${waveEvidence}，判定已有浮盈后的放量冲高回落，风险日实时分档止盈，当前${riskChange}`;
        }
    } else if (!hasCriticalExit && isStockProfitWait(decision)) {
        const pending = waveRejection.status === 'recovery_pending';
        event = pending ? 'recovery-pending' : 'rejection-locked';
        stateLabel = pending ? '恢复待确认' : '风险恢复观察';
        observation = pending ? '继续观察' : '持仓观察';
        profitWait = getStockProfitWaitCopy(meta, decision, waitBlock);
        reason = profitWait.why;
    } else if (!hasCriticalExit && isFirstEntryPressure && facts.kind === 'flat' && ['locked','recovery_pending'].includes(waveRejection.status)) {
        event = 'first-entry-wait';
        stateLabel = '首次建仓待确认';
        const pending = waveRejection.status === 'recovery_pending';
        observation = pending ? '继续观察' : '暂时不买';
        const ref = getWaveRecoveryReference(waveRejection), close = meta?.currentClose;
        const priceFact = ref.value !== null && Number.isFinite(close) && close > 0
            ? `当前收盘${formatPriceLevel(close)}${close > ref.value ? '已高于' : '未高于'}${ref.text}` : '首次建仓条件尚未全部确认';
        reason = pending && waveRejection.recoveryQualificationPassed === true ? '受阻后的价格条件已通过，但今天尚无可执行的首次建仓目标'
            : waitBlock.why || waitBlock.blocker || `${priceFact}；${!pending && waveRejection.lockRemaining > 0 ? '观察期尚未结束' : '价格表现不等于首次建仓获准'}`;
        eventFocus = waitBlock.nextFocus || '';
    } else if (!hasCriticalExit && waveRejection.status === 'locked') {
        event = 'rejection-locked';
        stateLabel = '风险恢复观察';
        observation = '持仓观察';
        const ref = getWaveRecoveryReference(waveRejection), currentClose = meta?.currentClose;
        const blockerText = waitBlock.blocker;
        const recoveryState = ref.value === null || !Number.isFinite(currentClose) || currentClose <= 0 ? '当前恢复价格条件尚待确认'
            : currentClose > ref.value
            ? `当前收盘${formatPriceLevel(currentClose)}已站回${ref.text}，${Number(waveRejection.lockRemaining) > 0 ? '但完整观察期尚未结束' : '仍需可执行的入场依据与最终建仓检查'}`
            : `当前收盘${formatPriceLevel(currentClose)}尚未站回${ref.text}`;
        eventFocus = waitBlock.nextFocus || '';
        reason = waitBlock.why ? waitBlock.why + (facts.kind === 'exit' ? '，本次观察仓位已退出' : '') : blockerText
            ? `${waveRejection.newEntry?.inScope && waveRejection.newEntry.reasonText !== blockerText ? waveRejection.newEntry.reasonText + '；' : ''}${blockerText}，当前保持${position}%；${previousPosition > 0 && position === 0 ? '本次观察仓位已退出' : '价格收复不等于已获准建仓'}`
            : waveRejection.newEntry?.inScope
            ? `${waveRejection.triggerDate || '此前'}的风险事件后，${waveRejection.newEntry.reasonText}；原结构恢复仍按既有收复或回踩条件确认，新交易独立审查，不要求先收复旧止损位，当前保持${position}%`
            : `${waveRejection.triggerDate || '此前'}的风险事件仍在局部保护期；${recoveryState}，事件前旧积分不立即触发回补，当前保持${position}%防守仓位`;
    } else if (!hasCriticalExit && waveRejection.status === 'released') {
        event = 'rejection-recovering';
        stateLabel = (waveRejection.reentryRoute === 'new-entry' || isMatureProfitStaleReset) && position > 0 ? '新一轮建仓' : '风险解除';
        if (position <= 0) { stateLabel = '恢复待确认'; observation = '继续观察'; }
        else observation = '继续持有';
        let recoveryText = `当前已收复事件高点${formatPriceLevel(Number(waveRejection.triggerHigh))}且事件后的新信号仍有效`;
        if (waveRejection.pullbackRecovery) {
            recoveryText = `事件后新出现${(waveRejection.freshPullbackSignals || []).map(getUserSignalText).join('、') || '有效回踩企稳'}，并站上未下行的MA${Number(waveRejection.pullbackMovingAveragePeriod) || 20}`;
        } else if (waveRejection.strongFreshRecovery) {
            recoveryText = `事件后新积分已达到${Number(waveRejection.postEventScore) || 0}/${Number(waveRejection.minimumPostEventScore) || Number(STRATEGY?.buyThreshold) || 4}，且来自${(waveRejection.postEventScoreSignals || []).length}个独立计分组`;
        } else if (isMatureProfitStaleReset) {
            const stale = waveRejection.matureProfitStaleReset || {};
            recoveryText = `成熟止盈旧事件已超过${Number(stale.minimumEventAgeTradingDays) || 11}个交易日正常恢复窗口，事件后买入积分达到${Number(waveRejection.postEventScore) || Number(stale.postEventScore) || 0}/${Number(stale.minimumPostEventScore) || Number(STRATEGY?.buyThreshold) || 4}且来自${(waveRejection.postEventScoreSignals || stale.postEventScoreSignals || []).length}个独立计分组`;
        } else if (waveRejection.stableRecovery) {
            recoveryText = `当前收盘已站回${getWaveRecoveryReference(waveRejection).text}`;
        } else if (isStructureHardBreak || isFirstEntryPressure) {
            recoveryText = waveRejection.recoveredRiskHigh && waveRejection.hasFreshPostEventSignal
                ? `收盘已高于${isStructureHardBreak ? getWaveRecoveryReference(waveRejection).text : '受阻日高点'}，且事件后的新信号仍有效` : '当日恢复检查已通过';
        }
        const originalRoute = waveRejection.eventType === 'mature_profit_rejection' ? '止盈后恢复：' : '原结构恢复：';
        reason = isMatureProfitStaleReset
            ? (position > 0
                ? `${recoveryText}，新确认枢轴、当前环境资格与防守距离检查通过，按新一轮建仓建立${position}%试探仓并重新冻结本轮防守位，不要求收复旧止盈参考价`
                : `${recoveryText}，但尚未通过最终首次建仓检查，当前继续空仓；${decision.waveContext?.mainEvent || '等待本轮入场条件全部满足'}`)
            : waveRejection.reentryRoute === 'new-entry'
            ? (position > 0
                ? `${recoveryText}，本轮首次建仓资格和防守距离通过，按新一轮建仓建立${position}%试探仓，不要求收复旧止损位，已重新冻结本轮防守位`
                : `${recoveryText}，但尚未通过最终首次建仓检查，当前继续空仓；${decision.waveContext?.mainEvent || '等待本轮入场条件全部满足'}`)
            : `${waveRejection.reentryRoute === 'original-recovery' ? originalRoute : ''}${recoveryText}，局部保护解除，当前先恢复至${position}%仓位观察`;
        if (isFirstEntryPressure && isEntry) {
            event = 'first-entry-approved';
            stateLabel = '首次试探建仓';
            reason = `${recoveryText}，受阻后的首次建仓检查通过，建立${position}%试探仓`;
        }
    } else if (!hasCriticalExit && waveRejection.status === 'recovery_pending' && !position) {
        event = 'recovery-pending';
        stateLabel = '恢复待确认';
        observation = '继续观察';
        eventFocus = waitBlock.nextFocus || '';
        if (waveRejection.recoveryQualificationPassed === true) {
            const ref = getWaveRecoveryReference(waveRejection);
            const price = waveRejection.stableRecovery && ref.value !== null ? `收盘已高于${ref.text}，` : '';
            const missing = waveRejection.hasFreshPostEventSignal === false ? '事件后尚无仍有效的新入场信号' : '本日尚无可执行的建仓目标';
            reason = `${price}原事件的恢复条件今天已通过，但${missing}，继续空仓`;
        } else {
            const blocker = waitBlock.why || waitBlock.blocker || getWaveRecoveryBlockText(meta, waveRejection);
            reason = blocker ? `${blocker}，继续空仓观察` : '本日尚无可执行的恢复仓位，继续空仓观察';
        }
    } else if (!hasCriticalExit && waveRejection.status === 'recovery_started') {
        event = waveRejection.delayedPullback?.applied && isEntry && waveRejection.delayedPullback.confirmationDate === meta?.currentDate ? 'rejection-delayed-pullback' : 'rejection-recovering';
        const delayedReentryToday = waveRejection.delayedPullback?.applied === true && waveRejection.delayedPullback.confirmationDate === meta?.currentDate && position > 0;
        stateLabel = delayedReentryToday ? '回踩确认再入场' : (waveRejection.reentryRoute === 'new-entry' ? '新仓观察' : '分步恢复');
        if (position <= 0) { stateLabel = '恢复待确认'; observation = '继续观察'; }
        else observation = '继续持有';
        reason = waveRejection.delayedPullback?.applied === true && waveRejection.delayedPullback.confirmationDate === meta?.currentDate
            ? `${waveRejection.delayedPullback.touchDate}回踩20日线附近后，今日收阳企稳且未再破回踩低点，恢复${position}%试探仓，并按本次确认日低点重新设置防守位`
            : `${isMA5ProfitExit ? '5日线止盈' : '冲高回落事件'}后首次恢复，当前最多恢复至${position}%仓位`;
    } else if (!hasCriticalExit && waveRejection.status === 'recovery_hold' && facts.kind === 'hold') {
        event = isFirstEntryPressure ? 'first-entry-hold' : 'rejection-recovering';
        stateLabel = waveRejection.reentryRoute === 'new-entry' ? '新仓观察' : '分步恢复';
        observation = '继续持有';
        reason = waveRejection.reentryRoute === 'new-entry'
            ? `新一轮建仓后仍在低仓确认期，当前保持${position}%仓位，按本轮新防守位管理风险`
            : `${isFirstEntryPressure ? '首次建仓' : isStructureHardBreak ? '原结构恢复' : isMA5ProfitExit ? '5日线止盈' : '冲高回落事件'}后仍在低仓确认期，当前保持${position}%仓位`;
    } else if (!hasCriticalExit && waveExpiryB11TakeoverAdd.applied && facts.kind === 'increase') {
        event = 'expiry-b11-takeover-add';
        stateLabel = '回踩确认加仓';
        reason = `前一日到期防守观察成功后，今日新出现均线回踩不破并重新站上MA5与MA20，MA20保持未下行，当前从${previousPosition}%提高至${position}%`;
    } else if (!hasCriticalExit && waveExpiryB11TakeoverAdd.active && facts.kind === 'hold') {
        event = 'expiry-b11-takeover-add';
        stateLabel = '确认仓持有';
        observation = '继续持有';
        reason = `${waveExpiryB11TakeoverAdd.triggerDate || '此前'}的回踩确认仍有效，继续持有`;
    } else if (!hasCriticalExit && waveExpiryB11TakeoverAdd.status === 'released' && facts.kind === 'reduce') {
        event = 'expiry-b11-takeover-released';
        stateLabel = '降回轻仓';
        reason = `当前不再满足原确认仓位的持有条件，由${previousPosition}%降至${position}%；原有轻仓仍满足观察条件，暂不全部离场`;
    } else if (!hasCriticalExit && waveHoldingBaseline.applied && facts.kind === 'hold' && !wavePeak.candidate) {
        event = 'holding-score-baseline';
        stateLabel = '趋势持有';
        observation = '继续持有';
        reason = waveHoldingBaseline.reason;
    } else if (!hasCriticalExit && waveB6TrendAdd.applied && facts.kind === 'increase') {
        event = 'b6-trend-add';
        stateLabel = '回踩确认加仓';
        reason = `今日缩量回踩${waveB6TrendAdd.movingAveragePeriod}日线后收回，且该均线未下行，触发趋势修复加仓，当前从${previousPosition}%提高至${position}%`;
    } else if (!hasCriticalExit && isProbeEntry) {
        event = 'multi-timeframe-probe';
        stateLabel = '多周期底部共振试探';
        reason = `周线双底第二底与日线B20共振，当前建立${position}%底部试探仓；该信号属于低位修复，不等同于颈线突破确认`;
    } else if (!hasCriticalExit && wavePositionStage.stage === 'breakout-wait' && facts.kind === 'flat') {
        event = 'stage-breakout-wait';
        stateLabel = '突破后等回踩';
        observation = '暂不追价';
        reason = `${wavePositionStage.breakoutDate || '此前'}的突破仍在有效窗口内，等待首次有效回踩，不追价建仓`;
        eventFocus = Number.isInteger(wavePositionStage.breakoutAge) && wavePositionStage.breakoutAge >= STRATEGY.windowDays
            ? '今天是这次突破窗口的最后一天；若收盘仍无有效回踩，下一交易日不沿用这次突破，按新的入场与防守条件重新评估。'
            : '突破仍有效时，等首次出现新的缩量或均线回踩确认，并通过入场与防守检查后再评估建仓。若突破失效或窗口到期，不沿用这次突破。';
    } else if (!hasCriticalExit && waveEntryBlocked && previousPosition === 0) {
        event = 'wave-entry-blocked';
        stateLabel = '建仓条件未满足';
        reason = decision.waveContext?.entryBlockers
            ? `${waveEntryBlocked}，当前继续空仓`
            : `买入积分${Number(meta?.windowScore) >= threshold ? '已达到' : '为'} ${scoreText}，但${waveEntryBlocked}，当前保持0%，等待首次建仓条件全部满足`;
    } else if (!hasCriticalExit && isReduce && regimeCapActive) {
        event = 'wave-regime-cap';
        stateLabel = '环境防守';
        reason = `${appliedRegimeCap.reason}，当前由${previousPosition}%降至${position}%`;
    } else if (!hasCriticalExit && peakApplied) {
        event = isReduce ? 'peak-reduction' : 'peak-blocked-add';
        stateLabel = '波峰防守';
        observation = '谨慎持有';
        reason = `${peakObservation}，${isReduce ? '触发减仓防守' : '暂不执行原计划的加仓'}`;
    } else if (!hasCriticalExit && wavePositionStage.increaseApplied && position > previousPosition) {
        event = wavePositionStage.stage === 'trend' ? 'stage-trend-increase' : isBreakoutPullbackEntry ? 'stage-entry-pullback' : wavePositionStage.stage === 'entry' && isEntry ? 'stage-entry-probe' : 'stage-confirmation-increase';
        stateLabel = wavePositionStage.stage === 'trend'
            ? (position < 80 ? '趋势建议受限' : (previousPosition === 0 ? '趋势确认建仓' : '趋势延续加仓'))
            : (wavePositionStage.stage === 'entry' && previousPosition === 0
                ? (isBreakoutPullbackEntry ? '回踩试探建仓' : '试探观察')
                : (previousPosition === 0 ? (position <= 30 ? '试探观察' : '底部确认建仓') : '反转确认加仓'));
        const triggerText = wavePositionStage.triggerSignal === 'B19'
            ? '今日双底颈线突破完成底部结构确认'
            : (wavePositionStage.triggerSignal === 'multi-reversal'
                ? `今日底背离与${wavePositionStage.freshGroupCount || 2}组反转信号共振`
                : `今日新出现${getUserSignalText(wavePositionStage.triggerSignal)}`);
        reason = waveShortRepair.qualified ? `${waveShortRepair.reason}，本次按短期修复提高仓位，中期趋势尚未确认反转`
            : wavePositionStage.stage === 'trend'
            ? `${triggerText}，且个股保持完整多头结构，当前${previousPosition === 0 ? '首次建议' : `从${previousPosition}%提高至`}${position}%${position >= 80 ? '趋势仓' : '策略参考仓位'}`
            : (wavePositionStage.stage === 'entry' && previousPosition === 0
                ? (isBreakoutPullbackEntry
                    ? `${wavePositionStage.breakoutDate}突破后，今日${getUserSignalText(wavePositionStage.triggerSignal)}完成首次回踩确认，当前建立${position}%低吸试探仓`
                    : `${buyCauseText}，${scoreBelowThreshold && getSignalStateCode(meta) === SIGNAL_STATE.WATCH ? `买入积分${scoreText}，本次按低仓观察条件` : '当前'}建立${position}%试探仓，等待后续有效确认`)
                : `${triggerText}，当前${previousPosition === 0 ? '建立' : `从${previousPosition}%提高至`}${position}%${position >= 50 ? '确认' : '试探'}仓`);
    } else if (facts.kind === 'hold' && position === 30 && waveMA20PullbackObservation.applied && waveMA20PullbackObservation.status === 'extended') {
        event = 'ma20-pullback-extended';
        stateLabel = '动能补充观察';
        reason = `${waveMA20PullbackObservation.triggerDate || '前一交易日'}的MACD死叉后，收盘未再走低，仍守住结构防守位${formatPriceLevel(waveMA20PullbackObservation.defenseLevel)}，再观察一个交易日`;
    } else if (facts.kind === 'hold' && position === 30 && waveMA20PullbackObservation.status === 'taken_over'
        && Number.isInteger(waveMA20PullbackObservation.extensionDay)) {
        event = 'ma20-pullback-extension-confirmed';
        stateLabel = '补充观察通过';
        reason = waveMA20PullbackObservation.shortRepairApplied
            ? `收盘较前一日走高并站回${waveMA20PullbackObservation.shortMovingAveragePeriod}日均线，短线修复得到确认，结束补充观察`
            : `${waveMA20PullbackObservation.recoveredMovingAverage ? '已站回20日均线' : '出现新的有效回踩确认'}，结束补充观察`;
    } else if (!hasCriticalExit && waveMA20PullbackObservation.applied && position > 0 && !isIncrease) {
        event = ({standalone_l3:'ma20-pullback-standalone-l3',limited_hard_invalidation:'ma20-pullback-limited-hard',breakout_pullback:'ma20-pullback-breakout'})[waveMA20PullbackObservation.defenseType] || 'ma20-pullback-observation';
        stateLabel = waveMA20PullbackObservation.defenseType === 'standalone_l3'
            ? (waveMA20PullbackObservation.oneDayL3Closure ? '动能转弱观察' : 'MA20趋势防守')
            : (waveMA20PullbackObservation.defenseType === 'limited_hard_invalidation'
                ? 'MA20回踩防守'
                : (waveMA20PullbackObservation.defenseType === 'breakout_pullback' ? '突破后回踩观察' : 'MA20回踩观察'));
        observation = '轻仓观察';
        reason = waveMA20PullbackObservation.defenseType === 'standalone_l3'
            ? (waveMA20PullbackObservation.oneDayL3Closure
                ? `今日出现单独MACD死叉，但结构防守位尚未失守，先轻仓观察`
                : `今日出现单独MACD死叉，但价格仍在完整多头结构中，先轻仓观察`)
            : (waveMA20PullbackObservation.defenseType === 'limited_hard_invalidation'
                ? `买点失效位虽被收盘跌破，但价格仍守住MA20，先保留${position}%观察`
                : (waveMA20PullbackObservation.defenseType === 'breakout_pullback'
                    ? waveMA20PullbackObservation.reason
                    : `今日收盘仅小幅低于抬升中的${waveMA20PullbackObservation.movingAveragePeriod}日线，但下影线明显收回、结构防守位未破，当前保留${position}%轻仓观察一日，不加仓也不清仓`));
    } else if (!hasCriticalExit && waveMA20PullbackObservation.status === 'expired' && facts.kind === 'exit') {
        event = 'ma20-pullback-expired';
        stateLabel = Number.isInteger(waveMA20PullbackObservation.extensionDay) ? '补充观察结束' : 'MA20观察结束';
        reason = `${getWaveMA20ObservationFailureText(waveMA20PullbackObservation, meta, decision?.exit)}，当前从${previousPosition}%降至${position}%`;
    } else if (!hasCriticalExit && waveExpiryHandoff.applied && position > 0 && !isIncrease) {
        event = waveExpiryHandoff.trendWashout ? 'expiry-handoff-trend-washout' : 'expiry-handoff';
        stateLabel = waveExpiryHandoff.trendWashout
            ? '趋势洗盘观察'
            : (waveExpiryHandoff.observationMode === 'defensive' ? '到期防守观察' : '反弹接管观察');
        observation = '轻仓观察';
        const momentumText = (waveExpiryHandoff.momentumSignals || []).join('、') || '短线动能继续改善';
        reason = waveExpiryHandoff.trendWashout
            ? `买入积分仅因窗口到期降为${scoreText}，但MA${waveExpiryHandoff.trendMAPeriod}仍高于MA${waveExpiryHandoff.longMAPeriod}且未下行，当前按上涨趋势洗盘保留${position}%防守仓位`
            : (waveExpiryHandoff.observationMode === 'defensive'
            ? `原买入积分仅因窗口到期由${waveExpiryHandoff.previousWindowScore}/${threshold}降至${scoreText}，但价格仍守住原买点防守位，且${momentumText}，当前保留${position}%轻仓防守观察一日`
            : `原买入积分仅因窗口到期由${waveExpiryHandoff.previousWindowScore}/${threshold}降至${scoreText}，但价格仍守住原买点防守位、重新站上${waveExpiryHandoff.shortMAPeriod}日线，且${momentumText}，当前保留${position}%轻仓等待接管`);
    } else if (!hasCriticalExit && waveExpiryHandoff.status === 'expired' && facts.kind === 'exit') {
        event = 'expiry-handoff-expired';
        stateLabel = '到期观察结束';
        reason = `${getWaveExpiryObservationFailureContext(waveExpiryHandoff, meta, decision?.exit).text}，当前从${previousPosition}%降至${position}%`;
    } else if (!hasCriticalExit && position === 0 && meta?.inCooldown) {
        reason = '此前离场后的冷静期尚未结束，继续空仓等待';
    } else if (!hasCriticalExit && position > 0 && localGuard?.active) {
        stateLabel = '局部防守观察';
        observation = '轻仓观察';
        reason = `均线回踩局部防守位${formatPriceLevel(localGuard.localLevel)}尚未收复，${isReduce ? `当前由${previousPosition}%降至${position}%` : `当前最多保留${position}%试探仓`}，暂不加仓`;
    } else if (!hasCriticalExit && lifecycleTransition.text) {
        reason = lifecycleTransition.text;
    } else if (hasPositionExit && getDecisionExitStateCode(decision) === EXIT_STATE.NONE && hasPreviousPosition && basePositionIsEmpty) {
        const scoreReason = scoreIsEmpty
            ? `${previousPosition <= 30 ? '此前试探仓' : '此前持仓'}依赖的买入信号已失效，买入积分降为 ${scoreText}`
            : `${previousPosition <= 30 ? '此前试探仓' : '此前持仓'}依赖的买入条件已不足，买入积分为 ${scoreText}，低于开仓门槛 ${threshold}/${threshold}`;
        const exitText = previousPosition <= 30 ? `退出${previousPosition}%试探仓，当前仓位为 0%` : positionToZeroText;
        reason = `${scoreReason}，${exitText}，先空仓观察`;
    } else if (hasPositionExit && getDecisionExitStateCode(decision) === EXIT_STATE.NONE && hasPreviousPosition) {
        reason = positionChange.reason || `当前结构或生命周期防守使策略参考仓位归零，${positionToZeroText}，先空仓防守`;
    } else if (hasPositionExit && getDecisionExitStateCode(decision) === EXIT_STATE.NONE) {
        reason = '当前没有满足开仓条件，策略参考仓位保持0%，继续空仓观察';
    } else if (hasCriticalExit && strongExitSignals.length) {
        const exitText = [...strongExitSignals, ...otherExitSignals].map(formatExitSignal).join('、');
        const triggerText = meta?.repeatedStrongExit ? '今日再次触发强离场' : '今日触发强离场';
        reason = `${triggerText}：${exitText}；此前买入依据失效，先离场防守`;
    } else if (hasCriticalExit) {
        const exitReason = directExitSignals.length
            ? `${directExitSignals.map(formatExitSignal).join('、')}，${position === 0 && [EXIT_STATE.REDUCE, EXIT_STATE.DEFENSIVE].includes(getDecisionExitStateCode(decision)) ? '原持有条件不再满足' : `当前按${exitLevel}处理`}`
            : (decision?.exit?.detail || `当前按${exitLevel}处理`);
        const zeroPositionText = position === 0 ? `，${positionToZeroText}，先空仓防守` : '，当前先处理风险';
        reason = `${exitReason}${zeroPositionText}`;
    } else if (hasPositionExit && hasPreviousPosition) {
        const warningNames = (meta?.warningSignals || []).slice(0, 2).map(getUserSignalText);
        const warningEvidence = warningNames.length
            ? `今日出现${warningNames.join('、')}预警${scoreBelowThreshold ? `，同时买入积分为${scoreText}，未达到开仓门槛${threshold}/${threshold}` : ''}`
            : '';
        const exitReason = directExitSignals.length
            ? `${directExitSignals.map(formatExitSignal).join('、')}，${position === 0 ? '原持有条件不再满足' : `当前按${exitLevel}处理`}`
            : (waveStructureExit
                ? decision.waveContext.mainEvent
                : (warningEvidence || decision?.exit?.detail || `当前按${exitLevel}处理`));
        const positionAction = position === 0
            ? `${positionToZeroText}，先空仓防守`
            : `当前从${previousPosition}%降至${position}%防守`;
        reason = `${exitReason}，${positionAction}`;
    } else if (!hasCriticalExit && waveRejection.status === 'hard_break_recovered' && facts.kind === 'hold') {
        stateLabel = '首破锁定解除';
        reason = '收盘已收复买入日最低价，只解除首破观察；今天没有新增仓位';
    } else if (isReduce) {
        reason = positionChange.reason;
    } else if (!hasCriticalExit && wavePeak.candidate && !wavePeak.confirmed && !isReduce && !isIncrease && !waveEntryBlocked) {
        event = 'pressure-background';
        stateLabel = '压力区观察';
        observation = position > 0 ? '谨慎持有' : '暂不追价';
        reason = wavePeak.reason || '已接近日线或周线压力区，先观察波峰是否确认';
    } else if (position === 0) {
        reason = `买入积分当前为${meta?.windowScore ?? 0}分，${scoreBelowThreshold ? `未达常规建仓门槛${threshold}分` : '但积分本身不等于建仓资格'}，今天没有获准建仓`;
    } else if (isEntry) {
        reason = positionChange.reason;
    } else if (isIncrease && getSignalStateCode(meta) === SIGNAL_STATE.HOLD) {
        reason = `价格重新站回20日线，趋势抱单状态接管此前轻仓观察，当前从${previousPosition}%提高至${position}%`;
    } else if (isIncrease) {
        reason = positionChange.reason;
    } else if (peakHold) {
        event = 'pressure-background';
        stateLabel = '压力区观察';
        observation = '谨慎持有';
        reason = `${peakObservation}，但目前没有触发减仓或离场`;
    } else if (position <= 30) {
        reason = scoreReady
            ? `${buyCauseText}使买入积分维持在 ${scoreText}，当前按${position}%轻仓继续观察`
            : `买入积分为 ${scoreText}，当前按${position}%轻仓继续观察`;
    } else {
        reason = scoreReady
            ? `${buyCauseText}，继续支持当前持仓`
            : `买入积分为 ${scoreText}，当前按${position}%仓位继续观察`;
    }
    if (event === 'rejection-locked' && position === 0 && waveRejection.finalRejectionReason && waveRejection.finalRejectionDay === meta?.currentDay) {
        stateLabel = previousPosition > 0 && position === 0 ? '恢复观察结束' : '建仓条件未满足';
        observation = '持仓观察';
    }

    // 只突出已有、当前生效的回撤预警；不把观察信号升级为离场，也不覆盖结构/观察事件。
    if (!hasCriticalExit && isReduce && (meta?.warningSignals || []).includes('L9')
        && ['信号失效', '风险防守', '风险观察', '弱势观察'].includes(stateLabel)) {
        stateLabel = '高点回撤防守';
        const warningName = getUserSignalText('L9');
        if (!reason.includes(warningName)) reason = `今日出现${warningName}预警；${reason}`;
    }
    const why = getPlainDisplayText(reason);
    // 动作可以是加仓，但最终档位仍可能被上限压低。只引用实际压到最终档的上限。
    const positionEvent = regimeCapActive ? 'wave-regime-cap' : event;
    const positionNote = profitWait && !regimeCapActive
        ? positionResultCopy(`止盈后尚未获准${position ? '补仓' : '重新建仓'}，`, formatPositionChangeClause(previousPosition, position))
        : formatStockConclusionPosition(positionEvent, { decision, meta, position, previousPosition,
            waveRejection, waveShortRepair, waveMA20PullbackObservation, waveExpiryHandoff });
    const positionWhy = [positionNote?.text || getPlainDisplayText(positionChange.positionExplanation), profitWait?.reference].filter(Boolean).join('。');
    const positionWhyCode = positionNote ? positionEvent : 'position-path';
    const lockRemaining = Math.max(0, Number(waveRejection.lockRemaining) || 0);
    const freshScoreRecoveryAllowed = ['fresh_entry_failure', 'fresh_entry_downside_failure'].includes(waveRejection.eventType)
        && waveRejection.ma20RejectionExit !== true;
    const lockedNextFocus = event !== 'rejection-locked' || profitWait ? '' : waveRejection.newEntry?.inScope
        ? getWaveNewEntryNextFocus(waveRejection)
        : lockRemaining > 0
        ? `当前是风险事件后的第${Math.max(1, Number(waveRejection.lockAge) || 1)}个观察交易日，还需等待${lockRemaining}个交易日；最早下一个交易日重新评估30%试探仓。`
        : (isHardInvalidationProtection
            ? getWaveOriginalRecoveryNextFocus(waveRejection)
            : (freshScoreRecoveryAllowed
                ? `完整观察期已结束；等事件后新积分达到${Number(waveRejection.minimumPostEventScore) || Number(STRATEGY?.buyThreshold) || 4}分且至少来自${Number(waveRejection.minimumPostEventGroups) || 2}个独立计分组，风险稳定后可恢复最多30%试探仓，不要求先收复风险日收盘价。`
                : `完整观察期已结束；${getWavePriceRecoveryPaths(waveRejection)}并通过风险检查后，才评估${position > 0 ? '加仓' : '建仓'}。`));
    const displayedDefense = getDecisionDefenseDisplay(decision);
    const layerDefenseText = displayedDefense ? displayedDefense.label + formatPriceLevel(displayedDefense.level) : '本轮有效防守位';
    // 本日退档和次日观察可以同时成立；只保留最终仍有持仓、已实际生效的观察条件。
    const keepsObservation = position > 0 && !isIncrease && !hasCriticalExit;
    const nextFocus = eventFocus || (profitWait ? profitWait.nextFocus : event === 'rejection-entry-blocked'
        ? (waveRejection.entryDayVeto ? '后续仍按原清仓事件的恢复条件重新评估，不按今天的压力价重置条件。'
            : getWaveFirstEntryPressureFocus(waveRejection))
        : (event === 'rejection-locked'
            ? lockedNextFocus
            : (event === 'expiry-b11-takeover-add'
        ? `若出现压力回落、预警或仓位上限收紧，先由确认仓降回30%轻仓。若原有轻仓条件失效、收盘跌破${layerDefenseText}或出现离场信号，再按规则降至0%。`
        : (keepsObservation && waveMA20PullbackObservation.applied
            ? getWaveMA20ObservationNextFocus(waveMA20PullbackObservation)
            : (keepsObservation && waveExpiryHandoff.applied
                ? (waveExpiryHandoff.trendWashout
                    ? `洗盘观察最多保留${waveExpiryHandoff.maxTradingDays || 2}个交易日；期间需重新站回MA20或出现新的有效买入信号接管。若MA20转弱、收盘跌破原买点防守位或出现离场信号，仓位降至0%。`
                    : (waveExpiryHandoff.observationMode === 'defensive'
                    ? `下一交易日需同时重新站上MA5与MA20，或出现新的有效买入信号。若到期仍未满足上述条件，或收盘跌破观察日低点${formatPriceLevel(waveExpiryHandoff.triggerLow)}、原买点防守位${formatPriceLevel(waveExpiryHandoff.entryLow)}，或出现离场信号，仓位降至0%。`
                    : `下一交易日需确认趋势仍支持持仓，或出现新的有效买入信号。若到期仍未满足上述条件，或跌破原买点防守位${formatPriceLevel(waveExpiryHandoff.entryLow)}、出现离场信号，仓位降至0%。`))
                : getPlainDisplayText(getStockNextFocus(meta, decision, position, hasWarning)))))));

    return {
        state: stateLabel, eventCode: event,
        action: getConclusionAction(facts, 'stock', observation),
        positionFacts: facts,
        positionText: `${position}%`,
        why,
        positionWhy,
        positionActionText: positionNote ? positionNote.actionText : positionChange.finalChangeText,
        positionWhyCode,
        nextFocus,
        reason: why,
        positionExplanation: positionWhy,
        invalidCondition: nextFocus
    };
}

function getEffectiveIndexMarketGate(gate, position, previousPosition) {
    // 指数规则返回的是上游审批结果；若后续防守给出更低仓位，不能把最终动作归因于宽基。
    if (gate?.type === 'entry-blocked' && position === 0 && previousPosition === 0) return gate;
    if (gate?.type === 'increase-capped' && Number.isFinite(gate.cap)
        && position < Math.max(...POSITION_STEPS)
        && position === Math.max(previousPosition, gate.cap)) return gate;
    return null;
}

function getIndexMarketLimitCopy(gate, position, previousPosition) {
    const indexNames = '沪深300、中证500、中证1000';
    if (gate.type === 'entry-blocked') return positionResultCopy(`${indexNames}的行情数据还没补齐，本次暂不开仓，维持0%`);
    if (gate.cap === 0) return positionResultCopy(`${indexNames}的行情数据还没补齐，本次不加仓，维持${position}%风险仓位`);
    const strength = gate.strengthTier === 'independent' ? '当前指数自身走强，但' : '';
    const result = position === previousPosition ? `本次不加仓，维持${position}%风险仓位`
        : previousPosition === 0 ? `本次风险仓位只开到${position}%` : `本次风险仓位只加到${position}%`;
    return positionResultCopy(`${strength}${indexNames}中至少两项走弱，`, result);
}

// 只解释与最终仓位一致的指数恢复阶段；观察期间若另有真实离场，仍由离场原因解释。
function getIndexRecoveryCopy(p, facts, marketGate, meta) {
    const { kind, position, previousPosition } = facts;
    const same = kind === 'flat' || kind === 'hold';
    const change = formatPositionChangeClause(previousPosition, position, '风险仓位');
    const gate = marketGate ? `；${getIndexMarketLimitCopy(marketGate, position, previousPosition).text}` : '';
    const defense = position > 0 ? '若出现离场信号，降低风险' : '若风险未解除，继续保持0%';
    if (p.status === 'locked' && p.active && same) {
        const why = p.lockRemaining > 0 ? `指数新仓失败后的观察期未满，还需等待${p.lockRemaining}个交易日`
            : p.blockedByRiskSignal ? '当日仍有量价分歧，指数恢复受到阻止' : '指数新仓失败后的保护尚未解除';
        return { state:'指数恢复观察', why, positionNote:positionResultCopy(`保护期间不新增风险，${change}${gate}`), nextFocus:getIndexUnlockFocus(p, position) };
    }
    if (p.status === 'recovery_pending' && kind === 'flat') {
        // 保护可以早已解除；当日信号取自所选日，不把旧事件的阻断标志当作今天的。
        const risk = getCurrentRiskSignalText(meta);
        return { state:'指数等待恢复', why:`此前的指数新仓保护已解除，${risk ? `但今日出现${risk}，` : '但今天'}没有可执行的风险仓位目标`,
            positionNote:positionResultCopy(`没有获准恢复的仓位，${change}${gate}`), nextFocus:`${risk ? '先看今日风险是否缓解，' : ''}等有效指数动能形成可执行的风险仓位目标，再评估恢复；${defense}。` };
    }
    const released = ['released', 'recovery_started'].includes(p.status) && (facts.isIncrease || kind === 'hold');
    const holding = p.status === 'recovery_hold' && kind === 'hold';
    if (!released && !holding) return null;
    let why = '指数仍处于恢复后的低仓观察，本日不扩大风险';
    if (released) {
        const evidence = p.status === 'recovery_started' ? '此前的保护已解除，今天重新出现可执行的风险目标'
            : p.hasFreshPostEventSignal ? '事件后出现了仍有效的新指数动能信号，指数新仓保护解除'
            : p.stableRecovery ? '收盘已高于恢复参考价，指数新仓保护解除'
            : p.recoveredRiskHigh ? '收盘已突破风险日高点，指数新仓保护解除' : '本次指数新仓保护已解除';
        why = `${evidence}，${change}`;
    }
    const wait = p.recoveryHoldRemaining > 0 ? `先按恢复档观察${p.recoveryHoldRemaining}个交易日，` : '';
    return { state:holding ? '指数低仓观察' : '指数保护解除', why, positionNote:positionResultCopy('本次按恢复档', `采用${position}%风险仓位`, gate),
        nextFocus:`${wait}后续提高风险仍需指数动能支持${marketGate ? '、且市场限制允许' : ''}；${defense}。` };
}

function getIndexDecisionSummary(meta, decision) {
    const facts = getConclusionPositionFacts(decision);
    const { position, previousPosition, isEntry, isIncrease, isReduce } = facts;
    const riskPositionLabel = position <= 30 ? '低风险暴露' : '风险仓位';
    const exitLevel = decision?.exit?.level || '无明确离场';
    const scoreReady = !!decision?.signalReady || (meta?.windowScore ?? 0) >= (STRATEGY?.buyThreshold ?? Infinity);
    const hasWarning = (meta?.warningSignals || []).length > 0;
    const hasCriticalExit = position === 0 && ([EXIT_STATE.HARD,EXIT_STATE.STRONG].includes(getDecisionExitStateCode(decision)) || hasDecisionActionFlag(decision,'hard-or-avoid'));
    const hasPositionExit = position === 0 && (hasCriticalExit || hasDecisionActionFlag(decision,'exit'));
    const scoreText = `${meta?.windowScore ?? 0}/${STRATEGY?.buyThreshold ?? '-'}`;
    const threshold = Number(STRATEGY?.buyThreshold);
    const basePosition = Number(decision?.basePosition);
    const scoreIsEmpty = (meta?.windowScore ?? 0) <= 0;
    const scoreBelowThreshold = Number.isFinite(threshold) && (meta?.windowScore ?? 0) < threshold;
    const basePositionIsEmpty = Number.isFinite(basePosition) ? basePosition <= 0 : scoreBelowThreshold;
    const directExitSignals = meta?.exitSignals || [];
    const strongExitSet = getStrongExitSignals(STRATEGY);
    const strongExitSignals = directExitSignals.filter(signal => strongExitSet.has(signal));
    const otherExitSignals = directExitSignals.filter(signal => !strongExitSet.has(signal));
    const formatExitSignal = signal => getUserSignalText(signal);
    const signalCause = getSignalCauseSummary(meta);
    const causeText = signalCause.text || '当前有效指数动能信号';
    const lifecycleTransition = getSignalLifecycleTransition(meta, decision, 'index', facts);
    const waveRejection = decision?.waveRejectionProtection || { status: 'none', active: false };
    const isFreshEntryFailure = ['fresh_entry_failure', 'fresh_entry_downside_failure', 'fresh_entry_hard_break'].includes(waveRejection.eventType);
    const isFreshEntryRejectionFailure = waveRejection.eventType === 'fresh_entry_failure';
    const waveEvidence = getWaveEventEvidenceText(waveRejection);
    const waveExpiryHandoff = decision?.waveExpiryHandoff || { applied: false };
    const riskPositionToZero = previousPosition > 0 ? `风险仓位从${previousPosition}%降至 0%` : '风险仓位保持 0%';

    const freshFailure = !hasCriticalExit && !isIncrease && waveRejection.status === 'triggered' && isFreshEntryFailure;
    const expiryObservation = !freshFailure && !hasCriticalExit && !meta?.inCooldown && !isIncrease && position > 0 && waveExpiryHandoff.applied;
    const marketGate = !hasCriticalExit && !meta?.inCooldown && !freshFailure && !expiryObservation
        ? getEffectiveIndexMarketGate(decision?.marketGate, position, previousPosition) : null;
    const recovery = isFreshEntryFailure && !hasCriticalExit && !meta?.inCooldown && !expiryObservation
        ? getIndexRecoveryCopy(waveRejection, facts, marketGate, meta) : null;
    let stateLabel = '指数动能不足';
    if (hasCriticalExit) {
        stateLabel = '指数破位防守';
    } else if (position === 0) {
        stateLabel = meta?.inCooldown ? '指数冷静期' : (marketGate ? '指数暂缓开仓'
            : (hasPositionExit ? (basePositionIsEmpty && directExitSignals.length === 0 ? '指数动能失效' : '指数风险防守') : scoreBelowThreshold ? '指数动能不足' : '指数暂缓提高风险'));
    } else if (position <= 30) {
        stateLabel = hasDecisionActionFlag(decision,'reduce') || hasWarning ? '弱势防守' : '低位观察';
    } else if (scoreReady && position >= 50) {
        stateLabel = hasWarning ? '指数转强但偏热' : '指数动能转强';
    } else {
        stateLabel = '指数震荡观察';
    }

    if (freshFailure) {
        stateLabel = position === 0 ? '指数新仓失败离场' : (isFreshEntryRejectionFailure ? '指数新仓冲高防守' : '指数新仓下跌防守');
    } else if (recovery) {
        stateLabel = recovery.state;
    } else if (expiryObservation) {
        stateLabel = '反弹接管观察';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'hard' && !isIncrease) {
        stateLabel = '指数信号硬失效';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'soft') {
        stateLabel = '指数动能转弱';
    } else if (!hasCriticalExit && lifecycleTransition.kind === 'soft-expired') {
        stateLabel = '指数动能失效';
    }

    let reason = '';
    if (freshFailure) {
        const riskChange = formatPositionChangeClause(previousPosition, position, '风险仓位');
        reason = waveRejection.eventType === 'fresh_entry_hard_break'
            ? `${waveEvidence}，指数新仓硬失效，${riskChange}`
            : (isFreshEntryRejectionFailure
                ? `${waveEvidence}，形成长上影并弱势收盘，判定指数新仓冲击压力失败，${riskChange}`
                : `${waveEvidence}，收盘虽收回但仍是贴近防守位的弱势阴线，${riskChange}`);
    } else if (!hasCriticalExit && position === 0 && meta?.inCooldown) {
        reason = '此前降低风险后的冷静期尚未结束，暂不恢复风险暴露';
    } else if (recovery) {
        reason = recovery.why;
    } else if (expiryObservation) {
        const momentumText = (waveExpiryHandoff.momentumSignals || []).join('、') || '短线动能继续改善';
        reason = `原指数动能积分仅因窗口到期由${waveExpiryHandoff.previousWindowScore}/${threshold}降至${scoreText}，但指数仍守住原买点防守位、重新站上${waveExpiryHandoff.shortMAPeriod}日线，且${momentumText}，当前保留${position}%${riskPositionLabel}等待接管`;
    } else if (!hasCriticalExit && lifecycleTransition.text) {
        reason = lifecycleTransition.text;
    } else if (hasPositionExit && getDecisionExitStateCode(decision) === EXIT_STATE.NONE && previousPosition > 0 && basePositionIsEmpty) {
        const scoreReason = scoreIsEmpty
            ? `此前指数动能已失效，积分降为 ${scoreText}`
            : `此前指数动能已不足，积分为 ${scoreText}，低于门槛 ${threshold}/${threshold}`;
        reason = `${scoreReason}，${riskPositionToZero}，暂不增加市场风险`;
    } else if (hasPositionExit && getDecisionExitStateCode(decision) === EXIT_STATE.NONE && previousPosition > 0) {
        // 风险评分已退出交易决策；若仍有无明确离场的归零，只能归因于结构/生命周期治理。
        const governanceText = decision?.waveContext?.mainEvent || decision?.positionDriver || '结构或生命周期防守';
        reason = `${getPlainDisplayText(governanceText)}，${riskPositionToZero}`;
    } else if (hasCriticalExit && strongExitSignals.length) {
        const exitText = [...strongExitSignals, ...otherExitSignals].map(formatExitSignal).join('、');
        const triggerText = meta?.repeatedStrongExit ? '今日指数再次触发强离场' : '今日指数触发强离场';
        reason = `${triggerText}：${exitText}；此前动能依据失效，先降低风险暴露`;
    } else if (hasCriticalExit) {
        const exitReason = directExitSignals.length
            ? `指数${directExitSignals.map(formatExitSignal).join('、')}，当前按${exitLevel}处理`
            : (decision?.exit?.detail || `当前指数按${exitLevel}处理`);
        reason = `${exitReason}，${position === 0 ? riskPositionToZero : '当前优先处理市场风险'}`;
    } else if (marketGate) {
        reason = `${causeText}，原本支持${previousPosition === 0 ? '开仓' : '提高风险仓位'}`;
    } else if (isReduce) {
        const reduceCause = directExitSignals.length
            ? `指数${directExitSignals.map(formatExitSignal).join('、')}，当前按${exitLevel}处理`
            : (decision?.exit?.detail || '指数短线风险升高');
        const reduceAction = position === 0 ? `当前风险仓位从${previousPosition}%降至 0%，保持低风险暴露` : `当前风险仓位从${previousPosition}%降至${position}%`;
        reason = `${reduceCause}，${reduceAction}`;
    } else if (position === 0) {
        reason = `指数动能积分当前为${meta?.windowScore ?? 0}分，${scoreBelowThreshold ? `未达常规门槛${threshold}分` : '但积分本身不等于提高风险的资格'}，本日没有获准提高风险仓位`;
    } else if (isEntry) {
        reason = scoreBelowThreshold && getSignalStateCode(meta) === SIGNAL_STATE.WATCH
            ? `${causeText}，指数动能积分为${scoreText}，本次按低风险观察条件由0%提高至${position}%`
            : `${causeText}使指数动能积分达到 ${scoreText}，支持风险仓位由0%提高至${position}%`;
    } else if (isIncrease && getSignalStateCode(meta) === SIGNAL_STATE.HOLD) {
        reason = `指数重新站回20日线，趋势抱单状态接管此前低风险观察，风险仓位由${previousPosition}%提高至${position}%`;
    } else if (isIncrease) {
        reason = `${causeText}使指数动能积分达到 ${scoreText}，支持风险仓位由${previousPosition}%提高至${position}%`;
    } else if (position <= 30) {
        reason = scoreReady
            ? `${causeText}使指数动能积分维持在 ${scoreText}，当前保持${position}%${riskPositionLabel}观察`
            : `指数动能积分为 ${scoreText}，当前保持${position}%${riskPositionLabel}观察`;
    } else {
        reason = scoreReady
            ? `${causeText}，继续支持当前风险仓位`
            : `指数动能积分为 ${scoreText}，当前维持${position}%风险仓位观察`;
    }

    const positionDetails = getStockPositionChangeDetails(meta, decision, signalCause, previousPosition, position, 'index');
    const why = getPlainDisplayText(reason)
        .replace(/买入积分/g, '指数动能积分')
        .replace(/买入信号/g, '指数动能信号');
    const indexPositionNote = recovery ? { code:'index-recovery', ...recovery.positionNote } : expiryObservation
        ? { code: 'index-expiry-handoff', ...positionResultCopy('本次仅', `保留${position}%风险观察仓`, '，不恢复到期积分或扩大风险暴露') }
        : (freshFailure
            ? { code: 'index-fresh-entry-failure',
                ...positionResultCopy('本次按新仓防守上限执行，', `最终采用${position}%风险仓位`, '，不扩大风险暴露') }
            : marketGate ? { code: 'index-market-limit', ...getIndexMarketLimitCopy(marketGate, position, previousPosition) } : null);
    const positionWhy = indexPositionNote
        ? indexPositionNote.text
        : getPlainDisplayText(positionDetails.positionExplanation)
            .replace(/买入积分/g, '指数动能积分')
            .replace(/买入信号/g, '指数动能信号')
            .replace(/试探仓/g, '低风险仓位');
    const positionWhyCode = indexPositionNote ? indexPositionNote.code : 'position-path';
    const nextFocus = freshFailure ? getIndexUnlockFocus(waveRejection, position) : recovery ? recovery.nextFocus : expiryObservation
        ? `下一交易日需确认趋势仍支持当前风险仓位，或出现新的有效指数动能信号。若到期仍未满足上述条件，或跌破原买点防守位${formatPriceLevel(Number(waveExpiryHandoff.entryLow))}、出现离场信号，风险仓位降至0%。`
        : getPlainDisplayText(getIndexNextFocus(meta, decision, position, hasWarning, marketGate));

    return {
        state: stateLabel,
        action: getConclusionAction(facts, 'index'),
        positionFacts: facts,
        positionText: `${position}%`,
        why,
        positionWhy,
        positionActionText: indexPositionNote ? indexPositionNote.actionText : positionDetails.finalChangeText,
        positionWhyCode,
        nextFocus,
        reason: why,
        positionExplanation: positionWhy,
        invalidCondition: nextFocus
    };
}

function getNoviceDecisionSummary(meta, decision, mode = 'stock', selectedBar = null) {
    const summary = mode === 'index'
        ? getIndexDecisionSummary(meta, decision)
        : getStockDecisionSummary(meta, decision);
    const hasBuyQuality = summary.positionFacts.kind === 'entry' && decision?.bsMark === 'B' && ['trial', 'strong'].includes(decision?.bQuality);
    const reasons = hasBuyQuality ? (decision.bQualityReasons || []).filter(Boolean).slice(0, 2) : [];
    let why = getPlainDisplayText(reasons.length ? reasons.join('；') : summary.why);
    let positionWhy = getPlainDisplayText(summary.positionWhy);
    let nextFocus = getPlainDisplayText(summary.nextFocus);
    let stateText = getPlainDisplayText(hasBuyQuality ? (decision.bQuality === 'trial' ? '试用确认买点' : '强确认买点') : summary.state);
    let action = getPlainDisplayText(summary.action);
    // 以所选K线为准，不让最新报价的临时状态污染历史，也不改写历史事件的日期或价格。
    const provisional = selectedBar?._isLive || selectedBar?._isCachedLive;
    if (provisional) {
        const source = selectedBar._isCachedLive ? '缓存暂报' : '盘中暂报';
        stateText = `${source} · 待收盘确认`;
        action = `暂估：${action}`;
        why = `若以${source}作为本日收盘数据：${why}`;
        positionWhy = `按暂报试算：${positionWhy}`;
        nextFocus = `先等本日确认日线；若收盘判断不变：${nextFocus}`;
        if (summary.eventCode === 'ma20-pullback-extension-confirmed') {
            const o = decision.waveMA20PullbackObservation;
            const ma = Number.isFinite(o.shortMovingAveragePeriod) ? `${o.shortMovingAveragePeriod}日均线` : '短期均线';
            const evidence = o.shortRepairApplied ? `价格较前一日走高并站回${ma}` : o.recoveredMovingAverage ? '价格站回20日均线' : '出现新的有效回踩';
            stateText = '补充观察待收盘确认';
            why = `按${source}，${evidence}，暂时满足修复条件`;
            if (summary.positionWhyCode === summary.eventCode) positionWhy = `原${summary.positionText}观察仓暂不变，不是新买点`;
            nextFocus = '等本日收盘确认：修复和防守条件仍成立才可续持；未通过则不再延长补充观察。';
        }
    }
    // 所有可见分支共用同一翻译出口，波段说明和买点质量说明也不例外。
    return {
        ...summary,
        state: stateText, action,
        why, positionWhy, nextFocus,
        positionActionText: !provisional && summary.positionFacts.hasChange ? summary.positionActionText : '',
        reason: why,
        positionExplanation: positionWhy,
        invalidCondition: nextFocus
    };
}
