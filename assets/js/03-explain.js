// [3B] 决策解释与展示文案 (Decision Explain & Display Text)

// 失效记录保留历史事实；展示当前约束时以本轮持仓记录为准。
function getB11LocalDefenseDisplayContext(decision) {
    const guard = decision?.waveContext?.lifecycle?.localDefenseGuard;
    if (guard) return guard.active ? guard : null;
    if (decision?.waveContext?.inScope && decision.position <= 0) return null;
    return decision?.b11StructureDefense?.localBreak ? decision.b11StructureDefense : null;
}

// 只翻译本次实际距离检查，不再把局部失效位误称为冻结结构硬防守位。
function getWaveEntryDefenseRejectionText(defense) {
    const level = Number(defense?.entryDefense ?? NaN);
    const distance = Number(defense?.distanceRatio ?? NaN);
    const maximum = Number(defense?.maximumDistanceRatio ?? NaN);
    if (![level, distance, maximum].every(Number.isFinite) || level <= 0) {
        return '本次建仓防守价或距离数据不足，暂不建仓';
    }
    const label = defense.entryDefenseSource === 'local-signal' ? '局部防守位' : '结构防守位';
    if (distance < 0) return `参考建仓价已低于本次${label}${formatPriceLevel(level)}，否决交易`;
    return `本次${label}${formatPriceLevel(level)}与参考建仓价的距离为${(distance * 100).toFixed(2)}%，超过本次${(maximum * 100).toFixed(2)}%上限，否决交易`;
}

function getWatchPositionForStrategy(strategy, meta) {
    const watchPosition = Number(strategy?.watchPosition || 0);
    if (watchPosition <= 0) return 0;
    const allowedSignals = strategy?.watchPositionSignals;
    if (!Array.isArray(allowedSignals) || allowedSignals.length === 0) return watchPosition;
    const hasAllowedSignal = (meta?.windowSignals || []).some(item => allowedSignals.includes(item.signal));
    return hasAllowedSignal ? watchPosition : 0;
}

function getReadyPositionForStrategy(strategy, meta, fallback) {
    const map = strategy?.signalPositions;
    if (map && typeof map === 'object') {
        let best = 0;
        for (const item of (meta?.windowSignals || [])) {
            if (strategy?.buySignals?.includes(item.signal) && Number.isFinite(Number(map[item.signal]))) best = Math.max(best, Number(map[item.signal]));
        }
        if (best > 0) return best;
    }
    const configured = Number(strategy?.readyPosition || 0);
    return configured > 0 ? configured : fallback;
}

function getBasePosition(idx, full, ind, meta) {
    if (getSignalStateCode(meta) === SIGNAL_STATE.READY) return quantizePosition(getReadyPositionForStrategy(STRATEGY, meta, 80));
    if (getSignalStateCode(meta) === SIGNAL_STATE.CAUTIOUS) return quantizePosition(Number(STRATEGY.cautiousPosition || 0) || 50);
    if (getSignalStateCode(meta) === SIGNAL_STATE.WATCH) return quantizePosition(getWatchPositionForStrategy(STRATEGY, meta));
    if (getSignalStateCode(meta) === SIGNAL_STATE.HOLD) {
        const holdPosition = Number(STRATEGY.holdPosition || 0);
        if (holdPosition > 0) return quantizePosition(holdPosition);
        return 50;
    }
    return 0;
}

function getATR(data, idx, n=14) {
    if(!data || idx < 1 || !data[idx]) return 0;
    const start = Math.max(1, idx - n + 1); let sum = 0, count = 0;
    for(let i = start; i <= idx; i++) {
        const prevClose = data[i-1]?.close || data[i].close;
        sum += Math.max(data[i].high - data[i].low, Math.abs(data[i].high - prevClose), Math.abs(data[i].low - prevClose)); count++;
    }
    return count ? sum / count : 0;
}

// 确认历史价格变更由 setRawData 归一化为新数组；相同输入保留原数组。
// 按数组复用内容指纹，避免逐根决策都重新扫描三份宽基历史；WeakMap 不延长旧历史的驻留。
const marketSeriesSignatureCache = new WeakMap();
function getMarketSeriesSignature(data) {
    if (!data?.length) return '';
    const last = data[data.length - 1];
    const cached = marketSeriesSignatureCache.get(data);
    if (cached && cached.length === data.length && cached.lastDate === last?.date && cached.lastClose === last?.close) return cached.signature;
    const content = data.map(row => `${row?.date || ''}:${row?.close}`).join('|');
    const signature = `${data.length}_${last?.date || ''}_${last?.close}_${hashString32(content)}`;
    marketSeriesSignatureCache.set(data, { length: data.length, lastDate: last?.date, lastClose: last?.close, signature });
    return signature;
}

const marketContextKeyMemo = { seriesKey: '', key: '' };
function getMarketContextKey() {
    if (typeof CORE_MARKET_INDEX_IDS === 'undefined' || !CORE_MARKET_INDEX_IDS.some(id => state.rawData?.[id]?.length)) return '';
    // 只取参与计票的确认历史；观察指数、实时 quote 与 overlay 不进入核心宽基依赖。
    const seriesKey = CORE_MARKET_INDEX_IDS.map(id => `${id}:${getMarketSeriesSignature(state.rawData?.[id]) || 'missing'}`).join('|');
    const memo = state.isolatedIndexCaches?.marketKey || marketContextKeyMemo;
    if (memo.seriesKey !== seriesKey) {
        memo.seriesKey = seriesKey;
        // 每根决策只保存共享的短指纹，不复制三份历史签名。
        memo.key = `core_${hashString32(seriesKey)}`;
    }
    return memo.key;
}

function ensureIndexIndicators(id) {
    const data = state.rawData[id]; 
    if (!data || data.length < 60) return null;
    const cacheKey = `daily_${getMarketSeriesSignature(data)}`;
    const cache = state.isolatedIndexCaches?.marketIndicators || indexIndicators;
    if (!cache[id] || cache[id].key !== cacheKey) cache[id] = { key: cacheKey, ma20: Calcs.ma(data, 20), ma60: Calcs.ma(data, 60) };
    return cache[id];
}

function getIndexTrend(id, date) {
    const data = state.rawData[id];
    if(!data || data.length < 60) return null;
    const idx = findDateIndex(data, date, id); if(idx < 60 || !data[idx]) return null;
    const inds = ensureIndexIndicators(id); if (!inds) return null;
    const ma20Now = inds.ma20[idx], ma60Now = inds.ma60[idx], ma20Prev = inds.ma20[Math.max(0, idx - 5)] || ma20Now;
    const close = data[idx].close; let stateLabel = '震荡', score = 0;
    if(close > ma20Now && ma20Now > ma60Now && ma20Now >= ma20Prev) { stateLabel = '多头'; score = 1; } 
    else if (close < ma20Now && ma20Now < ma60Now) { stateLabel = '空头'; score = -1; }
    return { id, name: getIndexConfig(id)?.name || id, state: stateLabel, score };
}

function getMarketContext(date) {
    const trends = CORE_MARKET_INDEX_IDS.map(id => getIndexTrend(id, date)).filter(Boolean);
    if(!trends.length) return { label:'环境未知', cls:'neutral', increaseCaps:{ ordinary:0, independent:0 }, reason:'核心宽基数据不足，指数暂停增加风险', trends:[] };
    if(trends.length < CORE_MARKET_INDEX_IDS.length) return { label:'环境待确认', cls:'neutral', increaseCaps:{ ordinary:0, independent:0 }, reason:'三项核心宽基尚未补齐，指数暂停增加风险', trends };

    const bull = trends.filter(t => t.score > 0), bear = trends.filter(t => t.score < 0);

    let label, cls, increaseCaps = null, reason;
    if (bull.length >= 2) { label = '核心宽基偏强'; cls = 'bull'; reason = '三项核心宽基多数走强，指数新增风险不受限'; }
    else if (bear.length >= 2) {
        label = '核心宽基偏弱';
        cls = 'bear';
        increaseCaps = { ordinary:30, independent:50 };
        reason = `三项核心宽基多数空头；指数普通机会新增风险上限 ${increaseCaps.ordinary}%`;
    }
    else { label = '核心宽基分化'; cls = 'neutral'; reason = '三项核心宽基未形成多数空头，不额外限制指数新增风险'; }
    return { label, cls, increaseCaps, reason, trends };
}

function getRiskContext(idx, full, ind) {
    if (!full || !full[idx]) return { score: 100, level: '未知', coef: 1, flags: [], atrPct: 0, distMA20: 0, drawdown: 0, support: 0, pressure: 0, watch: 0, stop: 0, ma60: null };
    const item = full[idx], close = item.close, atr = getATR(full, idx), atrPct = close ? atr / close : 0;
    const ma20 = ind.ma?.[20]?.[idx], ma60 = ind.ma?.[60]?.[idx], recent = full.slice(Math.max(0, idx - 19), idx + 1);
    const high20 = recent.length ? Math.max(...recent.map(d => d.high)) : close, low20 = recent.length ? Math.min(...recent.map(d => d.low)) : close;
    const drawdown = high20 ? (high20 - close) / high20 : 0, distMA20 = ma20 ? (close - ma20) / ma20 : 0;
    
    let score = 100; const flags = [];
    if(atrPct > 0.06) { score -= 25; flags.push('波动过高'); } else if(atrPct > 0.04) { score -= 15; flags.push('波动偏高'); } else if(atrPct > 0.025) score -= 8;
    if(distMA20 > 0.12) { score -= 20; flags.push('偏离MA20过远'); } else if(distMA20 > 0.08) { score -= 10; flags.push('短线偏热'); }
    if(distMA20 < -0.05) { score -= 18; flags.push('跌破MA20较深'); }
    if(drawdown > 0.12) { score -= 20; flags.push('回撤较深'); } else if(drawdown > 0.07) score -= 10;
    
    const level = score >= 80 ? '低波动/偏离' : score >= 60 ? '中等波动/偏离' : score >= 40 ? '高偏离风险' : '极端波动风险';
    const coef = score >= 80 ? 1 : score >= 60 ? 0.75 : score >= 40 ? 0.5 : 0.25;
    return { score: Math.max(0, Math.round(score)), level, coef, flags, atrPct, distMA20, drawdown, support: low20, pressure: high20, watch: ma20 || close, stop: Math.min(Math.max(low20, close - atr * 2), close), ma60: ma60 || null };
}

function getRiskAdjustmentDetails(risk = {}) {
    const flags = Array.isArray(risk.flags) ? risk.flags : [];
    const details = [];
    const drawdown = Number(risk.drawdown);
    const atrPct = Number(risk.atrPct);
    const distMA20 = Number(risk.distMA20);
    const hasHeatFlag = flags.includes('短线偏热') || flags.includes('偏离MA20过远');
    if (hasHeatFlag && Number.isFinite(distMA20)) details.push(`收盘价高于MA20 ${(distMA20 * 100).toFixed(1)}%`);
    if (flags.includes('跌破MA20较深') && Number.isFinite(distMA20)) details.push(`收盘价低于MA20 ${(Math.abs(distMA20) * 100).toFixed(1)}%`);
    if ((flags.includes('回撤较深') || drawdown > 0.07) && Number.isFinite(drawdown)) details.push(`近20日高点回撤 ${(drawdown * 100).toFixed(1)}%`);
    if ((flags.includes('波动偏高') || flags.includes('波动过高') || atrPct > 0.025) && Number.isFinite(atrPct)) details.push(`14日波动 ${(atrPct * 100).toFixed(1)}%`);
    flags.forEach(flag => {
        if (!['短线偏热', '偏离MA20过远', '跌破MA20较深', '回撤较深', '波动偏高', '波动过高'].includes(flag)) details.push(flag);
    });
    if (hasHeatFlag && !Number.isFinite(distMA20)) details.push(flags.includes('偏离MA20过远') ? '偏离MA20过远' : '短线偏热');
    if (flags.includes('跌破MA20较深') && !Number.isFinite(distMA20)) details.push('跌破MA20较深');
    if (flags.includes('回撤较深') && !Number.isFinite(drawdown)) details.push('回撤较深');
    if ((flags.includes('波动偏高') || flags.includes('波动过高')) && !Number.isFinite(atrPct)) details.push(flags.includes('波动过高') ? '波动过高' : '波动偏高');
    return details;
}

function hasShortTermHeatRisk(meta, risk) {
    const flags = risk?.flags || [];
    return flags.includes('短线偏热')
        || flags.includes('偏离MA20过远')
        || (meta?.warningSignals || []).includes('W1');
}

function getExitSeverity(meta, idx, full, ind, waveContext = null) {
    const exit = evaluateExitSeverity(meta, idx, full, ind, waveContext);
    return exit;
}

function evaluateExitSeverity(meta, idx, full, ind, waveContext = null) {
    const exits = meta.exitSignals || [], raw = Object.keys(meta.allSignals || {});
    if (hasSignalStateFlag(meta, 'unconditional')) return createExitState(EXIT_STATE.HARD, '触发高危清仓信号');
    const strongExitSet = getStrongExitSignals(STRATEGY);
    const strongExitSignals = exits.filter(s => strongExitSet.has(s));
    if (strongExitSignals.length) return createExitState(EXIT_STATE.STRONG, `触发核心破位防守：${strongExitSignals.map(s => getUserSignalText(s)).join('+')}`);
    const governedWaveStock = waveContext?.inScope && state.strategy === '波段抄底型' && state.mode === 'stock' && state.period === 'daily';
    if (governedWaveStock && raw.includes('L4')) {
        if (exits.includes('L5') || (meta.warningSignals || []).includes('L9')) {
            return createExitState(EXIT_STATE.STRONG, `触发核心破位防守：${getUserSignalText('L4')}`);
        }
        return createExitState(EXIT_STATE.REDUCE, '放量跌破20日线，降低仓位防守观察');
    }
    // L7/L8 从不出现在任何策略的 exitSignals 配置里，此处只列可达的普通离场信号。
    if (exits.some(s => ['L1', 'L2', 'L3', 'L5', 'L6'].includes(s)) || (meta.warningSignals || []).length) return createExitState(EXIT_STATE.REDUCE, '短线动能转弱或过热，适合降低仓位等待结构确认');
    if (meta.windowSignals && full[idx]?.close < ind.ma?.[5]?.[idx]) {
        // 近两日防守读取实际事件，不让窗口内较早的同类离场信号遮住新事件。
        const hasRecentExit = governedWaveStock
            ? [idx - 1, idx - 2].some(day => (full[day]?._signals || []).some(signal =>
                signal.startsWith('L') && STRATEGY.exitSignals?.includes(signal)
                && !isWaveL10TrendHandoffSignal(full, day, signal, STRATEGY)
                && !isWaveMA20TrendDefenseSignal(full, day, signal, STRATEGY)))
            : meta.windowSignals.some(w => w.signal.startsWith('L') && (idx - w.day) >= 1 && (idx - w.day) <= 2);
        if (hasRecentExit) return createExitState(EXIT_STATE.DEFENSIVE, '近期高位释放过防守信号，尚未重获短期均线支撑');
    }
    return createExitState(EXIT_STATE.NONE, '暂未看到需要立即防守的核心离场信号');
}

function getExitSignalEvidence(meta, decision) {
    const direct = meta.exitSignals || [];
    const windowExits = (meta.windowSignals || []).filter(w => w.signal.startsWith('L')).slice(-4).map(w => w.signal);
    const logicMap = {
        L1: '跌破短期趋势线',
        L2: '短中期均线死叉',
        L3: 'MACD 死叉',
        L4: '跌破 20 日线',
        L5: '阴包阳',
        L6: '连阳后首阴',
        L7: 'RSI 超买回落',
        L8: '布林上轨受阻',
        L9: '高点回撤破位',
        L10: 'MACD 顶背离'
    };
    const directDesc = direct.length ? direct.map(s => `${s} ${logicMap[s] || getUserSignalText(s)}`).join(' / ') : '无直接离场信号';
    const windowDesc = windowExits.length ? windowExits.map(s => `${s} ${logicMap[s] || getUserSignalText(s)}`).join(' / ') : '近窗内无额外离场形态';
    const exitText = decision?.exit?.detail || '暂无明确离场依据';
    return { direct, window: windowExits, directDesc, windowDesc, exitText };
}

function getPositionDriverText(meta, market, risk, exit, base, position, prevPos, positionCap = null, marketGate = null, riskCapOverride = null) {
    if (getExitStateCode(exit) === EXIT_STATE.HARD || getExitStateCode(exit) === EXIT_STATE.STRONG) {
        return `触发${exit.level}，${meta.exitSignals?.length ? `技术离场 ${meta.exitSignals.join(' / ')}` : '按防守规则直接处理'}。`;
    }
    if (meta.inCooldown) {
        return `${getCooldownProgress(meta).label}，先观察再说。`;
    }
    if (base <= 0) {
        return '基础仓位为 0%，当前不满足开仓条件。';
    }

    const pieces = [`基础 ${base}%`];
    if (positionCap?.reason) pieces.push(positionCap.reason);
    if (marketGate?.detail) pieces.push(marketGate.detail);
    pieces.push(position === prevPos ? `维持 ${position}%` : `调整至 ${position}%`);
    if (position === 0 && prevPos > 0) pieces.push(`较前次收至 0%`);
    return pieces.join('，') + '。';
}

function getDecisionPricePrecision() {
    if (typeof getSecurityPricePrecision !== 'function') return 2;
    const active = state.mode === 'stock' ? (state.stockId || state.id) : state.id;
    return getSecurityPricePrecision(active);
}

function formatPriceLevel(value) {
    return Number.isFinite(value) ? Number(value).toFixed(getDecisionPricePrecision()) : '--';
}

function formatRatioPercent(value, digits = 1) {
    const number = Number(value);
    return Number.isFinite(number) ? `${(Math.abs(number) * 100).toFixed(digits)}%` : '--';
}

function getWavePressureSourceText(waveRejection, describeHigh = false) {
    const sources = Array.isArray(waveRejection?.pressureSources) ? waveRejection.pressureSources : [];
    const texts = [];
    const describe = (label, level) => {
        if (!describeHigh) return label;
        const high = waveRejection.triggerHigh, low = waveRejection.triggerLow;
        if (!Number.isFinite(high) || high <= 0) return `对应压力为${label}`;
        if (high < level) return `接近${label}`;
        if (high === level || (Number.isFinite(low) && low <= level)) return `触及${label}`;
        return `位于${label}上方`;
    };
    const invalidationGroups = new Map();
    for (const source of sources) {
        const level = Number(source?.level);
        if (!Number.isFinite(level) || level <= 0) continue;
        if (source?.type === 'signal_invalidation') {
            const key = level.toFixed(4);
            if (!invalidationGroups.has(key)) invalidationGroups.set(key, { level, signals: [] });
            if (source.signal) invalidationGroups.get(key).signals.push(getUserSignalText(source.signal));
            continue;
        }
        if (source?.type === 'ma' && Number.isFinite(Number(source.period))) {
            texts.push(describe(`MA${Number(source.period)} ${formatPriceLevel(level)}`, level));
        } else if (source?.type === 'pivot') {
            texts.push(describe(`${source.date ? `${source.date}的` : '近期'}结构高点${formatPriceLevel(level)}`, level));
        } else if (source?.type === 'signal_low') {
            texts.push(describe(`${source.date ? `${source.date}的` : ''}买入日低点${formatPriceLevel(level)}`, level));
        } else if (source?.type === 'recent_high') {
            texts.push(describe(`近期高点${formatPriceLevel(level)}`, level));
        }
    }
    for (const group of invalidationGroups.values()) {
        const names = [...new Set(group.signals)].slice(0, 2);
        const nameText = names.length ? `${names.join('、')}${group.signals.length > names.length ? '等' : ''}` : '买入信号';
        texts.push(describe(`${nameText}失效位${formatPriceLevel(group.level)}`, group.level));
    }
    return [...new Set(texts)].slice(0, 2).join(describeHigh ? '，' : '、') || (describeHigh ? '处于压力区附近' : '对应压力位');
}

function getWaveEventEvidenceText(waveRejection) {
    const eventDate = waveRejection?.triggerDate || '当日';
    const ma5Exit = waveRejection?.ma5ProfitExit;
    if (ma5Exit) {
        const priorProfitText = Number.isFinite(Number(ma5Exit.recentCloseProfit))
            ? `本轮收盘浮盈曾达${formatRatioPercent(ma5Exit.recentCloseProfit)}`
            : '本轮持仓已达止盈浮盈门槛';
        return `${priorProfitText}，${eventDate}收盘${formatPriceLevel(waveRejection.triggerClose)}有效跌破5日线${formatPriceLevel(ma5Exit.ma5)}及前一日支撑${formatPriceLevel(ma5Exit.support)}`;
    }
    const entryDate = waveRejection?.entryDate || '';
    const entryCloseLabel = entryDate ? `${entryDate}买入收盘` : '买入日收盘';
    const entryLowLabel = entryDate ? `${entryDate}买入日最低价` : '买入日最低价';
    const highText = formatPriceLevel(Number(waveRejection?.triggerHigh));
    const lowText = formatPriceLevel(Number(waveRejection?.triggerLow));
    const closeText = formatPriceLevel(Number(waveRejection?.triggerClose));
    const entryCloseText = formatPriceLevel(Number(waveRejection?.entryClose));
    const entryLowText = formatPriceLevel(Number(waveRejection?.entrySignalLow));
    const pressureText = getWavePressureSourceText(waveRejection, waveRejection?.eventType !== 'signal_hard_invalidation');
    const upperShadowText = formatRatioPercent(waveRejection?.upperShadowRangeRatio);
    const entryChange = Number(waveRejection?.profitRatio);
    const entryChangeText = Number.isFinite(entryChange)
        ? `较${entryCloseLabel}${entryCloseText}${entryChange >= 0 ? '上涨' : '下跌'}${formatRatioPercent(entryChange)}`
        : '';
    if (waveRejection?.status === 'entry_blocked' || waveRejection?.eventType === 'entry_day_pressure_rejection') {
        return `${eventDate}高点${highText}${pressureText}，收盘${closeText}仍在压力位下方，上影占全天振幅${upperShadowText}`;
    }
    if (['fresh_entry_failure', 'fresh_entry_ma20_hold', 'fresh_entry_pressure_hold'].includes(waveRejection?.eventType)) {
        const closeAtLowText = Number(waveRejection?.triggerClose) <= Number(waveRejection?.triggerLow) ? '并收在全天最低' : `，全天最低${lowText}`;
        const secondDayAttackText = Number(waveRejection?.entryAge) === 2
            ? (waveRejection?.pressureAttackType === 'new_source'
                ? '，第二个交易日首次进入新的压力区'
                : `，第二个交易日高点较前一日继续提高${formatRatioPercent(waveRejection?.secondDayHighAdvanceRatio)}`)
            : '';
        return `${eventDate}高点${highText}${pressureText}${secondDayAttackText}，随后回落至${closeText}${closeAtLowText}；${entryChangeText}，上影占全天振幅${upperShadowText}`;
    }
    if (waveRejection?.eventType === 'fresh_entry_hard_break') {
        return `${eventDate}收盘跌破${entryLowLabel}${entryLowText}（收盘${closeText}）${entryChangeText ? `，${entryChangeText}` : ''}`;
    }
    if (waveRejection?.eventType === 'fresh_entry_downside_failure') {
        const defenseGapText = formatRatioPercent(waveRejection?.downsideCloseGapRatio);
        const bodyText = formatRatioPercent(waveRejection?.downsideBearBodyRangeRatio);
        return `${eventDate}盘中最低${lowText}跌破${entryLowLabel}${entryLowText}，收盘${closeText}距该防守位仅${defenseGapText}，阴线实体占全天振幅${bodyText}`;
    }
    if (waveRejection?.eventType === 'signal_hard_invalidation') {
        return `${eventDate}收盘${closeText}跌破${pressureText}`;
    }
    if (waveRejection?.eventType === 'structure_hard_break') {
        const defenseName = waveRejection.defenseType === 'box-lower-edge' ? '箱体下沿防守位' : '冻结硬防守位';
        return `${eventDate}收盘${closeText}跌破${defenseName}${formatPriceLevel(Number(waveRejection?.hardDefense))}`;
    }
    const highPullback = Number(waveRejection?.triggerHigh) > 0
        ? Number(waveRejection.triggerClose) / Number(waveRejection.triggerHigh) - 1
        : NaN;
    const volumeText = Number.isFinite(Number(waveRejection?.volumeRatio))
        ? `，成交量为近5日均量${Number(waveRejection.volumeRatio).toFixed(1)}倍`
        : '';
    return `${eventDate}高点${highText}${pressureText}后回落至${closeText}，从日内高点回撤${formatRatioPercent(highPullback)}，上影占全天振幅${upperShadowText}${volumeText}`;
}

function getEffectiveWindowBuySignals(meta, strategy = STRATEGY) {
    const explicit = Array.isArray(meta?.windowScoreSignals) ? meta.windowScoreSignals : [];
    if (explicit.length) {
        return explicit
            .filter(item => item?.signal?.startsWith('B'))
            .map(item => ({ ...item, score: Number(item.score) || getSignalScore(item.signal, strategy) }))
            .sort((a, b) => (b.score - a.score) || ((a.dayOffset ?? Infinity) - (b.dayOffset ?? Infinity)));
    }

    const groupBest = new Map();
    for (const item of (meta?.windowSignals || [])) {
        const signal = item?.signal;
        if (!signal?.startsWith('B') || !strategy?.buySignals?.includes(signal)) continue;
        const score = getSignalScore(signal, strategy);
        const groupKey = getScoreGroupKey(strategy, signal);
        const existing = groupBest.get(groupKey);
        if (!existing || score > existing.score) groupBest.set(groupKey, { ...item, score, groupKey, dayOffset: item.dayOffset });
    }
    if (!groupBest.size) {
        for (const signal of (meta?.buySignals || [])) {
            const score = getSignalScore(signal, strategy);
            const groupKey = getScoreGroupKey(strategy, signal);
            const existing = groupBest.get(groupKey);
            if (!existing || score > existing.score) groupBest.set(groupKey, { signal, score, groupKey, dayOffset: 0 });
        }
    }
    return Array.from(groupBest.values()).sort((a, b) => (b.score - a.score) || ((a.dayOffset ?? Infinity) - (b.dayOffset ?? Infinity)));
}

function getSignalCauseSummary(meta, maxSignals = 2) {
    const items = getEffectiveWindowBuySignals(meta);
    const selected = items.slice(0, Math.max(1, maxSignals));
    const names = selected.map(item => getUserSignalText(item.signal));
    if (!names.length) return { items, selected, names, timing: '', text: '' };
    const currentDay = Number(meta?.currentDay);
    const todayNames = [];
    const historical = new Map();
    selected.forEach((item, index) => {
        const isToday = Number(item?.dayOffset) === 0 || (Number.isFinite(currentDay) && Number(item?.day) === currentDay);
        if (isToday) {
            todayNames.push(names[index]);
            return;
        }
        const date = item?.signalDate || (item?.dayDate || '此前');
        if (!historical.has(date)) historical.set(date, []);
        historical.get(date).push(names[index]);
    });
    const parts = [];
    if (todayNames.length) parts.push(`今日出现${todayNames.join('、')}`);
    historical.forEach((signalNames, date) => {
        parts.push(`${date}出现${signalNames.join('、')}，目前仍有效`);
    });
    const timing = todayNames.length && historical.size ? '今日与历史窗口' : (todayNames.length ? '今日' : '历史窗口');
    const extraText = items.length > selected.length ? '；另有其他有效信号' : '';
    return { items, selected, names, timing, text: `${parts.join('；')}${extraText}` };
}

function getPlainPositionLimitText(reason = '') {
    return String(reason || '')
        .replace(/W4缩量上涨背离/g, '上涨动能减弱')
        .replace(/W\d+/g, '')
        .replace(/个股处于中期下降趋势/g, '个股中期趋势偏弱')
        .replace(/个股尚未形成完整多头结构/g, '个股多头结构还未确认')
        .replace(/个股趋势数据不足/g, '个股趋势数据不足')
        .replace(/高仓位上限/g, '仓位上限')
        .replace(/^[，、；\s]+|[，、；\s]+$/g, '')
        .replace(/[，、；]\s*[，、；]/g, '，')
        .replace(/；+/g, '；')
        .trim();
}

function getPlainDisplayText(text = '') {
    return String(text || '')
        // 保留信号含义与“且/或”关系，不再通过删除编号来简化条件。
        .replace(/\b[BLW]\d+(?:[+/][BLW]\d+)+\b/g, group => `（${group.split(/([+/])/).map(part => part === '+' ? '与' : (part === '/' ? '或' : getUserSignalText(part))).join('')}）`)
        .replace(/\b[BLW]\d+\b/g, signal => getUserSignalText(signal))
        .replace(/\bMA(\d+)\b/g, '$1日均线')
        .replace(/(?:[，；]|且|并)?不(?:机械)?(?:画|生成)(?:新的|新)?[BS]\b/g, '')
        .replace(/(?:[，；]|且|并)?(?:画|生成)(?:新的|新)?[BS]\b/g, '')
        .replace(/局部重入保护|重入保护|局部保护期/g, '重新买入前的观察期')
        .replace(/(\d+)个独立计分组/g, '$1类不同信号')
        .replace(/趋势接管预警/g, '趋势仍在但需防守')
        .replace(/防守接管加仓/g, '回踩确认加仓')
        .replace(/反弹接管观察/g, '反弹延续观察')
        .replace(/等待接管/g, '等待新的持仓确认')
        .replace(/近窗/g, '最近几个交易日')
        .replace(/核心宽基偏弱下/g, '核心宽基偏弱时')
        .replace(/增仓门禁/g, '市场新增风险限制')
        .replace(/风险系数/g, '风险评估')
        .replace(/风险评分进入极端风险档/g, '当前风险已进入极端风险档')
        .replace(/风险评分/g, '风险状况')
        .replace(/\s+([，。；：])/g, '$1')
        .replace(/([，。；：])\s+/g, '$1')
        .replace(/[，、；]\s*[，、；]/g, '，')
        .replace(/出现\s+/g, '出现')
        .replace(/；+/g, '；')
        .replace(/[，；]([。！？])/g, '$1')
        .replace(/：\s*，/g, '：')
        .trim();
}

// 只在风险评估真正压低仓位时才输出一句解释；没有压低时返回空串，由调用方跳过，
// 避免在“为什么是 X%”里出现一条并未生效的风险限制描述。
function getPlainRiskAdjustmentText(risk = {}, basePosition, riskCoef, adjustedPosition, positionLabel = '基础仓位', riskCapOverride = null) {
    const base = Number(basePosition);
    const cap = Number.isFinite(riskCapOverride) ? riskCapOverride : getRiskPositionCap(risk);
    const details = getRiskAdjustmentDetails(risk);
    if (!Number.isFinite(base) || base <= cap) return '';
    const reasonText = details.length ? details.join('、') : '当前风险偏高';
    return cap > 0
        ? `因${reasonText}，${positionLabel}最高按${cap}%档执行`
        : `因${reasonText}，${positionLabel}归零防守`;
}

function getRiskCoefficientText(risk = {}) {
    const cap = getRiskPositionCap(risk);
    const score = Number(risk.score);
    const details = getRiskAdjustmentDetails(risk);
    const evidence = [...details];
    if (Number.isFinite(score)) evidence.push(`风险评分 ${score}/100`);
    if (!evidence.length && risk.level && risk.level !== '未知') evidence.push(risk.level);
    return `风险最高允许${cap}%${evidence.length ? `（${evidence.join('、')}）` : ''}`;
}

function isWaveHighProfitBlowoffExitDecision(decision, meta = null) {
    const blowoff = decision?.waveHighProfitBlowoffExit?.applied === true
        || !!decision?.waveRejectionProtection?.highProfitBlowoffExit;
    if (!blowoff) return false;
    if (hasSignalStateFlag(meta, 'unconditional')) return false;
    const strongSet = getStrongExitSignals(STRATEGY);
    return !(meta?.exitSignals || []).some(signal => strongSet.has(signal));
}

// 先读事件事实；只有缺少事件类型的旧记录才兼容已知的完整句式。
function getWaveStructureExitFact(decision) {
    const wave = decision?.waveContext, event = decision?.waveRejectionProtection;
    if (!wave?.inScope || !(decision.prevAdv > 0 && decision.position === 0)) return null;
    if (event?.eventType && event.eventType !== 'none') {
        if (event.status !== 'triggered' || event.eventType !== 'structure_hard_break') return null;
        const label = event.defenseType === 'box-lower-edge' ? '箱体下沿防守位'
            : event.defenseType === 'frozen-hard' ? '冻结硬防守位' : '结构防守位';
        return { label, price: Number.isFinite(event.hardDefense) && event.hardDefense > 0 ? formatPriceLevel(event.hardDefense) : '' };
    }
    const legacy = /^收盘跌破(冻结硬防守位|箱体下沿)(\d+(?:\.\d+)?)，(?:横盘)?结构失效归零$/.exec(wave.mainEvent || '');
    return legacy ? { label:legacy[1], price:legacy[2] } : null;
}

function getWaveEntryBlockText(decision) {
    const wave = decision?.waveContext;
    if (!wave?.inScope || decision.prevAdv !== 0 || decision.position !== 0) return '';
    const checks = wave.entryBlockers;
    if (checks) {
        const reasons = [];
        if (checks.qualification === 'uptrend-confirmation') {
            reasons.push(`回踩符合上涨入场条件，但个股上涨趋势只确认了 ${checks.confirmation.days}/${checks.confirmation.required} 个交易日`);
        } else if (checks.qualification === 'entry-evidence') {
            reasons.push(`入场证据不足：未满足${wave.regimeLabel || '当前'}环境的首次建仓条件`);
        }
        if (checks.defense) reasons.push(getWaveEntryDefenseRejectionText(checks.defense));
        if (reasons.length) return reasons.join('；');
    }
    const reasons = { 'unknown-regime':'环境数据未知', 'entry-qualification':'未满足首次建仓资格', 'defense-distance':'首次建仓防守距离未通过检查' };
    if (Object.hasOwn(wave, 'blockReason')) return Object.hasOwn(reasons, wave.blockReason) ? wave.mainEvent || reasons[wave.blockReason] : '';
    return /^(?:首次建仓资格不足|(?:上涨|横盘|下跌|过渡)环境未满足首次建仓资格|环境数据未知，暂不建立新仓)$/.test(wave.mainEvent || '') ? wave.mainEvent : '';
}

// 空仓等待的是本次未通过的建仓检查，不是持仓后的加仓目标。
function getWaveEntryRetryCondition(wave) {
    const checks = wave.entryBlockers;
    if (checks?.qualification) {
        const entry = checks.qualification === 'uptrend-confirmation'
            ? '等个股上涨趋势确认，届时仍须有新的有效回踩'
            : wave.regime === 'up'
                ? '等新的有效回踩，并通过上涨环境的首次建仓检查'
                : '等出现符合当前环境的有效入场信号，并通过首次建仓检查';
        return checks.defense ? `${entry}，且参考建仓价与防守位的距离通过检查` : entry;
    }
    if (wave.blockReason === 'defense-distance') return '等有效买点满足建仓条件，且参考建仓价不低于防守位、两者距离不超过本次上限';
    if (wave.blockReason === 'unknown-regime') return '等环境数据齐备，并重新通过首次建仓检查';
    if (wave.regime === 'down') return '等出现符合当前环境的首次建仓信号';
    return wave.nextCondition || '等待当前环境完成确认';
}

function getStockPositionChangeDetails(meta, decision, signalCause, previousPosition, position, mode = 'stock') {
    const isIndex = mode === 'index';
    const scoreName = isIndex ? '指数动能积分' : '买入积分';
    const signalName = isIndex ? '指数动能信号' : '买入信号';
    const basePositionLabel = isIndex ? '基础风险仓位' : '基础仓位';
    const currentPositionLabel = isIndex ? '风险仓位' : '仓位';
    const scoreText = `${meta?.windowScore ?? 0}/${STRATEGY?.buyThreshold ?? '-'}`;
    const causeText = signalCause?.text || `当前有效${signalName}`;
    const basePosition = Number(decision?.basePosition);
    const exitLevel = decision?.exit?.level || '无明确离场';
    const directExitSignals = meta?.exitSignals || [];
    const warningSignals = meta?.warningSignals || [];
    const exitNames = directExitSignals.map(getUserSignalText);
    const warningNames = warningSignals.map(getUserSignalText);
    const isEntry = previousPosition === 0 && position > 0;
    const isIncrease = position > previousPosition;
    const isReduce = previousPosition > 0 && position > 0 && position < previousPosition;
    const isExit = previousPosition > 0 && position === 0;
    const waveStructureExit = !isIndex && getWaveStructureExitFact(decision);
    const path = [];
    let hasLimiter = false;

    if (Number.isFinite(basePosition)) {
        if (basePosition <= 0) {
            path.push(isIndex ? '当前指数动能不足，基础风险仓位为0%' : '当前没有满足开仓条件，基础仓位为0%');
        } else {
            path.push(`信号对应的${basePositionLabel}为${basePosition}%`);
        }
    } else if (signalCause?.text) {
        path.push(`${basePositionLabel}由${signalCause.text}计算`);
    } else if (position > 0) {
        path.push(`当前没有新增${signalName}，${basePositionLabel}沿用现有持仓判断`);
    } else {
        path.push(isIndex ? '当前指数动能不足，基础风险仓位按0%处理' : '当前没有有效买入信号，基础仓位按0%处理');
    }

    const referenceTarget = Number.isFinite(basePosition) ? basePosition : Math.max(previousPosition, position);
    const isHighProfitBlowoffExit = !isIndex && isWaveHighProfitBlowoffExitDecision(decision, meta);
    const isCriticalExit = !isHighProfitBlowoffExit && position === 0 && ([EXIT_STATE.HARD, EXIT_STATE.STRONG].includes(getDecisionExitStateCode(decision))
        || hasDecisionActionFlag(decision, 'hard-or-avoid'));
    if (isHighProfitBlowoffExit) {
        hasLimiter = true;
        path.length = 0;
        path.push(`高浮盈放量冲高回落止盈规则优先锁定利润，${currentPositionLabel}直接归零`);
    } else if (isCriticalExit) {
        hasLimiter = true;
        path.length = 0;
        const scoreCleared = [EXIT_STATE.HARD, EXIT_STATE.STRONG].includes(getDecisionExitStateCode(decision))
            || directExitSignals.some(signal => getStrongExitSignals(STRATEGY).has(signal));
        path.push(`强离场规则要求${currentPositionLabel}归零，优先于原基础档位${scoreCleared ? `；${scoreName}清零至0/${STRATEGY?.buyThreshold ?? '-'}` : ''}`);
    } else if (meta?.inCooldown) {
        hasLimiter = true;
        path.length = 0;
        path.push(`冷静期要求${currentPositionLabel}保持0%，尚不能恢复仓位`);
    } else {
        const b11Defense = decision?.b11StructureDefense;
        if (!isIndex && state.mode === 'stock' && state.strategy === '波段抄底型' && getB11LocalDefenseDisplayContext(decision)) {
            hasLimiter = true;
            path.push('局部回踩失守但结构位未破，暂停加仓，保留当前试探仓');
        }
        if (decision?.softSignalGrace?.applied) {
            hasLimiter = true;
            path.push(`短线动能转弱但仍在观察期，先保留当前${currentPositionLabel}观察${decision.softSignalGrace.days}个交易日`);
        }
        const isDefensiveCap = ['减仓观察', '延续防守'].includes(exitLevel);
        if ((isDefensiveCap || warningNames.length) && referenceTarget > 30 && position === 30) {
            hasLimiter = true;
            path.push(`${currentPositionLabel}防守上限为30%，低于基础档位`);
        }
        const cap = decision?.positionCap;
        if (!isIndex && cap?.reason && Number.isFinite(cap.limit) && cap.limit < referenceTarget && position === cap.limit) {
            hasLimiter = true;
            path.push(getPlainPositionLimitText(cap.reason));
        }
    }

    const finalChangeText = isIndex
        ? (previousPosition === 0
            ? (position === 0 ? '最终风险仓位保持0%' : `最终风险仓位由0%提高至${position}%`)
            : (position === previousPosition ? `最终风险仓位维持${position}%`
                : `最终风险仓位由${previousPosition}%${position > previousPosition ? '提高至' : '降至'}${position}%`))
        : (previousPosition === 0
            ? (position === 0 ? '最终保持0%空仓' : `最终由空仓转为${position}%`)
            : (position === previousPosition ? `最终维持${position}%`
                : `最终由${previousPosition}%${position > previousPosition ? '提高至' : '降至'}${position}%`));
    path.push(`因此${finalChangeText}`);

    let reason = '';
    if (isEntry) {
        reason = `${causeText}使${scoreName}达到 ${scoreText}，满足首次建仓条件`;
    } else if (isIncrease) {
        reason = `${causeText}使${scoreName}达到 ${scoreText}，满足继续增加仓位条件`;
    } else if (isReduce) {
        const drivers = [];
        if (exitNames.length) drivers.push(`出现${exitNames.join('、')}`);
        if (warningNames.length) drivers.push(`出现${warningNames.join('、')}预警`);
        if (!exitNames.length && !warningNames.length && ['减仓观察', '延续防守'].includes(exitLevel) && decision?.exit?.detail) drivers.push(decision.exit.detail);
        if (Number.isFinite(basePosition) && basePosition < previousPosition) drivers.push(`买入积分为${scoreText}，所以信号给出的基础仓位从${previousPosition}%降至${basePosition}%`);
        if (decision?.positionCap?.reason) drivers.push(getPlainPositionLimitText(decision.positionCap.reason));
        reason = `${drivers.length ? [...new Set(drivers)].slice(0, 3).join('；') : `当前信号对应基础仓位为${Number.isFinite(basePosition) ? `${basePosition}%` : `${position}%`}`}`;
    } else if (isExit) {
        const triggerText = exitNames.length
            ? `出现${exitNames.join('、')}`
            : (waveStructureExit
                ? `收盘跌破${waveStructureExit.label}${waveStructureExit.price}`
                : (basePosition <= 0 ? `买入积分降至 ${scoreText}，原持仓依据失效` : getPlainDisplayText(decision?.exit?.detail || '离场条件成立')));
        reason = triggerText;
    }

    // 普通持仓只说明目标仓位未变；信号和发生日期已由第一行承载。
    const unchangedTarget = !hasLimiter && position > 0 && position === previousPosition && basePosition === position;
    const emptyPosition = !hasLimiter && position === 0 && previousPosition === 0;
    const zeroBase = position === 0 && basePosition === 0 && !hasLimiter;
    const positionExplanation = zeroBase
        ? `当前${basePositionLabel}为0%，没有可执行的持仓档位；因此${finalChangeText}`
        : !isIndex && !hasLimiter && decision?.waveContext?.inScope && decision?.wavePeak?.confirmed && position > 0 && position === previousPosition
        ? `沿用上一交易日的${position}%策略参考仓位，本次没有调仓`
        : unchangedTarget
        ? `信号对应的目标${currentPositionLabel}仍为${position}%，本次维持不变`
        : (emptyPosition
            ? (isIndex ? '尚无增加风险仓位的依据，保持0%' : '尚无有效开仓依据，保持0%空仓')
            : path.join('；'));
    return { reason, positionExplanation, finalChangeText };
}

function getWaveBQualityMetadata(meta, decision, ruleset = WAVE_B_QUALITY_RULESET) {
    if (state.strategy !== '波段抄底型' || state.mode !== 'stock' || !(decision?.entryProposed || decision?.bsMark === 'B')) return null;
    const qualityStatus = ruleset?.status;
    if (!['trial', 'approved'].includes(qualityStatus)) return { bQuality: 'standard', bQualityReasons: [], bQualityRuleId: null };
    const signals = new Set((meta?.windowScoreSignals || []).map(item => item?.signal).filter(Boolean));
    const rule = (ruleset?.rules || []).find(item =>
        (item.requiredSignals || []).every(signal => signals.has(signal))
    );
    if (!rule) return { bQuality: 'standard', bQualityReasons: [], bQualityRuleId: null };
    return {
        bQuality: qualityStatus === 'trial' ? 'trial' : 'strong',
        bQualityReasons: (rule.reasons || []).slice(0, 2),
        bQualityRuleId: rule.id
    };
}

function getTodaySignalInvalidations(meta, reason = '') {
    const currentDay = Number(meta?.currentDay);
    const items = reason === 'local-price-break'
        ? meta?.localBreakWindowSignals || []
        : meta?.invalidatedWindowSignals || [];
    return items.filter(item => {
        if (Number(item?.invalidationDay) !== currentDay) return false;
        return !reason || item?.reason === reason;
    });
}

function getWaveMA20ObservationNextFocus(observation) {
    const defense = formatPriceLevel(observation.defenseLevel);
    if (observation.status === 'extended') {
        return `只观察到下一交易日：收盘走高并站回${observation.shortMovingAveragePeriod}日线，或站回20日线／出现新的有效回踩，才可续持；同时守住防守位${defense}且无风险阻断。未通过则降至0%，不再延长。`;
    }
    if (!observation.oneDayL3Closure) {
        return `下一交易日需重新站回MA20，或出现新的B6/B11确认。若到期仍未满足上述条件，或收盘跌破观察日低点${formatPriceLevel(observation.triggerLow)}、结构防守位${defense}，或出现离场信号，仓位降至0%。`;
    }
    const canExtend = STRATEGY?.waveMA20PullbackObservation?.standaloneL3TrialExtension
        && observation.sourcePosition === 30 && Number.isInteger(observation.ownerEntryDay);
    return `下一交易日需站回20日线，或出现新的有效回踩确认；同时守住防守位${defense}，且没有离场、预警、冷静期或当日信号失效阻断。${canExtend
        ? '未通过但结构未破、收盘未走低且无新增风险或价格失效时，原30%最多再观察一天；否则降至0%。'
        : '未通过则降至0%；通过后仍按原仓位规则判断，不自动加仓。'}`;
}

// 只解释观察结果，不重新裁定接管资格；旧缓存同样按事实字段生成原因。
function getWaveMA20ObservationFailureText(observation, meta, exit) {
    const period = Number(observation?.movingAveragePeriod) || 20;
    const freshSignals = observation?.freshTakeoverSignals || [];
    const extended = Number.isInteger(observation?.extensionDay);
    const shortPeriod = Number(observation?.shortMovingAveragePeriod) || 5;
    const prefix = extended ? '动能补充观察结束' : `${period}日均线回踩观察结束`;
    const currentDay = Number(meta?.currentDay ?? observation?.followUpDay);
    const invalidatedToday = [
        ...(meta?.invalidatedWindowSignals || []),
        ...(meta?.localBreakWindowSignals || [])
    ].some(signal => Number(signal?.invalidationDay) === currentDay);
    let blocker = '';
    if (observation?.brokeDefenseLevel) {
        blocker = `收盘跌破观察防守位${formatPriceLevel(observation.defenseLevel)}`;
    } else if (observation?.brokeObservationLow && !observation?.freshTrendRepair && !observation?.oneDayL3Closure) {
        blocker = `收盘跌破观察日低点${formatPriceLevel(observation.triggerLow)}`;
    } else if (meta?.inCooldown) {
        blocker = '仍处于离场冷静期';
    } else if (meta?.exitSignals?.length) {
        blocker = `${meta.exitSignals.map(getUserSignalText).join('、')}离场信号仍在`;
    } else if (meta?.warningSignals?.length) {
        blocker = `${meta.warningSignals.map(getUserSignalText).join('、')}预警仍在`;
    } else if (invalidatedToday) {
        blocker = '买入信号当日失效';
    } else if (exit?.level && getExitStateCode(exit) !== EXIT_STATE.NONE) {
        blocker = `当前仍需${exit.level}`;
    } else if (!exit?.level) {
        blocker = '当前离场风险判定不完整';
    }
    const recoveryEvidence = [];
    if (observation?.recoveredMovingAverage) recoveryEvidence.push(`已重新站回${period}日均线`);
    if (freshSignals.length) recoveryEvidence.push(`当日出现新的${freshSignals.map(getUserSignalText).join('、')}信号`);
    if (extended && observation.shortRepair) recoveryEvidence.push(`已收高并站回${shortPeriod}日均线`);
    if (blocker) {
        const recoveryText = recoveryEvidence.length ? `虽${recoveryEvidence.join('，且')}，但` : '';
        return `${prefix}：${recoveryText}${blocker}，未通过接管条件`;
    }
    if (extended && !recoveryEvidence.length) return `${prefix}：未满足收高且站回${shortPeriod}日均线，也未达到原均线或回踩接管条件`;
    if (extended) return `${prefix}：未通过防守与接管检查`;
    if (observation?.recoveredMovingAverage === false && Array.isArray(observation?.freshTakeoverSignals) && !freshSignals.length) {
        return `回踩观察后未重新站回${period}日均线，也没有新的回踩确认信号接管`;
    }
    return `${period}日均线回踩观察结束，接管条件未全部满足`;
}

// 展示只读最终决策给出的防守线，不在此重新计算箱体或改写冻结线。
function getDecisionDefenseDisplay(decision) {
    const wave = decision?.waveContext;
    const effective = wave?.effectiveDefense;
    const valid = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
    if (wave?.inScope) {
        if (!(Number(decision.position) > 0)) return null;
        if (valid(effective?.level)) return { ...effective,
            label: effective.type === 'box-lower-edge' ? '箱体下沿防守位' : '硬防守位' };
        if (valid(wave.frozenHardDefense)) return { type: 'frozen-hard', level: wave.frozenHardDefense, label: '硬防守位' };
        return null;
    }
    if (valid(decision?.b11StructureDefense?.structureLevel)) {
        return { type: 'b11-structure', level: decision.b11StructureDefense.structureLevel, label: '结构防守位' };
    }
    return valid(decision?.risk?.stop) ? { type: 'general', level: decision.risk.stop, label: '防守位' } : null;
}

// 展示只读最终决策记录的压力位：优先对齐波峰候选/确认压力位、有效横盘箱体上沿或上方未突破确认高点，
// 避免正文提示波峰压力位时，底部胶囊却显示含当日最高价的近20日极值造成冲突。
function getDecisionPressureDisplay(decision) {
    const valid = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
    const peak = decision?.wavePeak;
    if ((peak?.candidate || peak?.confirmed) && valid(peak?.level)) {
        return { type: 'wave-peak', level: peak.level, label: '压力区' };
    }
    const wave = decision?.waveContext;
    if (wave?.inScope && wave.regime === 'range' && wave.box?.valid && valid(wave.boxPressure)) {
        return { type: 'box-upper-edge', level: wave.boxPressure, label: '压力区' };
    }
    if (wave?.inScope && valid(peak?.overheadLevel)) {
        return { type: 'overhead-pivot', level: peak.overheadLevel, label: '压力区' };
    }
    return valid(decision?.risk?.pressure)
        ? { type: 'general', level: decision.risk.pressure, label: '压力区' }
        : null;
}

function getWaveExpiryObservationFailureContext(observation, meta, exit) {
    const age = Math.max(1, Number(observation?.observationAge)
        || (Number(observation?.followUpDay) - Number(observation?.triggerDay)) || 1);
    const currentDay = Number(meta?.currentDay ?? observation?.followUpDay);
    const invalidatedToday = observation?.invalidatedToday || [
        ...(meta?.invalidatedWindowSignals || []), ...(meta?.localBreakWindowSignals || [])
    ].some(signal => Number(signal?.invalidationDay) === currentDay);
    let code = '', blocker = '';
    const hardBreak = observation?.hardBreak ?? (observation?.establishedUptrend
        ? observation?.brokeEntryLow : observation?.brokeObservationLow);
    if (hardBreak) {
        code = observation?.establishedUptrend ? 'entry-defense' : 'observation-low';
        blocker = observation?.establishedUptrend
            ? `收盘跌破原买点防守位${formatPriceLevel(observation.entryLow)}`
            : `收盘跌破观察日低点${formatPriceLevel(observation.triggerLow)}`;
    } else if (meta?.inCooldown) {
        code = 'cooldown'; blocker = '仍处于离场冷静期';
    } else if (meta?.exitSignals?.length) {
        code = 'exit-signal'; blocker = `${meta.exitSignals.map(getUserSignalText).join('、')}离场信号仍在`;
    } else if (meta?.warningSignals?.length) {
        code = 'warning'; blocker = `${meta.warningSignals.map(getUserSignalText).join('、')}预警仍在`;
    } else if (invalidatedToday) {
        code = 'signal-invalidated'; blocker = '买入信号当日失效';
    } else if (!exit?.level || getExitStateCode(exit) !== EXIT_STATE.NONE) {
        code = 'exit-risk'; blocker = exit?.level ? `当前仍需${exit.level}` : '当前离场风险判定不完整';
    } else if (observation?.establishedUptrend && observation.currentEstablishedUptrend === false) {
        code = 'trend-weakened'; blocker = '完整多头均线结构已转弱，不能继续洗盘观察';
    } else if (observation?.establishedUptrend && observation.withinWashoutRange === false) {
        code = 'washout-range'; blocker = '价格已超出允许的均线洗盘幅度';
    }
    const evidence = [];
    if (observation?.recoveredMovingAverages) evidence.push('已重新站上短期与中期均线');
    if (observation?.hasFreshSignal) evidence.push('已出现新的有效买入信号');
    const prefix = `积分到期防守观察结束（已观察${age}个交易日）`;
    if (blocker) return { code, observedDays: age, text: `${prefix}：${evidence.length ? '虽' + evidence.join('，且') + '，但' : ''}${blocker}，未通过接管条件` };
    if (observation?.recoveredMovingAverages === false && observation?.hasFreshSignal === false) {
        return { code: 'takeover-missing', observedDays: age, text: `${prefix}：未重新站上短期与中期均线，也没有新的有效买入信号接管` };
    }
    return { code: 'observation-expired', observedDays: age, text: `${prefix}，接管条件未全部满足` };
}

function getSignalLifecycleTransition(meta, decision, mode = 'stock', facts = getConclusionPositionFacts(decision)) {
    const hard = getTodaySignalInvalidations(meta, 'price-break');
    const local = getTodaySignalInvalidations(meta, 'local-price-break');
    const soft = getTodaySignalInvalidations(meta, 'kdj-dead-cross');
    const threshold = Number(STRATEGY?.buyThreshold) || 0;
    const currentScore = Number(meta?.windowScore) || 0;
    const previousScore = Number(decision?.previousWindowScore);
    const fallbackPreviousScore = currentScore + [...hard, ...soft].reduce((sum, item) => sum + (Number(item?.score) || 0), 0);
    const fromScore = Number.isFinite(previousScore) ? previousScore : fallbackPreviousScore;
    const scoreName = mode === 'index' ? '指数动能积分' : '买入积分';
    const scoreDelta = fromScore > currentScore
        ? `${scoreName}由${fromScore}/${threshold}降至${currentScore}/${threshold}`
        : `${scoreName}当前为${currentScore}/${threshold}`;
    const { position, previousPosition } = facts;
    const currentClose = Number(meta?.currentClose);
    const effectiveDefense = getDecisionDefenseDisplay(decision);
    const frozenHardDefense = effectiveDefense?.level ?? Number(decision?.waveContext?.frozenHardDefense);
    const frozenDefenseLabel = effectiveDefense?.type === 'box-lower-edge' ? '箱体下沿' : decision?.waveContext?.supportSource === 'signal-low'
        ? '底部防守位'
        : '底部结构支撑';
    const signalBreakKeepsStructure = mode === 'stock'
        && position > 0
        && Number.isFinite(currentClose)
        && Number.isFinite(frozenHardDefense)
        && currentClose >= frozenHardDefense;

    if (hard.length) {
        const levels = [...new Set(hard.map(item => {
            const level = Number(item?.invalidationLevel);
            if (!Number.isFinite(level)) return '';
            if (item?.defenseType === 'structure') {
                const dateText = item?.structureDate ? `（${item.structureDate}确认）` : '';
                return `结构防守位${level.toFixed(2)}${dateText}`;
            }
            return `信号防守位${level.toFixed(2)}`;
        }).filter(Boolean))];
        const levelText = levels.length === 1 ? levels[0] : `相关${levels.join('/')}`;
        const closeText = Number.isFinite(Number(meta?.currentClose)) ? Number(meta.currentClose).toFixed(2) : '--';
        const signalText = hard.map(item => `${getUserSignalText(item.signal)}(+${Number(item.score) || 0})`).join('、');
        if (signalBreakKeepsStructure) {
            const actionText = previousPosition > position
                ? `当前从${previousPosition}%降至${position}%，剩余仓位继续观察`
                : `保留${position}%试探仓观察，不生成S`;
            return {
                kind: 'local',
                text: `今日收盘${closeText}跌破${levelText}，${signalText}失效，但${frozenDefenseLabel}${formatPriceLevel(frozenHardDefense)}未破；${scoreDelta}，${actionText}`
            };
        }
        let actionText;
        if (mode === 'index') {
            if (position === 0) actionText = previousPosition > 0 ? `风险仓位从${previousPosition}%降至0%` : '当前保持低风险暴露';
            else if (previousPosition === 0) actionText = `风险仓位由0%提高至${position}%`;
            else if (position < previousPosition) actionText = `风险仓位从${previousPosition}%降至${position}%`;
            else if (position > previousPosition) actionText = `风险仓位从${previousPosition}%提高至${position}%`;
            else actionText = `当前维持${position}%风险仓位`;
        } else {
            if (position === 0) {
                actionText = previousPosition > 0
                    ? (previousPosition <= 30 ? `退出${previousPosition}%试探仓，当前空仓观察` : `仓位从${previousPosition}%降至0%`)
                    : '当前保持空仓观察';
            } else if (previousPosition === 0) actionText = `本次由空仓转为${position}%轻仓试探`;
            else if (position < previousPosition) actionText = `当前从${previousPosition}%降至${position}%防守`;
            else if (position > previousPosition) actionText = `当前从${previousPosition}%提高至${position}%`;
            else actionText = `当前维持${position}%${position <= 30 ? '轻仓' : '仓位'}观察`;
        }
        return {
            kind: 'hard',
            text: `今日收盘${closeText}跌破${levelText}，${signalText}失效，${scoreDelta}；${actionText}`
        };
    }

    if (local.length) {
        const item = local[0];
        const localLevel = Number(item?.invalidationLevel);
        const structureLevel = Number(item?.structureLevel);
        const localText = Number.isFinite(localLevel) ? localLevel.toFixed(2) : '局部防守位';
        const structureText = Number.isFinite(structureLevel)
            ? `结构防守位${formatPriceLevel(structureLevel)}${item?.structureDate ? `（${item.structureDate}确认）` : ''}`
            : '结构防守位';
        const closeText = Number.isFinite(Number(meta?.currentClose)) ? Number(meta.currentClose).toFixed(2) : '--';
        const actionText = previousPosition > position
            ? (position > 0
                ? `暂停加仓，当前从${previousPosition}%降至${position}%，剩余仓位继续观察`
                : `当前从${previousPosition}%降至0%，空仓观察`)
            : (position > 0
                ? `暂停加仓，当前维持${position}%${position <= 30 ? '试探仓' : '仓位'}观察`
                : '当前不再按该局部信号新增仓位');
        return {
            kind: 'local',
            text: `今日收盘${closeText}跌破${getUserSignalText(item.signal)}局部防守位${localText}，但仍在${structureText}上方；${actionText}`
        };
    }

    if (soft.length) {
        const lostScore = soft.reduce((sum, item) => sum + (Number(item?.score) || 0), 0);
        const indexPositionLabel = position <= 30 ? '低风险暴露' : '风险仓位';
        let actionText = mode === 'index' ? `当前保持${position}%${indexPositionLabel}观察` : `当前保持${position}%${position <= 30 ? '试探仓' : '仓位'}观察`;
        if (facts.kind !== 'hold') {
            actionText = facts.kind === 'flat' ? (mode === 'index' ? '当前风险仓位保持0%' : '当前继续空仓')
                : formatPositionChangeClause(previousPosition, position, mode === 'index' ? '风险仓位' : '策略参考仓位');
        } else if (decision?.softSignalGrace?.applied) {
            actionText = mode === 'index'
                ? `价格尚未跌破信号防守位，${position}%${indexPositionLabel}保留${decision.softSignalGrace.days}个交易日观察`
                : `价格尚未跌破信号防守位，${position}%试探仓保留${decision.softSignalGrace.days}个交易日观察`;
        }
        return {
            kind: 'soft',
            text: `KDJ金叉已转为死叉，${lostScore}分失效，${scoreDelta}；${actionText}`
        };
    }

    if (decision?.previousSoftSignalGrace && previousPosition > 0 && position === 0) {
        return {
            kind: 'soft-expired',
            text: `KDJ金叉失效后的1日观察期结束，${scoreName}仍为${currentScore}/${threshold}，${mode === 'index' ? `风险仓位从${previousPosition}%降至0%` : `退出${previousPosition}%试探仓，当前空仓观察`}`
        };
    }
    return { kind: '', text: '' };
}

function getStockInvalidCondition(meta, decision, position, hasWarning) {
    const threshold = STRATEGY?.buyThreshold ?? '-';
    const currentScore = meta?.windowScore ?? 0;
    const stopText = formatPriceLevel(decision?.waveContext?.inScope
        ? getDecisionDefenseDisplay(decision)?.level : decision?.risk?.stop);
    const canShowStop = stopText !== '--';
    const b11Defense = decision?.b11StructureDefense;
    const structureLevel = Number(b11Defense?.structureLevel);
    const structureDateText = b11Defense?.structureDate ? `（${b11Defense.structureDate}确认）` : '';
    const hasB11StructureDefense = Number.isFinite(structureLevel);
    const waveEntryBlocked = getWaveEntryBlockText(decision);
    const waveStructureExit = getWaveStructureExitFact(decision);

    // 结构硬防守离场优先于“积分达标但暂不建仓”，否则会把已持仓归零误写成普通建仓等待。
    if (waveStructureExit) {
        return `已跌破${waveStructureExit.label}并完成结构离场；待买入积分重新达到 ${threshold}/${threshold}、重新形成有效结构后，才重新考虑。若再次跌破新的结构防守位或出现离场信号，继续空仓。`;
    }

    if (position === 0 && hasB11StructureDefense && b11Defense?.hardInvalidated) {
        return `已收盘跌破结构防守位 ${formatPriceLevel(structureLevel)}${structureDateText}；待买入积分重新达到 ${threshold}/${threshold} 后，才重新考虑。`;
    }

    if (waveEntryBlocked) {
        const nextCondition = getWaveEntryRetryCondition(decision.waveContext);
        const stopGuard = canShowStop ? `若继续跌破防守位 ${stopText}，继续空仓观望。` : '若继续出现防守信号，继续空仓观望。';
        return `${nextCondition}后再考虑开仓；当前买入积分为 ${currentScore}/${threshold}。${stopGuard}`;
    }

    const effectiveDefense = getDecisionDefenseDisplay(decision);
    if (position > 0 && decision?.waveContext?.effectiveDefense && effectiveDefense) {
        return `本轮以${effectiveDefense.label}${formatPriceLevel(effectiveDefense.level)}管理结构风险；若收盘跌破该价位，结构失效离场；离场信号与观察失败仍优先处理。`;
    }

    if (position > 0 && position <= 30 && hasB11StructureDefense) {
        const localHint = getB11LocalDefenseDisplayContext(decision) ? 'B11局部回踩已失守，当前暂停加仓；' : '';
        return `${localHint}若收盘跌破结构防守位 ${formatPriceLevel(structureLevel)}${structureDateText}，或再出离场信号，降到 0%。`;
    }

    if (position === 0) {
        const scoreText = threshold === '-' ? '有效买入积分重新达标' : `买入积分重新达到 ${threshold}/${threshold}`;
        const stopGuard = canShowStop ? `若继续跌破防守位 ${stopText}，继续空仓观望。` : '若继续出现防守信号，继续空仓观望。';
        const isStrongExit = ['清仓防守', '强离场'].includes(decision?.exit?.level);
        if (isStrongExit) {
            const triggerText = meta?.repeatedStrongExit ? '今日再次触发强离场，' : '今日触发强离场，';
            return `${triggerText}${getStrongExitCooldownText(meta)}；冷静期结束且${scoreText}后，才重新考虑。当前积分 ${currentScore}/${threshold}。${stopGuard}`;
        }
        if (meta?.inCooldown) {
            return `${getCooldownProgress(meta).label}；冷静期结束且${scoreText}后，才重新考虑。当前积分 ${currentScore}/${threshold}。${stopGuard}`;
        }
        return `${scoreText}后，才重新考虑；当前积分 ${currentScore}/${threshold}。${stopGuard}`;
    }

    if (position <= 30) {
        const stopGuard = canShowStop ? `防守位 ${stopText}` : '短期趋势防守位';
        return `轻仓观察只在重新站回短期趋势且买入积分继续改善时成立；若跌破${stopGuard}，或再出离场信号，降到 0%。`;
    }

    const stopGuard = canShowStop ? `防守位 ${stopText}` : '防守位';
    if (hasWarning) {
        return `只要风险降温且不跌破${stopGuard}，可继续观察；若风险继续升高、跌破${stopGuard}，或出现强离场信号，先降仓或离场。`;
    }
    return `只要不跌破${stopGuard}，且不出现强离场信号，当前判断继续有效；若触发其一，先降仓或离场。`;
}

function getIndexInvalidCondition(meta, decision, position, hasWarning) {
    const threshold = STRATEGY?.buyThreshold ?? '-';
    const currentScore = meta?.windowScore ?? 0;
    const stopText = formatPriceLevel(decision?.risk?.stop);
    const canShowStop = stopText !== '--';
    const marketGate = decision?.marketGate || {};

    if (position === 0 && marketGate.type === 'entry-blocked') {
        return '待沪深300、中证500和中证1000数据补齐并重新允许增加风险后，再结合当前指数动能决定是否提高风险仓位。';
    }

    if (marketGate.type === 'increase-capped') {
        const stopGuard = canShowStop ? `若跌破指数防守位 ${stopText}，或再出离场信号，继续降低风险暴露。` : '若再出离场信号，继续降低风险暴露。';
        return `核心宽基偏弱期间新增风险上限为${marketGate.cap}%；待核心环境改善且指数动能仍有效时，才考虑继续增加。${stopGuard}`;
    }

    if (position === 0) {
        const scoreText = threshold === '-' ? '指数动能积分重新达标' : `指数动能积分重新达到 ${threshold}/${threshold}`;
        const stopGuard = canShowStop ? `若继续跌破指数防守位 ${stopText}，保持低风险暴露。` : '若继续出现防守信号，保持低风险暴露。';
        const isStrongExit = ['清仓防守', '强离场'].includes(decision?.exit?.level);
        if (isStrongExit) {
            const triggerText = meta?.repeatedStrongExit ? '今日指数再次触发强离场，' : '今日指数触发强离场，';
            return `${triggerText}${getStrongExitCooldownText(meta)}；冷静期结束且${scoreText}后，才重新考虑提高风险仓位。当前积分 ${currentScore}/${threshold}。${stopGuard}`;
        }
        if (meta?.inCooldown) {
            return `${getCooldownProgress(meta).label}；冷静期结束且${scoreText}后，才重新考虑提高风险仓位。当前积分 ${currentScore}/${threshold}。${stopGuard}`;
        }
        return `${scoreText}后，才重新考虑提高风险仓位；当前积分 ${currentScore}/${threshold}。${stopGuard}`;
    }

    if (position <= 30) {
        const stopGuard = canShowStop ? `指数防守位 ${stopText}` : '短期趋势防守位';
        return `低风险暴露只在指数重新站回短期趋势且动能继续改善时成立；若跌破${stopGuard}，或再出离场信号，将风险仓位降至 0%。`;
    }

    const stopGuard = canShowStop ? `指数防守位 ${stopText}` : '指数防守位';
    if (hasWarning) {
        return `只要市场风险降温且不跌破${stopGuard}，可维持当前风险仓位；若风险继续升高、跌破${stopGuard}，或出现强离场信号，先降低风险暴露。`;
    }
    return `只要不跌破${stopGuard}，且不出现强离场信号，当前市场判断继续有效；若触发其一，先降低风险暴露。`;
}

function getCurrentRiskSignalText(meta) {
    return [[meta?.exitSignals,'离场信号'],[meta?.warningSignals,'预警']]
        .filter(([signals]) => signals?.length)
        .map(([signals,label]) => signals.map(getUserSignalText).join('、') + label).join('、');
}

function getWaveRecoveryBlockText(meta, protection, includeRecheck = true) {
    // 待入场时，旧事件可以保留上日的 blocked*；当天重验已通过，不能把它们再报成今天的风险。
    if (protection?.status === 'recovery_pending' && protection.recoveryQualificationPassed === true) return '';
    const firstEntry = protection?.eventType === 'entry_day_pressure_rejection';
    const action = firstEntry ? '暂不建仓' : '暂不恢复仓位';
    const veto = protection?.finalRejectionDay != null && Number(protection.finalRejectionDay) === Number(meta?.currentDay) ? protection.finalRejectionReason : '';
    if (veto) return veto; // 最终建仓检查另行否决，不能把解锁前遗留的阻断标志也算在今天。
    const signals = getCurrentRiskSignalText(meta);
    const risk = meta?.inCooldown ? getCooldownProgress(meta).label : protection?.blockedByRiskSignal ? '今日仍有量价分歧风险'
        : signals ? `${signals}尚未解除` : '';
    if (risk) return `${risk}，${action}`;
    if (protection?.hardInvalidation) return `今日买入信号发生价格失效，${action}`;
    if (protection?.blockedByPositionCap || protection?.marketAllowsRecovery === false) return firstEntry ? '当前仓位上限不允许首次建仓' : '当前仓位上限不允许恢复试探仓';
    if (protection?.blockedByDecision) return `当前离场或结构风险尚未解除，${action}`;
    if (includeRecheck && protection?.status === 'recovery_pending' && protection.recoveryQualificationPassed === false) {
        return '今日原事件恢复条件未重新满足，昨日解锁不代表今日获准建仓';
    }
    return '';
}

// 只并列翻译已收复的价位与当天真实阻断，不从收盘价推导恢复许可。
function getStockRecoveryWaitBlock(meta, p, position) {
    const blocker = getWaveRecoveryBlockText(meta, p, false);
    const ref = getWaveRecoveryReference(p), close = meta?.currentClose;
    if (!blocker || ref.value === null || !Number.isFinite(close) || close <= ref.value) return { blocker };
    const price = formatPriceLevel(close) === formatPriceLevel(ref.value) ? '未取整的收盘价略高于' : `收盘${formatPriceLevel(close)}已高于`;
    const wait = p.status === 'locked' && p.lockRemaining > 0 ? `还需等待${p.lockRemaining}个交易日。` : '';
    const recheck = meta?.inCooldown ? '冷静期满后仍须复核恢复条件' : '下一交易日复核今天未通过的条件';
    const next = position > 0 ? '风险解除且有可执行的回补目标，才分档回补；否则不加仓。'
        : `风险、首次建仓资格和防守距离检查都通过，才评估最多${STRATEGY.waveRejectionProtection.recoveryPositionCap}%试探仓；否则继续空仓。`;
    return { blocker, why:`${price}${ref.text}，但${blocker}`, nextFocus:`${wait}${recheck}。若收盘仍高于参考价，不用等再次上穿；${next}` };
}

function isStockProfitWait(decision) {
    const p = decision?.waveRejectionProtection;
    return p?.eventType === 'mature_profit_rejection' && state.strategy === '波段抄底型' && state.period === 'daily' && state.mode === 'stock'
        && (p.status === 'locked' || (p.status === 'recovery_pending' && decision.position === 0));
}

// 只解释所选交易日的止盈后观察；不从价格、均线或积分推导买点。
function getStockProfitWaitCopy(meta, decision, waitBlock = getStockRecoveryWaitBlock(meta, decision.waveRejectionProtection, decision.position)) {
    const p = decision.waveRejectionProtection, config = STRATEGY.waveRejectionProtection;
    const evidence = decision.trendRegime?.evidence || {};
    const close = meta?.currentClose ?? evidence.close, { ma20, ma20Yesterday } = evidence;
    const price = value => Number.isFinite(value) && value > 0 ? formatPriceLevel(value) : '';
    const score = meta?.windowScore ?? decision.windowScore, threshold = STRATEGY.buyThreshold;
    const qualified = p.status === 'recovery_pending' && p.recoveryQualificationPassed === true;
    const remaining = p.status === 'locked' ? p.lockRemaining : 0;
    const age = Number.isInteger(meta?.currentDay) && Number.isInteger(p.triggerDay) ? meta.currentDay - p.triggerDay : null;
    const canUsePullback = config.pullbackRecovery?.sourcePositions?.includes(p.sourcePosition) && p.sourcePosition > decision.position;
    const blocker = waitBlock.blocker;
    const facts = [];
    if (blocker) facts.push(blocker);
    if (price(close) && price(ma20)) {
        const relative = price(close) === price(ma20) ? '贴近' : close < ma20 ? '低于' : '高于';
        const falling = price(ma20Yesterday) && ma20 < ma20Yesterday;
        facts.push(`收盘${price(close)}${relative}20日均线${price(ma20)}${falling ? '，均线仍在下行' : ''}`);
    }
    if (Number.isFinite(score) && Number.isFinite(threshold)) {
        facts.push(`买入积分${score}/${threshold}，${score < threshold ? '未达' : '已达'}常规建仓门槛`);
    }
    if (!blocker) {
        if (qualified) facts.push(p.hasFreshPostEventSignal === false ? '价格条件已通过，但止盈后还没有有效的新入场信号' : '价格条件已通过，但尚无可执行的建仓目标');
        else if (remaining > 0) facts.push('止盈后的观察期尚未结束，旧积分不立即触发回补');
        else if (canUsePullback && p.freshPullbackSignals?.length === 0) facts.push('今天没有新的回踩确认');
        else facts.push('止盈后的恢复条件尚未全部满足');
    }
    if (decision.prevAdv > 0 && decision.position === 0) facts.push('本次观察仓位已退出');
    const referenceLevel = p.recoveryCloseLevel ?? p.triggerClose;
    const reference = `${p.triggerDate || '上次'}止盈${age > 0 ? `（已过${age}个交易日）` : ''}，${price(referenceLevel) || '当时的止盈价'}是原交易的恢复参考${price(referenceLevel) && price(close) && close > referenceLevel ? '，收盘已高于该价也不等于可以买' : '，不是新的买点'}`;
    const flat = decision.position === 0;
    const gate = flat ? `通过入场与防守检查后才可试探，首次最多${config.recoveryPositionCap}%；否则继续空仓。`
        : '风险解除后才可分档回补；若再现离场或预警，不加仓。';
    let nextFocus;
    if (waitBlock.nextFocus) {
        nextFocus = waitBlock.nextFocus;
    } else if (remaining > 0) {
        nextFocus = `还需等待${remaining}个交易日再评估，观察期内不提前恢复仓位。`;
    } else if (qualified) {
        nextFocus = `原交易的恢复条件每天重验，还需止盈后有效的入场依据。${gate}`;
    } else {
        const paths = [];
        if (canUsePullback) {
            paths.push(`新的缩量或均线回踩守住不再下行的20日均线，且收盘高于止盈日低点${price(p.triggerLow)}`);
        }
        if (flat && p.targetPosition === 0 && config.delayedPullbackRecovery && decision.waveContext?.regime === 'up'
            && age > 0 && age < STRATEGY.windowDays) {
            paths.push(`止盈后${STRATEGY.windowDays}个交易日内，上涨中回踩20日线后跨日收阳确认、未再破回踩低点`);
        }
        paths.push(`收盘高于止盈参考价，或收盘突破止盈日高点${price(p.triggerHigh)}且止盈后仍有有效新信号`);
        nextFocus = `${paths.join('；或')}。${gate}`;
    }
    return { why: facts.join('；'), blocker, reference, nextFocus };
}

// 同一事件跨阶段使用同一价位角色；结构恢复价不能用破位日收盘或旧防守位补造。
function getWaveRecoveryReference(p) {
    const type = p?.eventType;
    const label = type === 'structure_hard_break' ? '原结构恢复参考价'
        : type === 'mature_profit_rejection' ? '止盈恢复参考价'
        : type === 'signal_hard_invalidation' ? '信号失效位' : type === 'fresh_entry_hard_break' ? '新仓失败恢复参考价'
        : type === 'entry_day_pressure_rejection' ? '受阻日收盘价' : '风险日收盘';
    const level = Number(type === 'structure_hard_break' ? p.recoveryCloseLevel : p?.recoveryCloseLevel ?? p?.triggerClose);
    const value = Number.isFinite(level) && level > 0 ? level : null;
    return { value, text: label + (value === null ? '' : formatPriceLevel(value)) };
}

function getWavePriceRecoveryPaths(p) {
    const day = p.eventType === 'entry_day_pressure_rejection' ? '受阻日' : '风险日';
    const high = Number(p.triggerHigh);
    return `收盘严格高于${getWaveRecoveryReference(p).text}，或收盘突破${day}高点${Number.isFinite(high) && high > 0 ? formatPriceLevel(high) : ''}且${day}后仍有有效新信号`;
}

function getWaveFirstEntryPressureFocus(p) {
    const wait = p.status === 'entry_blocked' ? '至少先观察一个完整交易日。'
        : p.status === 'locked' && p.lockRemaining > 0 ? `还需等待${p.lockRemaining}个交易日。` : '';
    const condition = p.status === 'recovery_pending' && p.recoveryQualificationPassed === true
        ? '受阻后的价格条件每日重验' : getWavePriceRecoveryPaths(p);
    return `${wait}${condition}，再评估首次建仓。风险解除且建仓资格与防守距离检查通过后，最多建立30%试探仓；否则继续空仓。`;
}

function getWaveOriginalRecoveryNextFocus(protection) {
    if (protection?.eventType === 'fresh_entry_hard_break') {
        return `原交易恢复：${getWavePriceRecoveryPaths(protection)}。局部锁定解除后还需可执行的入场依据，并通过风险与防守检查，才考虑最多30%试探仓。`;
    }
    const pricePath = `收复${getWaveRecoveryReference(protection).text}后，仍需可执行的有效入场依据`;
    const pullbackPath = protection?.supportRecoveryRegime && ['signal_hard_invalidation','structure_hard_break'].includes(protection.eventType)
        ? '；或新的缩量／均线回踩企稳、站上未下行的20日线且守住风险日低点'
        : '';
    return `原结构恢复需${pricePath}${pullbackPath}。全部风险限制解除并通过建仓检查后，才考虑最多30%试探仓。`;
}

function getWaveNewEntryNextFocus(protection) {
    if (!protection?.newEntry?.inScope) return '';
    return `${protection.newEntry.reasonText}。新交易只用止损后的新积分，仍须通过本轮首次建仓与防守距离检查，首次最多30%；原结构恢复另按既有收复/回踩条件确认。`;
}

// 只翻译已有事件恢复口径；不从后续价格或展示文字生成交易资格。
function getWaveTriggeredRecoveryFocus(protection, position) {
    const hardEvent = ['signal_hard_invalidation', 'fresh_entry_hard_break', 'structure_hard_break'].includes(protection?.eventType);
    const freshScoreAllowed = ['fresh_entry_failure', 'fresh_entry_downside_failure'].includes(protection?.eventType)
        && protection?.ma20RejectionExit !== true;
    let recovery = getWaveNewEntryNextFocus(protection);
    if (!recovery && hardEvent) recovery = getWaveOriginalRecoveryNextFocus(protection);
    if (!recovery && freshScoreAllowed) {
        recovery = `事件后新积分达到${Number(protection.minimumPostEventScore) || Number(STRATEGY?.buyThreshold) || 4}分、且至少来自${Number(protection.minimumPostEventGroups) || 2}个独立计分组，风险稳定并通过建仓检查后，才考虑最多30%试探仓；不要求先收复风险日收盘价。`;
    }
    if (!recovery) {
        const priceText = value => Number.isFinite(Number(value)) && Number(value) > 0 ? formatPriceLevel(Number(value)) : '';
        const high = priceText(protection?.triggerHigh), close = priceText(protection?.recoveryCloseLevel ?? protection?.triggerClose);
        const recoveryTier = position > 0 ? '按既有档位分步恢复，不直接回填原高仓' : '首次最多30%试探仓';
        recovery = `最早事件后第2个交易日，收复风险日高点${high}且事件后新的有效买入信号仍有效，或站回风险日收盘${close}且无量价分歧，才考虑局部恢复；${recoveryTier}。`;
        if (protection?.eventType === 'mature_profit_rejection' && (position === 0 || position === 30)) {
            recovery += '另可由新的缩量或均线回踩企稳、站上未下行的20日线且守住风险日低点，按既有规则评估恢复。';
        }
    }
    const confirmedBreak = protection.eventType === 'fresh_entry_hard_break' && Number.isInteger(protection.confirmedDay)
        && Number.isInteger(protection.triggerDay) && protection.confirmedDay > protection.triggerDay;
    const timing = confirmedBreak ? '首破观察已经结算，恢复等待期从首次跌破日算，不从今天重新计时。' : '本次风险事件刚触发，至少先观察一个完整交易日。';
    if (confirmedBreak && STRATEGY.waveRejectionProtection?.strongFreshRecovery?.eventTypes?.includes(protection.eventType) && !protection.newEntry?.inScope) {
        recovery += '也可按止损后的新信号独立评估新交易，不要求先收复旧价位，仍须通过首次建仓与防守检查。';
    }
    return `${timing}${recovery}若再出现离场信号或结构防守失效，${position > 0 ? '继续降仓或离场' : '继续空仓防守'}。`;
}

// 常规积分与低仓观察是不同入口；只说明还须哪些检查，不在展示层判定资格。
function getFlatEntryReviewText(mode) {
    const index = mode === 'index', threshold = STRATEGY.buyThreshold, watch = STRATEGY.watchPosition;
    const label = index ? '指数动能积分' : '买入积分';
    const review = index ? '再按指数动能和市场风险限制评估' : '再按入场资格与防守距离评估';
    const normal = `${label}${Number.isFinite(threshold) ? threshold + '分' : '达标'}是常规门槛`;
    return watch > 0 ? `${normal}；未达时，符合低仓观察条件也可评估${watch}%${index ? '风险观察仓' : '试探仓'}，仍须通过${index ? '市场风险限制' : '入场与防守检查'}`
        : `${normal}，${review}，通过后才考虑${index ? '提高风险' : '开仓'}`;
}

// 指数按「越过风险价位 或 有效新动能」解除局部限制；不使用个股的事件后积分/分组门槛。
function getIndexUnlockFocus(protection, position) {
    const level = n => Number.isFinite(n) && n > 0 ? formatPriceLevel(n) : '';
    const paths = [`收盘严格高于风险日高点${level(protection.triggerHigh)}`, `收盘严格高于恢复参考价${level(protection.recoveryCloseLevel ?? protection.triggerClose)}`, '事件后有仍有效的新指数动能信号'];
    const timing = protection.status === 'triggered' ? '先观察一个完整交易日。' : '';
    return `${timing}观察期满且没有量价分歧时，${paths.join('，或')}，才可解除这项保护。仍须有可执行的风险仓位目标；若风险未解除，${position ? '不提高风险仓位' : '维持0%'}。`;
}

function getStockNextFocus(meta, decision, position, hasWarning) {
    const addCondition = '出现新的有效买入信号';
    const warningNames = (meta?.warningSignals || []).slice(0, 2).map(getUserSignalText).join('、');
    const riskConfirmation = warningNames ? `系统确认${warningNames}对应风险降温` : '系统确认风险降温';
    const defense = decision?.b11StructureDefense;
    const waveRejection = decision?.waveRejectionProtection;
    const stop = formatPriceLevel(decision?.waveContext?.inScope
        ? getDecisionDefenseDisplay(decision)?.level : decision?.risk?.stop);
    const stopText = stop === '--' ? '防守位' : `防守位${stop}`;
    const waveEntryBlocked = getWaveEntryBlockText(decision);
    const waveStructureExit = getWaveStructureExitFact(decision);
    const strongExit = !isWaveHighProfitBlowoffExitDecision(decision, meta)
        && [EXIT_STATE.STRONG,EXIT_STATE.HARD].includes(getDecisionExitStateCode(decision));
    if (strongExit || meta?.inCooldown) {
        const timing = strongExit ? getStrongExitCooldownText(meta) : getCooldownProgress(meta).label;
        if (position === 0 && hasUnresolvedWaveFlatExitProtection(waveRejection)) {
            const focus = waveRejection.status === 'triggered' ? getWaveTriggeredRecoveryFocus(waveRejection, position)
                : '仍按原清仓事件重新检查恢复条件，未获准前继续空仓。';
            return `${timing}；冷静期结束不等于解除清仓保护。${focus}`;
        }
        return `${timing}；期满再评估。${getFlatEntryReviewText('stock')}。${strongExit ? `若再次出现离场信号或跌破${stopText}` : '若再次出现防守信号'}，继续空仓。`;
    }
    // 当天的局部信号失守等主因优先；后续条件仍属于原止盈事件，不是止损恢复。
    if (isStockProfitWait(decision)) {
        const wait = getStockProfitWaitCopy(meta, decision);
        return [wait.blocker, wait.reference, wait.nextFocus].filter(Boolean).join('。');
    }
    if (waveRejection?.eventType === 'entry_day_pressure_rejection' && position === 0
        && ['entry_blocked','locked','recovery_pending'].includes(waveRejection.status)) return getWaveFirstEntryPressureFocus(waveRejection);
    if (waveRejection?.active) {
        // 新触发事件尚未开始完整观察；缺少lockRemaining不能被解释为观察期已结束。
        if (waveRejection.status === 'triggered') {
            return getWaveTriggeredRecoveryFocus(waveRejection, position);
        }
        const recoveryBlockText = getWaveRecoveryBlockText(meta, waveRejection);
        if (recoveryBlockText) return `${recoveryBlockText}。${getWaveNewEntryNextFocus(waveRejection) || getWaveOriginalRecoveryNextFocus(waveRejection)}`;
        const newEntryFocus = getWaveNewEntryNextFocus(waveRejection);
        if (newEntryFocus) return newEntryFocus;
        const hardInvalidationProtection = ['signal_hard_invalidation', 'fresh_entry_hard_break', 'structure_hard_break'].includes(waveRejection.eventType);
        const freshScoreRecoveryAllowed = ['fresh_entry_failure', 'fresh_entry_downside_failure'].includes(waveRejection.eventType)
            && waveRejection.ma20RejectionExit !== true;
        const lockRemaining = Math.max(0, Number(waveRejection.lockRemaining) || 0);
        if (lockRemaining > 0) {
            const lockAge = Math.max(1, Number(waveRejection.lockAge) || 1);
            return `当前是风险事件后的第${lockAge}个观察交易日，还需等待${lockRemaining}个交易日；最早下一个交易日重新评估30%试探仓。`;
        }
        if (freshScoreRecoveryAllowed) {
            const minimumScore = Number(waveRejection.minimumPostEventScore) || Number(STRATEGY?.buyThreshold) || 4;
            const minimumGroups = Number(waveRejection.minimumPostEventGroups) || 2;
            return `完整观察期已结束；事件后新买入积分达到${minimumScore}分且至少来自${minimumGroups}个独立计分组，风险稳定后可恢复最多30%试探仓；不要求先收复风险日收盘价。`;
        }
        if (hardInvalidationProtection) return getWaveOriginalRecoveryNextFocus(waveRejection);
        return `${getWavePriceRecoveryPaths(waveRejection)}，才考虑局部恢复；若再出现量价分歧，继续保持当前防守仓位。`;
    }
    if (waveRejection?.status === 'recovery_pending') {
        if (waveRejection.newEntry?.inScope) return getWaveNewEntryNextFocus(waveRejection);
        if (waveRejection.recoveryQualificationPassed === false) return getWaveOriginalRecoveryNextFocus(waveRejection);
        return `出现新的有效买入信号且风险稳定后，才考虑首次恢复，首次最多30%；若再出现量价分歧或离场信号，继续空仓。`;
    }
    if (['new-entry', 'mature-profit-stale-reset'].includes(waveRejection?.reentryRoute) && position > 0) {
        const defenseLevel = formatPriceLevel(decision?.waveContext?.lifecycle?.hardDefense);
        return `本轮按新防守位${defenseLevel}管理风险，不沿用旧交易的止损位；完成低仓观察且出现有效确认后才考虑加仓，若新防守失效或出现离场信号则重新评估退出。`;
    }
    if (['released', 'recovery_started', 'recovery_hold'].includes(waveRejection?.status)) {
        return `完成事件后的低仓观察且风险保持稳定后，才考虑继续提高仓位；若再出现量价分歧或离场信号，先降低仓位或离场。`;
    }
    const effectiveDefense = getDecisionDefenseDisplay(decision);
    const localGuard = decision?.waveContext?.lifecycle?.localDefenseGuard;
    if (position > 0 && localGuard?.active) {
        const structureText = effectiveDefense
            ? `${effectiveDefense.label}${formatPriceLevel(effectiveDefense.level)}`
            : `结构防守位${formatPriceLevel(localGuard.structureLevel)}`;
        return `收盘需严格站回局部防守位${formatPriceLevel(localGuard.localLevel)}、且${addCondition}并通过当前环境检查后，才重新评估加仓；若收盘跌破${structureText}或出现离场信号、观察失败，按既有规则退出。`;
    }
    if (position > 0 && decision?.waveContext?.effectiveDefense && effectiveDefense) {
        const stagedEntry = decision?.wavePositionStage?.increaseApplied || decision?.waveB6TrendAdd?.applied
            || decision?.waveShortRepair?.qualified || decision?.waveContext?.multiTimeframeBottomProbe?.qualified;
        const upwardCondition = position >= Math.max(...POSITION_STEPS)
            ? '当前已是策略最高仓位，不再加仓，继续检查趋势与防守条件'
            : (stagedEntry && position >= 50
                ? '完整多头结构成立且出现当日新的放量突破，并通过风险与环境检查后，再评估80%趋势仓'
                : (stagedEntry && position <= 30
                    ? '出现新的有效回踩或反转确认，并通过风险、环境与防守检查后，再评估50%确认仓'
                    : `${addCondition}并通过当前环境确认后，再评估提高仓位`));
        if (decision.wavePeak?.confirmed && position <= decision.prevAdv) {
            return `若收盘跌破${effectiveDefense.label}${formatPriceLevel(effectiveDefense.level)}，按结构破位离场；其他离场信号与观察失败仍优先。${upwardCondition}。`;
        }
        return `守住${effectiveDefense.label}${formatPriceLevel(effectiveDefense.level)}；${upwardCondition}。若收盘跌破该防守位，结构失效离场；其他离场信号与观察失败仍优先。`;
    }
    if (waveStructureExit) {
        return `当前已跌破${waveStructureExit.label}并完成结构离场；重新形成有效结构后再评估建仓。若再次跌破新的结构防守位或出现离场信号，继续空仓。`;
    }
    if (waveEntryBlocked) {
        const nextCondition = getWaveEntryRetryCondition(decision.waveContext);
        return `${nextCondition}后再考虑开仓。若跌破${stopText}或出现离场信号，继续空仓。`;
    }
    if (defense?.hardInvalidated) {
        return `重新站回结构防守位且有有效入场依据后，再评估仓位；若再次收盘跌破结构防守位或出现离场信号，继续离场观察。`;
    }
    if (getB11LocalDefenseDisplayContext(decision)) {
        return `价格回到局部防守位上方、且${addCondition}后，才考虑加仓；若收盘跌破结构防守位或出现离场信号，减仓或离场。`;
    }
    if (decision?.softSignalGrace?.applied) {
        return `观察期内价格不跌破防守位、且${addCondition}后，才考虑加仓；若观察期结束仍未改善或跌破防守位，减仓或离场。`;
    }
    if (position === 0) {
        return `${getFlatEntryReviewText('stock')}。若继续出现防守信号或跌破${stopText}，继续空仓。`;
    }
    if (position <= 30) {
        const riskCondition = hasWarning ? riskConfirmation : '系统确认风险保持稳定';
        return `${addCondition}、且${riskCondition}后，才考虑加仓；若跌破${stopText}或出现离场信号，降到0%。`;
    }
    if (position >= Math.max(...POSITION_STEPS)) {
        return `当前已是策略最高仓位，不再加仓；若跌破${stopText}或出现离场信号，降低仓位或离场。`;
    }
    if (hasWarning) {
        return `待${riskConfirmation}、且当前买入信号仍有效后，才考虑提高仓位；若风险继续升高、跌破${stopText}或出现离场信号，降低仓位或离场。`;
    }
    return `出现新的有效买入信号、且系统确认风险保持稳定后，才考虑提高仓位；若跌破${stopText}或出现离场信号，降低仓位或离场。`;
}

function getIndexNextFocus(meta, decision, position, hasWarning, marketGate) {
    const warningNames = (meta?.warningSignals || []).slice(0, 2).map(getUserSignalText).join('、');
    const riskConfirmation = warningNames ? `系统确认${warningNames}对应的市场风险降温` : '系统确认市场风险降温';
    const stop = formatPriceLevel(decision?.risk?.stop);
    const stopText = stop === '--' ? '指数防守位' : `指数防守位${stop}`;
    if (getExitStateCode(decision?.exit) === EXIT_STATE.STRONG || getExitStateCode(decision?.exit) === EXIT_STATE.HARD) {
        return `${getStrongExitCooldownText(meta)}；期满再评估。${getFlatEntryReviewText('index')}。若再次出现离场信号或跌破${stopText}，继续保持低风险。`;
    }
    if (meta?.inCooldown) {
        const progress = getCooldownProgress(meta);
        return `${progress.label}；期满再评估。${getFlatEntryReviewText('index')}。若再次出现防守信号，保持低风险。`;
    }
    if (position >= Math.max(...POSITION_STEPS)) {
        return `当前已是策略最高风险仓位，不再提高；若跌破${stopText}或出现离场信号，降低风险。`;
    }
    if (marketGate) {
        const retry = marketGate.cap === 0 ? '等三项指数的数据补齐，再看市场和当前指数是否都支持增加仓位'
            : '等市场限制放宽，且当前指数动能仍有效，再考虑加仓';
        const defense = position === 0 ? '若出现防守信号，继续保持0%' : `若跌破${stopText}或出现离场信号，降低风险`;
        return `${retry}；${defense}。`;
    }
    if (position === 0) {
        return `${getFlatEntryReviewText('index')}。若继续跌破${stopText}或出现防守信号，保持低风险。`;
    }
    if (position <= 30) {
        return `${hasWarning ? `先等${riskConfirmation}；` : ''}在风险限制允许时，出现新的有效指数动能信号，或趋势重新支持更高档位，才考虑提高风险；若跌破${stopText}或出现离场信号，按防守规则降低风险。`;
    }
    if (hasWarning) {
        return `待${riskConfirmation}、且当前指数动能仍有效后，才考虑提高风险；若风险继续升高、跌破${stopText}或出现离场信号，降低风险。`;
    }
    return `指数出现新的有效动能信号、且系统确认风险保持稳定后，才考虑提高风险；若跌破${stopText}或出现离场信号，降低风险。`;
}

// 形态确认不是调仓证据：只认实际压低目标、且仍对应最终仓位的波峰上限。
function didWavePeakSetPosition(decision) {
    const wave = decision?.waveContext, peak = decision?.wavePeak;
    if (!wave?.inScope || !peak?.confirmed || !(decision.position > 0 && decision.position <= decision.prevAdv)) return false;
    const cap = wave.appliedPeakCap;
    if (Object.hasOwn(wave, 'appliedPeakCap')) return !!cap && cap.requestedPosition > cap.limit && cap.limit === decision.position;
    // 旧缓存没有上限字段；仅兼容该分支写入的最终事件，不从基础仓位或波峰标签猜测。
    const outcome = decision.position < decision.prevAdv ? '已有仓位降至' : '本日不加仓并保持';
    return !!peak.reason && !!wave.mainEvent?.startsWith(`${peak.reason}，${outcome}${decision.position}%`);
}

// 仓位变动措辞的唯一出口：结论文案统一用它描述“从多少变到多少”，避免每个事件分支各自拼装。
function formatPositionChangeClause(previousPosition, position, label = '策略参考仓位') {
    const prev = Number(previousPosition) || 0;
    const next = Number(position) || 0;
    if (prev === next) return `${label}维持${next}%`;
    if (prev === 0) return `${label}由空仓转为${next}%`;
    return `${label}从${prev}%${next > prev ? '提高至' : '降至'}${next}%`;
}

// 只识别已获准的突破后首次回踩，不从 entry 阶段或单一日期推断突破事实。
function isWaveBreakoutPullbackEntry(stage, previousPosition, position) {
    const takeoverSignals = STRATEGY?.wavePositionStages?.breakoutPullbackWait?.takeoverSignals || ['B6', 'B11'];
    return previousPosition === 0 && position > 0
        && stage?.increaseApplied === true && stage.stage === 'entry'
        && stage.waitingForPullback === false
        && typeof stage.breakoutDate === 'string' && stage.breakoutDate.trim().length > 0
        && takeoverSignals.includes(stage.triggerSignal);
}

// 结论仓位行保留纯文本，并标出其中的实际结果；渲染端不从条件、候选档或百分比猜动作。
function positionResultCopy(before, actionText = '', after = '') {
    return { text: before + actionText + after, actionText };
}

// 只翻译已选中的事件，不再遍历其他信号为仓位说明另选原因。
function formatStockConclusionPosition(code, ctx) {
    const { decision, meta, position, previousPosition, waveRejection, waveShortRepair,
        waveMA20PullbackObservation, waveExpiryHandoff } = ctx;
    const chg = (label = '策略参考仓位') => formatPositionChangeClause(previousPosition, position, label);
    const tierText = (tier, label) => {
        if (position >= tier) return positionResultCopy('本次', `采用${position}%${label}档`, '，最终仓位未被更低上限压低');
        const cap = [decision?.positionCap, decision?.waveRiskCap, decision?.waveContext?.appliedRegimeCap]
            .find(item => Number.isFinite(item?.limit) && item.limit === position && item.limit < tier);
        return positionResultCopy(`${label}候选档为${tier}%；${cap?.reason ? getPlainPositionLimitText(cap.reason) : '仍须服从当前实际仓位限制'}，`, `最终采用${position}%`);
    };
    switch (code) {
        case 'wave-structure-hard-break':
        case 'rejection-structure-hard-break': return positionResultCopy('结构硬止损优先于积分和原持仓档位，', '策略参考仓位必须归零');
        case 'l10-trend-handoff': return positionResultCopy('本次按防守规则', `保留${position}%`, '，暂不恢复高仓位');
        case 'rejection-entry-blocked': return positionResultCopy('首次建仓被防守条件否决，不执行原计划的30%试探仓，当前为0%');
        case 'first-entry-wait': return positionResultCopy('受阻日的试探仓没有建立，本次也未获准开仓，策略参考仓位维持0%');
        case 'first-entry-approved': return positionResultCopy('受阻后的首次建仓获准，策略参考仓位', `由0%提高至${position}%`);
        case 'first-entry-hold': return positionResultCopy(`首次建仓后仍在低仓观察期，策略参考仓位维持${position}%`);
        case 'rejection-pressure-hold': return positionResultCopy(`压力防守只允许保留低仓，策略参考仓位封顶${position}%，暂不加仓`);
        case 'rejection-ma20-hold': return positionResultCopy('本次按新仓防守上限', `保留${position}%`, '，暂不加仓');
        case 'rejection-signal-local-hold': return position > 0
            ? positionResultCopy('结构位未破，局部防守只保留不超过原仓位的30%试探仓；', `当前采用${position}%`) : positionResultCopy('该局部信号不再支持建仓，', chg());
        case 'rejection-signal-hard-invalidation': return positionResultCopy('硬失效防守优先于原基础档位，', `当前采用${position}%`, '；旧积分不能立即回补');
        case 'rejection-fresh-entry-hard-break': return positionResultCopy('本次新仓硬防守优先于原基础档位，', `最终采用${position}%`);
        case 'rejection-fresh-entry-downside':
        case 'rejection-fresh-entry-failure': return positionResultCopy('本次', `采用新仓防守档${position}%`, '，不按原计划继续扩大仓位');
        case 'rejection-triggered': {
            if (previousPosition === position) return positionResultCopy(`本次仍在利润保护上限内，${chg()}`);
            const previousTier = POSITION_STEPS.indexOf(previousPosition);
            return positionResultCopy(previousTier > 0 && POSITION_STEPS[previousTier - 1] === position
                ? '按利润保护规则降一档，' : '利润保护已生效，', chg());
        }
        case 'rejection-locked': return positionResultCopy('局部保护尚未解除，当前只获准', `保留${position}%`, '，旧积分不能直接回补仓位');
        case 'recovery-pending': return positionResultCopy('本日未获准恢复仓位，', chg());
        case 'profit-reclaim-reentry': return positionResultCopy('止盈收复确认建立新试探仓，', `策略参考仓位由0%提高至${position}%`, '，不沿用旧止盈保护');
        case 'profit-reclaim-hold': return positionResultCopy('止盈收复底仓仍守住max(冻结硬防守, MA20)，', `维持${position}%`);
        case 'rejection-delayed-pullback': return positionResultCopy('跨日回踩确认只恢复最多30%试探仓，不按清仓前的仓位回填；', `当前策略参考仓位为${position}%`);
        case 'rejection-recovering': return positionResultCopy(['new-entry', 'mature-profit-stale-reset'].includes(waveRejection.reentryRoute) && previousPosition === 0 && position > 0
                ? '新交易首次最多30%，按本轮新防守位独立管理风险，' : '风险解除后按分步恢复规则执行，', `当前策略参考仓位为${position}%`);
        case 'expiry-b11-takeover-add': return positionResultCopy('本次', `沿用${position}%确认仓档`, '，原30%轻仓是后续防守的下一档位');
        case 'expiry-b11-takeover-released': return positionResultCopy('本次', `降回${position}%轻仓`, '，保留仍符合观察条件的仓位');
        case 'b6-trend-add': return tierText(50, '确认仓');
        case 'multi-timeframe-probe': return positionResultCopy('本次仅', `开放${position}%底部试探仓`, '，不按确认仓或趋势仓执行');
        case 'stage-breakout-wait': return positionResultCopy('首次建仓资格尚未完整成立，当前为0%，不提前执行试探仓');
        case 'fresh-break-observation': return position > 0
            ? positionResultCopy('首破后不扩大仓位，', chg(), '，保留的部分只作观察')
            : positionResultCopy('首破当天已无获准保留的仓位，', chg(), '，不是仍持有观察仓');
        case 'wave-regime-cap': return positionResultCopy(`本次实际生效的环境防守上限为${decision.waveContext.appliedRegimeCap.limit}%，`, '最终采用该档', '，不扩大到更高仓位');
        case 'peak-reduction': return positionResultCopy('波峰防守只下调一档，', chg(), '，不是清仓');
        case 'peak-blocked-add': return positionResultCopy(`本次加仓未执行，${chg()}，没有减仓`);
        case 'holding-score-baseline': return positionResultCopy(`本轮沿用原${position}%持仓档位；当前积分只限制新增风险，不要求已有仓位退出`);
        case 'stage-trend-increase': return tierText(80, '趋势仓');
        case 'stage-entry-pullback': return positionResultCopy('本次只', `建立${position}%试探仓`, '，不按50%确认仓或80%趋势仓执行');
        case 'stage-entry-probe': return tierText(30, '试探仓');
        case 'stage-confirmation-increase': return tierText(position >= 50 || waveShortRepair.qualified ? 50 : 30, position >= 50 || waveShortRepair.qualified ? '确认仓' : '试探仓');
        case 'ma20-pullback-standalone-l3': return positionResultCopy('本次仅获准', `保留${position}%单日观察仓`, '，不能维持或恢复高档仓位');
        case 'ma20-pullback-extended': return positionResultCopy(`仅保留已有${position}%试探仓一天，不加仓，不恢复失效积分`);
        case 'ma20-pullback-extension-confirmed': return positionResultCopy(`本次只确认原${position}%试探仓继续持有，不是新买点，也不提高仓位`);
        case 'ma20-pullback-limited-hard': return positionResultCopy('有限防守观察只', `保留${position}%原仓位`, `${previousPosition > position ? `，原${previousPosition}%不得继续维持` : ''}，不恢复旧积分或增加风险`);
        case 'ma20-pullback-breakout': return positionResultCopy('本次仅', `保留${position}%单日回踩观察仓`, `${previousPosition > position ? `，原${previousPosition}%不得继续维持` : ''}，不扩大仓位`);
        case 'ma20-pullback-observation': return positionResultCopy('本次只', `保留${position}%单日观察仓`, '，不按加仓档执行');
        case 'ma20-pullback-expired': return positionResultCopy(`${Number.isInteger(waveMA20PullbackObservation.extensionDay) ? '补充' : '回踩'}观察已结束，不再保留原观察仓位；`, chg());
        case 'expiry-handoff-trend-washout': return positionResultCopy('本次获准', `保留${position}%洗盘观察仓`, '，不恢复到期积分，也不扩大仓位');
        case 'expiry-handoff': return positionResultCopy('本次仅', `保留${position}%单日防守观察仓`, '，不按新的确认仓执行');
        case 'expiry-handoff-expired': return positionResultCopy(`到期防守观察已结束（已观察${getWaveExpiryObservationFailureContext(waveExpiryHandoff, meta, decision?.exit).observedDays}个交易日）；`, chg());
        case 'wave-entry-blocked': return positionResultCopy('本次没有获准建立第一笔仓位，策略继续空仓，参考仓位为0%');
        default: return null; // 普通动作及背景提示沿用实际仓位路径。
    }
}
