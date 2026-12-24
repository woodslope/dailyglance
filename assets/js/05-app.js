/* DailyGlance [5] - split from dailyglance.html. Keep classic script order. */
// ==========================================
// [5] 交互与生命周期 (Events & Lifecycle)
// ==========================================

function calculateBacktestSummary(full, options = {}) {
    const initialCapital = options.initialCapital || 10000;
    const costRate = options.costRate ?? 0.001;
    const startIdx = Math.max(1, options.startIdx ?? 60);
    const delayBars = Math.max(1, Number(options.delayBars) || 1);
    const executionPriceMode = options.executionPriceMode === 'next-open' ? 'next-open' : 'close';
    const minimumTradesForWinRate = Math.max(1, Number(options.minimumTradesForWinRate) || 30);
    const hasReplayBars = full.length > startIdx;
    let capital = initialCapital, peakCapital = initialCapital, maxDrawdown = 0;
    let benchmarkCapital = initialCapital * (1 - (hasReplayBars ? costRate : 0));
    let benchmarkPeak = initialCapital, benchmarkMaxDrawdown = hasReplayBars ? costRate : 0;
    const effectiveDecision = index => {
        const signalIndex = Math.max(0, index - delayBars);
        return { signalIndex, decision:full[signalIndex]?._decision || null };
    };
    let prevAdv = hasReplayBars ? (effectiveDecision(startIdx - 1).decision?.position || 0) : 0;
    const initialPosition = prevAdv;
    const initialPositionCost = initialCapital * (initialPosition / 100) * costRate;
    capital -= initialPositionCost;
    maxDrawdown = initialPositionCost / initialCapital;
    // 以区间前一根收盘价承接期初仓位；收益计入区间，但不伪造完整交易样本。
    let carriedPositionOpen = initialPosition > 0, carriedPositionClosed = false;
    let entryCapital = 0, winCount = 0, totalTrades = 0;
    const trades = [], closedTradeReturns = [];

    const isLockedLimitBar = (bar, prevBar, direction) => {
        const open = Number(bar?.open), high = Number(bar?.high), low = Number(bar?.low);
        const close = Number(bar?.close), prevClose = Number(prevBar?.close);
        if (![open, high, low, close, prevClose].every(Number.isFinite) || prevClose <= 0 || high !== low) return false;
        const moveRatio = (close - prevClose) / prevClose;
        return direction > 0 ? moveRatio >= 0.045 : moveRatio <= -0.045;
    };

    if (executionPriceMode === 'next-open') {
        let pendingOrder = null;
        for (let i = startIdx; i < full.length; i++) {
            const item = full[i], prev = full[i - 1], decision = item?._decision;
            if (!item || !prev || !decision) continue;

            const effective = effectiveDecision(i);
            const targetPosition = effective.decision?.position ?? prevAdv;
            if (!pendingOrder && targetPosition !== prevAdv) {
                pendingOrder = {
                    signalIndex: effective.signalIndex,
                    signalDate: full[effective.signalIndex]?.date || '',
                    action: effective.decision?.simpleAction || '仓位调整',
                    targetPosition
                };
            } else if (pendingOrder && targetPosition !== pendingOrder.targetPosition) {
                pendingOrder = targetPosition === prevAdv ? null : {
                    signalIndex: effective.signalIndex,
                    signalDate: full[effective.signalIndex]?.date || '',
                    action: effective.decision?.simpleAction || '仓位调整',
                    targetPosition
                };
            }

            const hasValidOpen = Number.isFinite(Number(item.open)) && Number(item.open) > 0 && Number(prev.close) > 0;
            if (hasValidOpen) {
                const overnightRet = (Number(item.open) - Number(prev.close)) / Number(prev.close);
                if (prevAdv > 0) capital *= 1 + overnightRet * (prevAdv / 100);
                benchmarkCapital *= 1 + overnightRet;
                if (capital > peakCapital) peakCapital = capital;
                const openDd = (peakCapital - capital) / peakCapital;
                if (openDd > maxDrawdown) maxDrawdown = openDd;
                if (benchmarkCapital > benchmarkPeak) benchmarkPeak = benchmarkCapital;
                const benchOpenDd = (benchmarkPeak - benchmarkCapital) / benchmarkPeak;
                if (benchOpenDd > benchmarkMaxDrawdown) benchmarkMaxDrawdown = benchOpenDd;

                if (pendingOrder && pendingOrder.targetPosition !== prevAdv) {
                    const direction = pendingOrder.targetPosition - prevAdv;
                    if (!isLockedLimitBar(item, prev, direction)) {
                        const effectivePosition = pendingOrder.targetPosition;
                        const turnover = Math.abs(effectivePosition - prevAdv) / 100;
                        const capitalBeforeCost = capital;
                        const cost = capital * turnover * costRate;
                        if (cost > 0) capital -= cost;

                        trades.push({
                            signalDate: pendingOrder.signalDate,
                            executionDate: item.date,
                            action: pendingOrder.action,
                            posFrom: prevAdv,
                            posTo: effectivePosition,
                            price: Number(item.open),
                            cost
                        });

                        if (prevAdv === 0 && effectivePosition > 0) {
                            entryCapital = capitalBeforeCost;
                        } else if (effectivePosition === 0 && prevAdv > 0) {
                            if (carriedPositionOpen) {
                                carriedPositionOpen = false;
                                carriedPositionClosed = true;
                            } else if (entryCapital > 0) {
                                totalTrades++;
                                const tradeRet = (capital - entryCapital) / entryCapital;
                                closedTradeReturns.push(tradeRet);
                                if (tradeRet > 0) winCount++;
                            }
                            entryCapital = 0;
                        }

                        if (capital > peakCapital) peakCapital = capital;
                        const postCostDd = (peakCapital - capital) / peakCapital;
                        if (postCostDd > maxDrawdown) maxDrawdown = postCostDd;
                        prevAdv = effectivePosition;
                        pendingOrder = null;
                    }
                }

                const intradayRet = (Number(item.close) - Number(item.open)) / Number(item.open);
                if (prevAdv > 0) capital *= 1 + intradayRet * (prevAdv / 100);
                benchmarkCapital *= 1 + intradayRet;
            } else {
                if (prevAdv > 0 && Number(prev.close) > 0) {
                    const dailyRet = (item.close - prev.close) / prev.close;
                    capital *= 1 + dailyRet * (prevAdv / 100);
                }
                if (prev.close > 0) benchmarkCapital *= 1 + ((item.close - prev.close) / prev.close);
                if (pendingOrder && pendingOrder.targetPosition !== prevAdv) {
                    const effectivePosition = pendingOrder.targetPosition;
                    const turnover = Math.abs(effectivePosition - prevAdv) / 100;
                    const capitalBeforeCost = capital;
                    const cost = capital * turnover * costRate;
                    if (cost > 0) capital -= cost;
                    trades.push({
                        signalDate: pendingOrder.signalDate,
                        executionDate: item.date,
                        action: pendingOrder.action,
                        posFrom: prevAdv,
                        posTo: effectivePosition,
                        price: item.close,
                        cost
                    });
                    if (prevAdv === 0 && effectivePosition > 0) {
                        entryCapital = capitalBeforeCost;
                    } else if (effectivePosition === 0 && prevAdv > 0) {
                        if (carriedPositionOpen) {
                            carriedPositionOpen = false;
                            carriedPositionClosed = true;
                        } else if (entryCapital > 0) {
                            totalTrades++;
                            const tradeRet = (capital - entryCapital) / entryCapital;
                            closedTradeReturns.push(tradeRet);
                            if (tradeRet > 0) winCount++;
                        }
                        entryCapital = 0;
                    }
                    prevAdv = effectivePosition;
                    pendingOrder = null;
                }
            }

            if (capital > peakCapital) peakCapital = capital;
            const dd = (peakCapital - capital) / peakCapital;
            if (dd > maxDrawdown) maxDrawdown = dd;
            if (benchmarkCapital > benchmarkPeak) benchmarkPeak = benchmarkCapital;
            const benchmarkDd = (benchmarkPeak - benchmarkCapital) / benchmarkPeak;
            if (benchmarkDd > benchmarkMaxDrawdown) benchmarkMaxDrawdown = benchmarkDd;
        }
    } else {
        for(let i = startIdx; i < full.length; i++) {
            const item = full[i], prev = full[i-1], decision = item?._decision;
            if (!item || !prev || !decision) continue;

            if (prevAdv > 0) {
                const dailyRet = (item.close - prev.close) / prev.close;
                capital = capital * (1 + dailyRet * (prevAdv / 100));
            }
            if (prev.close > 0) benchmarkCapital *= 1 + ((item.close - prev.close) / prev.close);

            if(capital > peakCapital) peakCapital = capital;
            const dd = (peakCapital - capital) / peakCapital;
            if(dd > maxDrawdown) maxDrawdown = dd;
            if(benchmarkCapital > benchmarkPeak) benchmarkPeak = benchmarkCapital;
            const benchmarkDd = (benchmarkPeak - benchmarkCapital) / benchmarkPeak;
            if(benchmarkDd > benchmarkMaxDrawdown) benchmarkMaxDrawdown = benchmarkDd;

            const effective = effectiveDecision(i);
            const effectivePosition = effective.decision?.position || 0;
            if (effectivePosition !== prevAdv) {
                const turnover = Math.abs(effectivePosition - prevAdv) / 100;
                const capitalBeforeCost = capital;
                const cost = capital * turnover * costRate;
                if (cost > 0) capital -= cost;

                trades.push({
                    signalDate: full[effective.signalIndex]?.date || '',
                    executionDate: item.date,
                    action: effective.decision?.simpleAction || '仓位调整',
                    posFrom: prevAdv,
                    posTo: effectivePosition,
                    price: item.close,
                    cost
                });

                if (prevAdv === 0 && effectivePosition > 0) {
                    entryCapital = capitalBeforeCost;
                } else if (effectivePosition === 0 && prevAdv > 0) {
                    if (carriedPositionOpen) {
                        carriedPositionOpen = false;
                        carriedPositionClosed = true;
                    } else if (entryCapital > 0) {
                        totalTrades++;
                        const tradeRet = (capital - entryCapital) / entryCapital;
                        closedTradeReturns.push(tradeRet);
                        if (tradeRet > 0) winCount++;
                    }
                    entryCapital = 0;
                }

                if(capital > peakCapital) peakCapital = capital;
                const postCostDd = (peakCapital - capital) / peakCapital;
                if(postCostDd > maxDrawdown) maxDrawdown = postCostDd;
            }
            prevAdv = effectivePosition;
        }
    }

    const strategyReturn = (capital - initialCapital) / initialCapital * 100;
    const benchmarkReturn = (benchmarkCapital - initialCapital) / initialCapital * 100;
    return {
        capital,
        initialPosition,
        initialPositionCost,
        carriedPositionClosed,
        ret: strategyReturn.toFixed(2),
        benchmarkRet: benchmarkReturn.toFixed(2),
        excessRet: (strategyReturn - benchmarkReturn).toFixed(2),
        maxDrawdown: (maxDrawdown * 100).toFixed(2),
        benchmarkMaxDrawdown: (benchmarkMaxDrawdown * 100).toFixed(2),
        winRate: totalTrades > 0 ? ((winCount / totalTrades) * 100).toFixed(1) : '0.0',
        winRateQualified: totalTrades >= minimumTradesForWinRate,
        minimumTradesForWinRate,
        winCount,
        totalTrades,
        trades,
        closedTradeReturns,
        costRate,
        delayBars,
        executionPriceMode,
        startIdx,
        sampleDays: Math.max(0, full.length - startIdx),
        startDate: full[startIdx]?.date || '',
        endDate: full[full.length - 1]?.date || '',
        openPositionAtEnd: prevAdv > 0
    };
}

async function runBacktest() {
    if(state.mode !== 'stock' || !state.id) return customAlert("请先选择并查看一只具体的股票后再运行回测。");
    
    const confirmedFull = state.rawData[state.id]; 
    if(!confirmedFull || confirmedFull.length < 100) return customAlert("历史数据不足，无法生成可信的历史回放。");
    
    const prevPeriod = state.period; 
    showLoading("正在生成历史回放...");

    try {
        if (state.period !== 'daily') { 
            state.period = 'daily'; 
            markIndicatorsDirty(); 
        }
        
        await ensureCurrentCalculation();
        await new Promise(r => setTimeout(r, 100)); 
        const activeDaily = typeof getActiveData === 'function' ? getActiveData() : confirmedFull;
        const replaySeries = (Array.isArray(activeDaily) && activeDaily.length >= confirmedFull.length)
            ? activeDaily.filter(bar => bar && !bar._isLive)
            : confirmedFull;
        const full = replaySeries.length >= 100 && replaySeries.every(bar => bar?._decision)
            ? replaySeries
            : confirmedFull;
        
        const summary = calculateBacktestSummary(full, {
            startIdx: 60,
            costRate: 0.001,
            delayBars: 1,
            executionPriceMode: 'next-open'
        });
        const { ret, benchmarkRet, excessRet, winRate, maxDrawdown: md, benchmarkMaxDrawdown, winCount, totalTrades, trades } = summary;
        
        hideLoading();
        
        let tradeRows = [...trades].reverse().map(t => {
            const colorClass = t.posTo > t.posFrom ? 'text-bull' : 'text-bear';
            return `
                <div class="backtest-trade-row mono">
                    <span class="text-dim backtest-trade-signal">信号 ${escapeHTML(t.signalDate)}</span>
                    <span class="${colorClass} backtest-trade-action">${t.action.substring(0, 4)}</span>
                    <span class="text-main backtest-trade-execution">执行 ${escapeHTML(t.executionDate)}</span>
                    <span class="text-dim backtest-trade-position">${t.posFrom}%➔${t.posTo}%</span>
                </div>
            `;
        }).join('');
        
        const tradeListHtml = trades.length > 0 
            ? `<div class="backtest-trade-list">${tradeRows}</div>`
            : '<div class="text-dim backtest-trade-empty">区间内无调仓动作</div>';

        const reportHtml = `
            <div class="mono text-main backtest-report-title">
                历史回放: ${state.stockId}
            </div>
            <div class="text-dim backtest-report-meta">
                基于「${state.strategy}」${summary.startDate} 至 ${summary.endDate} 的 ${summary.sampleDays} 根日线；信号确认后按次一交易日开盘价模拟调仓（一字涨跌停顺延），单边成本 ${(summary.costRate * 100).toFixed(2)}%
            </div>
            <div class="backtest-metric-grid">
                <div class="terminal-block backtest-metric-card">
                    <div class="text-dim backtest-metric-label">策略收益</div>
                    <div class="mono ${ret >= 0 ? 'text-bull' : 'text-bear'} backtest-metric-value">${ret > 0 ? '+' : ''}${ret}%</div>
                </div>
                <div class="terminal-block backtest-metric-card">
                    <div class="text-dim backtest-metric-label">买入持有收益</div>
                    <div class="mono ${benchmarkRet >= 0 ? 'text-bull' : 'text-bear'} backtest-metric-value">${benchmarkRet > 0 ? '+' : ''}${benchmarkRet}%</div>
                </div>
                <div class="terminal-block backtest-metric-card">
                    <div class="text-dim backtest-metric-label">超额收益</div>
                    <div class="mono ${excessRet >= 0 ? 'text-bull' : 'text-bear'} backtest-metric-value">${excessRet > 0 ? '+' : ''}${excessRet}%</div>
                </div>
                <div class="terminal-block backtest-metric-card">
                    <div class="text-dim backtest-metric-label">最大回撤</div>
                    <div class="mono text-main backtest-metric-value">${md}%</div>
                    <div class="text-dim backtest-metric-note">买入持有 ${benchmarkMaxDrawdown}%</div>
                </div>
                <div class="terminal-block backtest-metric-card backtest-sample-card">
                    <div class="text-dim backtest-metric-label">完整交易样本</div>
                    <div class="backtest-sample-row">
                        <div class="mono ${summary.winRateQualified ? 'text-info' : 'text-dim'} backtest-win-rate">${summary.winRateQualified ? `${winRate}%` : '样本不足'}</div>
                        <div class="text-dim backtest-sample-note">${totalTrades} 次完整交易结算，获利 ${winCount} 次；${summary.openPositionAtEnd ? '期末仍有未平仓仓位' : '期末无未平仓仓位'}</div>
                    </div>
                </div>
            </div>
            ${tradeListHtml}
            <div class="text-dim backtest-boundary-note">
                注：收益按实际仓位比例滚动计算，买入持有基准按同区间满仓持有并计入一次入场成本。${summary.initialPosition > 0 ? `期初承接 ${summary.initialPosition}% 仓位，以区间前一根收盘价为基准，已扣除 ${summary.initialPositionCost.toFixed(2)} 元入场成本；该笔跨区间持仓的收益计入区间收益，但不计入完整交易和胜率。` : '区间从空仓开始。'}完整交易盈亏包含建仓、调仓和清仓成本。未完整模拟涨跌停无法成交、盘中滑点、冲击成本和 T+1 约束。日线主图上的 B、S 和“+/−”标在模型作出决策的当天，对应记录里的“信号”日期。“执行”是回放模拟调仓的日期，不是账户实际成交记录。
            </div>
        `;
        
        await customAlert(reportHtml, true);
    } catch(e) { 
        hideLoading(); 
        await customAlert('回测失败：' + (e.message || e)); 
    } finally { 
        if (state.period !== prevPeriod) { 
            state.period = prevPeriod; 
            markIndicatorsDirty(); 
            await ensureCurrentCalculation();
            draw(); 
            safeUpdateSidebar(); 
        } 
    }
}

function searchLocalStocks(q) { 
    const qt = q.toLowerCase(); 
    return STOCK_DATABASE
        .concat(stockCache.filter(s => !STOCK_DATABASE.some(b => b.Code === (s.Code || s.code))))
        .map(s => {
            const target = normalizeSecurityTarget(s);
            return { Code: target.code, Name: target.name, QuoteID: target.secid, Type: target.type, TencentSymbol: target.tencentSymbol };
        })
        .filter(s => s.Name.toLowerCase().includes(qt) || s.Code.includes(qt)); 
}

function jsonpSearchEastmoney(query) {
    const cb = 'em_search_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
    const url = `https://searchadapter.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=${STOCK_TOKEN}&cb=${cb}`;
    return requestJsonp({url,id:'jq_'+cb,callback:cb,globals:[cb],timeoutMs:5000,parse:data => {
        const list = data?.QuotationCodeTable?.Data;
        return Array.isArray(list) ? list.filter(item => item && /^\d{6}$/.test(item.Code)).map(item => ({
            Code:item.Code,Name:item.Name || item.SecurityName || item.Code,QuoteID:item.QuoteID,
            Classify:item.Classify,SecurityTypeName:item.SecurityTypeName,SecurityType:item.SecurityType
        })) : (list === null ? [] : null);
    }});
}

function jsonpSearchSina(query) {
    const cb = 'sina_search_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
    const url = `https://suggest.sinajs.cn/suggest/type=11&key=${encodeURIComponent(query)}&callback=${cb}`;
    return requestJsonp({url,id:'jq_'+cb,callback:cb,globals:[cb],timeoutMs:5000,parse:data => {
        const list = data?.result?.items;
        return Array.isArray(list) ? list.filter(Boolean).map(item => ({Code:item.code,Name:item.name}))
            .filter(item => /^\d{6}$/.test(item.Code)) : (list === null ? [] : null);
    }});
}

async function jsonpSearch(query) {
    const res = await jsonpSearchEastmoney(query);
    if (res?.length) return res;
    const fallback = await jsonpSearchSina(query);
    return fallback?.length ? fallback : (res === null || fallback === null ? null : []);
}

let suggestTimer = null, suggestActiveIdx = -1, suggestSeq = 0;

function bindStockSearchInput(input) {
    if (!input) return;
    let composing = false;
    input.addEventListener('compositionstart', () => { composing = true; closeSuggestions(); });
    input.addEventListener('compositionend', () => { composing = false; onSearchInput(); });
    input.addEventListener('input', e => { if (!composing && !e.isComposing) onSearchInput(); });
    input.addEventListener('keydown', e => {
        // 部分手机在选字回车时先结束组合，再发送 keyCode 229。
        if (!composing && !e.isComposing && e.keyCode !== 229) onSearchKeydown(e);
    });
}

function onSearchInput() {
    closeSuggestions();
    suggestTimer = setTimeout(fetchSuggestions, 200);
}

function closeSuggestions() {
    clearTimeout(suggestTimer);
    ++suggestSeq; // 即使输入值未变，关闭前发出的查询也不能重新展开列表。
    const el = document.getElementById('stockSuggest');
    if (el) {
        el.style.display = 'none';
        el.innerHTML = '';
    }
    const inp = document.getElementById('stockSearchInput');
    if (inp) {
        inp.setAttribute?.('aria-expanded', 'false');
        inp.removeAttribute?.('aria-activedescendant');
    }
    suggestActiveIdx = -1;
}

function fetchSuggestions() {
    return searchAndShowInSuggest(document.getElementById('stockSearchInput')?.value);
}

let activeSuggestRequest = null;
async function searchAndShowInSuggest(q) {
    clearTimeout(suggestTimer);
    const input = document.getElementById('stockSearchInput');
    const container = document.getElementById('stockSuggest');
    const query = String(q || '').trim();
    if (!input || !container || !query) { closeSuggestions(); return; }
    if (activeSuggestRequest?.query === query && activeSuggestRequest.seq === suggestSeq) return activeSuggestRequest.promise;
    const seq = ++suggestSeq;
    const local = searchLocalStocks(query).slice(0, 20);
    renderSuggest(container, local, local.length ? '正在补充在线结果…' : '正在搜索…');
    const promise = jsonpSearch(query);
    activeSuggestRequest = { query, seq, promise };
    try {
        const online = await promise;
        if (seq !== suggestSeq || input.value.trim() !== query) return;
        // 保持本地候选在原位，线上补充名称、类型与未命中的标的。
        const matches = new Map(local.map(item => [item.QuoteID || item.Code, item]));
        for (const item of (online || []).slice(0, 20)) {
            const target = normalizeSecurityTarget(item);
            const key = target.secid || target.code;
            matches.set(key, { ...matches.get(key), ...item });
        }
        const rows = Array.from(matches.values());
        const note = online === null ? (rows.length ? '在线搜索暂不可用，仅显示本地结果' : '在线搜索暂不可用，请稍后重试')
            : rows.length ? '' : '无匹配结果';
        renderSuggest(container, rows, note, suggestActiveIdx);
    } finally {
        if (activeSuggestRequest?.seq === seq) activeSuggestRequest = null;
    }
}

function renderSuggest(container, res, note = '', activeIndex = -1) {
    const entries = res.map(input => ({ target: normalizeSecurityTarget(input), isSupported: isSupportedWatchlistSecurity(input) }));
    container.innerHTML = entries.map(({ target, isSupported }, index) => {
        if (!isSupported) {
            return `
        <div id="stockSuggestOption${index}" class="stock-suggest-item is-unsupported" role="option" aria-selected="false">
            <span class="ss-name">${escapeHTML(target.name)}</span>
            <span class="ss-meta"><span class="ss-code mono">${escapeHTML(target.code)}</span><span class="ss-support">暂不支持</span></span>
        </div>
    `;
        }
        return `
        <div id="stockSuggestOption${index}" class="stock-suggest-item" role="option" aria-selected="false">
            <span class="ss-name">${escapeHTML(target.name)}</span>
            <span class="ss-code mono">${escapeHTML(target.code)}</span>
        </div>
    `;
    }).join('') + (note ? `<div class="stock-suggest-empty" role="status">${escapeHTML(note)}</div>` : '');
    container.querySelectorAll('.stock-suggest-item').forEach((option, index) => {
        const { target, isSupported } = entries[index];
        option.addEventListener('click', () => {
            if (!isSupported) return showUnsupportedSecurityNotice();
            selectSuggestItem(target.code, target.name, target.secid, target.type, target.tencentSymbol);
        });
    });
    container.style.display = 'block';
    const inp = document.getElementById('stockSearchInput');
    if (inp) {
        inp.setAttribute?.('aria-expanded', 'true');
        inp.removeAttribute?.('aria-activedescendant');
    }
    suggestActiveIdx = activeIndex < entries.length ? activeIndex : -1;
    if (suggestActiveIdx >= 0) {
        const option = container.querySelectorAll('.stock-suggest-item')[suggestActiveIdx];
        option.classList.add('active');
        option.setAttribute('aria-selected', 'true');
        inp?.setAttribute?.('aria-activedescendant', option.id);
    }
}

function showUnsupportedSecurityNotice() {
    showToast('暂不支持场外基金，请添加 A 股或交易所 ETF/LOF。', 'warn', 4000);
}

function selectSuggestItem(code, name, secid = '', type = '', tencentSymbol = '') {
    closeSuggestions();
    const i = document.getElementById('stockSearchInput');
    const target = normalizeSecurityTarget({ Code: code, Name: name, QuoteID: secid, type, tencentSymbol });
    const safeCode = target.code;
    
    if(i) i.value = '';
    if(!/^\d{6}$/.test(safeCode)) return;
    if(!isSupportedWatchlistSecurity({ Code: code, QuoteID: secid, type })) {
        showUnsupportedSecurityNotice();
        return;
    }
    
    const alreadyWatched = state.watchlist.some(s => s.code === safeCode);
    if(!alreadyWatched && state.watchlist.length >= SYS_CONFIG.WATCHLIST_LIMIT) {
        customAlert(`最多只能添加 ${SYS_CONFIG.WATCHLIST_LIMIT} 只自选股。`);
        return;
    }
    
    if(!STOCK_DATABASE.some(s => s.Code === safeCode) && !stockCache.some(s => (s.Code || s.code) === safeCode)) {
        stockCache.push({ Code: target.code, Name: target.name, QuoteID: target.secid, type: target.type, tencentSymbol: target.tencentSymbol });
        dbSet('stock_cache', stockCache);
    }
    selectStock(target.code, target.name, target.secid, target.type, target.tencentSymbol);
}

function onSearchKeydown(e) {
    const inp = document.getElementById('stockSearchInput');
    const sug = document.getElementById('stockSuggest');
    const items = sug ? sug.querySelectorAll('.stock-suggest-item') : [];
    
    if(e.key === 'Escape'){ closeSuggestions(); return; }
    
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); 
        if (!items.length) return;
        if (e.key === 'ArrowDown') {
            suggestActiveIdx = (suggestActiveIdx + 1) % items.length; 
        } else {
            suggestActiveIdx = (suggestActiveIdx - 1 + items.length) % items.length;
        }
        
        items.forEach((item, idx) => {
            const isActive = idx === suggestActiveIdx;
            item.setAttribute('aria-selected', String(isActive));
            if (isActive) {
                item.classList.add('active'); 
                item.scrollIntoView({ block: 'nearest' }); 
                inp.setAttribute?.('aria-activedescendant', item.id);
            } else {
                item.classList.remove('active'); 
            }
        }); 
        return;
    }
    
    if(e.key === 'Enter') { 
        e.preventDefault(); 
        if (suggestActiveIdx >= 0 && items && items.length > suggestActiveIdx) { 
            items[suggestActiveIdx].click(); 
            return; 
        }
        const q = inp.value.trim(); 
        if(q) searchAndShowInSuggest(q); 
    }
}

async function loadWatchlist() {
    const token=createWatchlistMutationToken();
    try { 
        const w = await dbGet('watchlist_list');
        if(!isDataTaskCurrent(token))return;
        const rawWatchlist = (w && w.data) || [];
        const normalized = rawWatchlist.map(stock => normalizeSecurityTarget(stock));
        const needsNormalization = JSON.stringify(normalized) !== JSON.stringify(rawWatchlist);
        state.watchlist = overlayPendingWatchlistMutations(normalized);
        if (needsNormalization) {
            try {
                await saveWatchlist();
            } catch(e) {}
        }
    } catch(e) {
        if(isDataTaskCurrent(token))state.watchlist=[];
    } 
}

const pendingWatchlistMutations = [];
let watchlistSaveQueue = Promise.resolve();
function overlayPendingWatchlistMutations(list) {
    const pendingRemove = new Set((state.watchlist || []).filter(row => row._pendingRemove).map(row => row.code));
    let rows = list;
    for (const entry of pendingWatchlistMutations) rows = applyStoredWatchlistMutation(rows,entry.operation);
    const currentByCode = new Map((state.watchlist || []).map(row => [row.code,row]));
    // 保留撤销回调引用和本页状态快照，不把UI私有字段写回数据库。
    return rows.map(row => {
        const current = currentByCode.get(row.code);
        const next = current ? Object.assign(current,row) : row;
        if (pendingRemove.has(row.code)) next._pendingRemove = true;
        return next;
    });
}
async function saveWatchlist(operation = { type:'normalize' }) {
    const token = createWatchlistMutationToken();
    const entry = { operation,token };
    pendingWatchlistMutations.push(entry);
    const save = async () => {
        if (!isDataTaskCurrent(token)) {
            const index=pendingWatchlistMutations.indexOf(entry);if(index>=0)pendingWatchlistMutations.splice(index,1);
            return;
        }
        let saved;
        try {
            saved = await mutateStoredWatchlist(operation,token);
        } catch (error) {
            if (!isDataTaskCurrent(token)) return;
            // 跨页新增可能在事务内才触及上限；恢复真实列表，不能假装已保存。
            const record = await dbGet('watchlist_list');
            if(!isDataTaskCurrent(token))return;
            if (Array.isArray(record?.data)) {
                const remaining = pendingWatchlistMutations.filter(item => item !== entry);
                let rows = record.data.map(normalizeSecurityTarget);
                for (const item of remaining) rows = applyStoredWatchlistMutation(rows,item.operation);
                state.watchlist = rows;
                renderWatchlist();
            }
            showToast(error.message || '自选修改未保存，请重试。','warn',4000);
            throw error;
        } finally {
            const index = pendingWatchlistMutations.indexOf(entry);
            if (index >= 0) pendingWatchlistMutations.splice(index,1);
        }
        if (!isDataTaskCurrent(token)) return;
        if (saved) state.watchlist = overlayPendingWatchlistMutations(saved);
        try { localStorage.setItem(SYS_CONFIG.WATCHLIST_SYNC_KEY, JSON.stringify({ owner:PAGE_SESSION_ID, at:Date.now() })); } catch(error) {}
    };
    const task = watchlistSaveQueue.then(save,save);
    watchlistSaveQueue = task.catch(() => {});
    return task;
}

let watchlistDragCode = '';
let watchlistDropTargetRow = null;
let watchlistRenderDeferred = false;

function clearWatchlistDropTargets() {
    if (watchlistDropTargetRow) {
        watchlistDropTargetRow.classList.remove('drag-before', 'drag-after');
        watchlistDropTargetRow = null;
        return;
    }
    document.querySelectorAll('#stockNavList .nav-list-item.drag-before, #stockNavList .nav-list-item.drag-after').forEach(item => {
        item.classList.remove('drag-before', 'drag-after');
    });
}

function clearWatchlistDragVisuals() {
    clearWatchlistDropTargets();
    document.querySelectorAll('#stockNavList .nav-list-item.is-dragging').forEach(item => {
        item.classList.remove('is-dragging');
    });
}

function startWatchlistDrag(event, code) {
    const stock = (state.watchlist || []).find(item => item.code === code);
    if (!stock || stock._pendingRemove) {
        event.preventDefault();
        return;
    }
    watchlistDragCode = code;
    clearWatchlistDragVisuals();
    const row = event.currentTarget?.closest?.('.nav-list-item');
    row?.classList?.add('is-dragging');
    if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', code);
        if (row && typeof event.dataTransfer.setDragImage === 'function') {
            event.dataTransfer.setDragImage(row, 18, Math.max(12, row.offsetHeight / 2));
        }
    }
    event.stopPropagation();
}

function updateWatchlistDragTarget(event, targetCode) {
    if (!watchlistDragCode) return;
    if (watchlistDragCode === targetCode) {
        clearWatchlistDropTargets();
        return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const row = event.currentTarget;
    const rect = row.getBoundingClientRect();
    if (watchlistDropTargetRow && watchlistDropTargetRow !== row) {
        watchlistDropTargetRow.classList.remove('drag-before', 'drag-after');
    }
    row.classList.remove('drag-before', 'drag-after');
    row.classList.add(event.clientY > rect.top + rect.height / 2 ? 'drag-after' : 'drag-before');
    watchlistDropTargetRow = row;
}

async function applyWatchlistOrder(nextWatchlist, operation) {
    const previousWatchlist = state.watchlist;
    state.watchlist = nextWatchlist;
    renderWatchlist();
    try {
        await saveWatchlist(operation);
    } catch(e) {
        state.watchlist = previousWatchlist;
        renderWatchlist();
        showToast('排序保存失败，请重试。', 'error');
    }
}

async function moveWatchlistItem(sourceCode, targetCode, insertAfter = false) {
    if (!sourceCode || sourceCode === targetCode) return false;
    const nextWatchlist = (state.watchlist || []).slice();
    const sourceIndex = nextWatchlist.findIndex(item => item.code === sourceCode);
    const originalTargetIndex = nextWatchlist.findIndex(item => item.code === targetCode);
    if (sourceIndex < 0 || originalTargetIndex < 0) return false;
    const [moved] = nextWatchlist.splice(sourceIndex, 1);
    let targetIndex = nextWatchlist.findIndex(item => item.code === targetCode);
    if (insertAfter) targetIndex += 1;
    nextWatchlist.splice(targetIndex, 0, moved);
    await applyWatchlistOrder(nextWatchlist, { type:'move', sourceCode, targetCode, insertAfter });
    return true;
}

async function dropWatchlistItem(event, targetCode) {
    event.preventDefault();
    event.stopPropagation();
    const sourceCode = watchlistDragCode || event.dataTransfer?.getData('text/plain') || '';
    const row = event.currentTarget;
    const rect = row.getBoundingClientRect();
    const insertAfter = event.clientY > rect.top + rect.height / 2;
    watchlistDragCode = '';
    clearWatchlistDragVisuals();
    await moveWatchlistItem(sourceCode, targetCode, insertAfter);
}

function finishWatchlistDrag() {
    watchlistDragCode = '';
    clearWatchlistDragVisuals();
    if (watchlistRenderDeferred) {
        watchlistRenderDeferred = false;
        scheduleWatchlistRender();
    }
}

async function handleWatchlistDragKeydown(event, code) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    const sourceIndex = (state.watchlist || []).findIndex(item => item.code === code);
    const offset = event.key === 'ArrowUp' ? -1 : 1;
    const target = state.watchlist[sourceIndex + offset];
    if (!target) return;
    await moveWatchlistItem(code, target.code, offset > 0);
    document.querySelector(`#stockNavList .wl-drag-handle[data-code="${code}"]`)?.focus?.();
}

function handleWatchlistSelectKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget?.click?.();
}

function getSupportedWatchlistTargets() {
    return (state.watchlist || [])
        .map(stock => normalizeSecurityTarget(stock))
        .filter(target => isSupportedWatchlistSecurity(target));
}

function getSupportedWatchlistFallback(startIndex = 0) {
    const list = state.watchlist || [];
    const supportedAtOrAfter = list.slice(startIndex).find(stock => isSupportedWatchlistSecurity(normalizeSecurityTarget(stock)));
    if (supportedAtOrAfter) return normalizeSecurityTarget(supportedAtOrAfter);
    const supportedBefore = list.slice(0, startIndex).reverse().find(stock => isSupportedWatchlistSecurity(normalizeSecurityTarget(stock)));
    return supportedBefore ? normalizeSecurityTarget(supportedBefore) : null;
}

let watchlistCrossPageSyncStarted = false;
function initWatchlistCrossPageSync() {
    if (watchlistCrossPageSyncStarted || typeof window.addEventListener !== 'function') return;
    watchlistCrossPageSyncStarted = true;
    window.addEventListener('storage', async event => {
        if (event.key !== SYS_CONFIG.WATCHLIST_SYNC_KEY || !event.newValue) return;
        try {
            const payload = JSON.parse(event.newValue);
            if (payload?.owner === PAGE_SESSION_ID) return;
        } catch(e) {}
        await loadWatchlist();
        renderWatchlist();
        if (state.mode !== 'stock' || !state.stockId) return;
        const activeStock = state.watchlist.find(stock => stock.code === state.stockId);
        if (activeStock && isSupportedWatchlistSecurity(normalizeSecurityTarget(activeStock))) return;
        const next = getSupportedWatchlistFallback();
        if (next) {
            selectStock(next.code, next.name, next.secid, next.type, next.tencentSymbol);
        } else {
            showEmptyWatchlistView();
        }
    });
}

const WATCHLIST_STATUS_META = {
    candidate: { label: '入场' },
    hold: { label: '持仓' },
    observe: { label: '观察' },
    defend: { label: '防守' },
    pending: { label: '同步' }
};

let watchlistRenderRAF = 0;
let watchlistRenderShouldMarkRefresh = false;
let watchlistRenderRefreshTxn = null;
let watchlistSnapshotFlushHandle = 0;
const watchlistSnapshotQueue = new Map();
let watchlistSnapshotBatchDepth = 0;
let watchlistSnapshotQueueWaiters = [];
let watchlistDataRefreshInFlight = null;
let sidebarRealtimeInFlight = null;
let sidebarRealtimeBatchSeq = 0;

function getWatchlistNoviceActionText(decision) {
    if (!decision) return '';
    const action = decision.simpleAction || '';
    const position = Number(decision.position) || 0;
    const prevAdv = Number.isFinite(Number(decision.prevAdv)) ? Number(decision.prevAdv) : null;
    const exitLevel = decision.exit?.level || '无明确离场';
    const riskFlags = decision.risk?.flags || [];
    const isProfitTakeExit = position === 0 && (decision.waveHighProfitBlowoffExit?.applied === true
        || (decision.waveRejectionProtection?.eventType === 'mature_profit_rejection'
            && decision.waveRejectionProtection?.status === 'triggered'));
    if (isProfitTakeExit) return '止盈离场';
    const hasCriticalExit = ['清仓防守', '强离场'].includes(exitLevel) || ['清仓离场', '执行离场', '规避风险'].includes(action);

    if (prevAdv !== null && prevAdv >= 0 && position !== prevAdv) {
        if (position === 0) return '离场观察';
        if (prevAdv === 0) return position <= 30 ? '轻仓建仓' : '确认建仓';
        return position > prevAdv ? '提高仓位' : '降低仓位';
    }
    if (['轻仓建仓', '积极建仓'].includes(action)) return position <= 30 ? '轻仓建仓' : '确认建仓';
    if (['缓慢加仓', '顺势加仓'].includes(action)) return '提高仓位';
    if (action === '防守减仓') return '降低仓位';
    if (['清仓离场', '执行离场'].includes(action)) return '离场观察';

    if (hasCriticalExit || (position === 0 && action === '规避风险')) {
        return position === 0 ? '空仓观望' : '优先防守';
    }
    if (position === 0) return '暂时不买';
    if (position <= 30) return action === '谨慎持有' || riskFlags.length ? '谨慎持有' : '轻仓观察';
    if (action === '谨慎持有' || riskFlags.length) return '谨慎持有';
    return '继续持有';
}

function buildWatchlistStatus(meta, decision, toneClass) {
    const rawAction = decision?.simpleAction || '';
    const noviceAction = getWatchlistNoviceActionText(decision);
    const actionText = noviceAction ? `策略：${noviceAction}` : (rawAction || meta.label);
    const detail = rawAction
        ? `来源：右侧每日结论同一策略结果；原始策略动作：${rawAction}。`
        : '来源：右侧每日结论同一策略结果。';
    return { ...meta, action: actionText, rawAction, toneClass, detail };
}

function resolveWatchlistStatus(decision) {
    if (!decision) return { ...WATCHLIST_STATUS_META.pending, action: '信号待同步', toneClass: 'tone-dim' };

    const action = decision.simpleAction || '';
    const toneClass = decision.simpleColorClass ? decision.simpleColorClass.replace('text-', 'tone-') : 'tone-dim';
    if (['轻仓建仓', '积极建仓', '缓慢加仓', '顺势加仓'].includes(action)) {
        return buildWatchlistStatus(WATCHLIST_STATUS_META.candidate, decision, toneClass);
    }
    if (['轻仓持有', '积极持有', '顺势抱单'].includes(action)) {
        return buildWatchlistStatus(WATCHLIST_STATUS_META.hold, decision, toneClass);
    }
    if (['防守减仓', '执行离场', '清仓离场', '规避风险'].includes(action)) {
        return buildWatchlistStatus(WATCHLIST_STATUS_META.defend, decision, toneClass);
    }
    if (['持币观望', '谨慎持有'].includes(action)) {
        return buildWatchlistStatus(WATCHLIST_STATUS_META.observe, decision, toneClass);
    }
    return buildWatchlistStatus(WATCHLIST_STATUS_META.observe, decision, toneClass);
}

function buildWatchlistPositionChange(full) {
    if (!Array.isArray(full) || full.length < 2) return null;

    const currentRow = full[full.length - 1];
    const previousRow = full[full.length - 2];
    if (!hasCurrentWatchlistDecision(currentRow) || !hasCurrentWatchlistDecision(previousRow)) return null;

    const currentPosition = Number(currentRow._decision.position);
    const previousPosition = Number(previousRow._decision.position);
    const positionChanged = Number.isFinite(currentPosition) &&
        Number.isFinite(previousPosition) &&
        currentPosition !== previousPosition;

    return positionChanged ? `${previousPosition}%→${currentPosition}%` : null;
}

function hasWatchlistPositionChangeContext(full) {
    if (!Array.isArray(full) || full.length < 2) return true;
    return hasCurrentWatchlistDecision(full[full.length - 1]) && hasCurrentWatchlistDecision(full[full.length - 2]);
}

function setWatchlistStatusSnapshot(code, status) {
    const item = state.watchlist.find(stock => stock.code === code);
    if (item) item._navStatus = status || null;
}

function scheduleWatchlistRender(options = {}) {
    if (options.markRefresh) {
        watchlistRenderShouldMarkRefresh = true;
        watchlistRenderRefreshTxn = options.refreshTxn || beginRefreshTransaction('leftList', { source: 'watchlist-render' });
    }
    if (watchlistRenderRAF) return;
    watchlistRenderRAF = requestAnimationFrame(() => {
        watchlistRenderRAF = 0;
        const shouldMarkRefresh = watchlistRenderShouldMarkRefresh;
        const refreshTxn = watchlistRenderRefreshTxn;
        watchlistRenderShouldMarkRefresh = false;
        watchlistRenderRefreshTxn = null;
        if (watchlistDragCode) {
            watchlistRenderDeferred = true;
            if (shouldMarkRefresh) {
                watchlistRenderShouldMarkRefresh = true;
                watchlistRenderRefreshTxn = refreshTxn;
            }
            return;
        }
        if (state.mode === 'stock') {
            renderWatchlist();
            if (shouldMarkRefresh) markLeftListRefreshForActiveTab(refreshTxn, { area: 'stock-list' });
        }
    });
}

function getWatchlistBarSignature(full) {
    const last = full?.[full.length - 1];
    if (!last) return '';
    return `${last.date || ''}|${last.open ?? ''}|${last.high ?? ''}|${last.low ?? ''}|${last.close ?? ''}|${last.vol ?? ''}|${last._isLive ? (last.quoteTime || 'live') : 'confirmed'}`;
}

function applyWatchlistDecisionSnapshot(code, decision, date, full = null) {
    const status = resolveWatchlistStatus(decision);
    const positionChange = buildWatchlistPositionChange(full);
    const barSig = getWatchlistBarSignature(full);
    setWatchlistStatusSnapshot(code, { ...status, positionChange, strategy: state.strategy, date: date || '', barSig });
}

function primeWatchlistStatusSnapshot(code, date) {
    const item = state.watchlist.find(stock => stock.code === code);
    if (!item) return;
    if (item._navStatus && item._navStatus.strategy === state.strategy) {
        const nextDate = date || item._navStatus.date || '';
        const dateChanged = !!(item._navStatus.date && nextDate && item._navStatus.date !== nextDate);
        item._navStatus = { ...item._navStatus, positionChange: dateChanged ? null : item._navStatus.positionChange, date: nextDate };
        return;
    }
    setWatchlistStatusSnapshot(code, { ...WATCHLIST_STATUS_META.pending, action: '信号同步中', toneClass: 'tone-dim', strategy: state.strategy, date: date || '' });
}

function hasCurrentWatchlistDecision(row) {
    const waveStockDaily = state.strategy === '波段抄底型';
    return !!(row?._decision
        && row._strategy === state.strategy
        && row._signalVersion === SIGNAL_VERSION
        && (typeof isCurrentDecisionGovernanceVersion !== 'function'
            || isCurrentDecisionGovernanceVersion(row._decision, { waveStockDaily })));
}

function getLatestDecisionFromData(full) {
    const last = full?.[full.length - 1];
    if (hasCurrentWatchlistDecision(last)) {
        return last._decision;
    }
    return null;
}

function computeWatchlistDecisionSnapshot(full, code) {
    const steps = computeWatchlistSnapshotSteps(full, code);
    let result;
    do { result = steps.next(); } while (!result.done);
    return result.value;
}

async function computeWatchlistDecisionSnapshotAsync(full, code) {
    if (!full || full.length < 60) return null;
    const owner = state;
    const selectionSeq = globalSelectionSeq;
    const taskState = { ...owner };
    const sourceId = normalizeSecurityTarget(owner.watchlist.find(stock => stock.code === code) || { code }).secid;
    const rawSource = owner.rawData[sourceId];
    const liveSource = owner.liveBars[sourceId];
    const guard = createCalculationInputGuard(codeToSecid(code),'daily',owner.strategy,full);
    const ownerCurrent = () => globalSelectionSeq === selectionSeq && owner.strategy === taskState.strategy
        && owner.watchlist.some(stock => stock.code === code)
        && owner.rawData[sourceId] === rawSource && owner.liveBars[sourceId] === liveSource;
    const isCurrent = () => state === owner && ownerCurrent();
    const clearOwnInvalidRows = () => {
        // 活跃主图已经接管相同数组时，不清理另一个写者的结果。
        if (!activeIndicatorUpdate || activeIndicatorUpdate.full !== full) clearCancelledCalculationRows(full);
    };
    const canCommit = () => {
        if (!ownerCurrent()) return false;
        if (!isCalculationInputCurrent(guard,true)) { clearOwnInvalidRows();return false; }
        return true;
    };
    const steps = computeWatchlistSnapshotSteps(full,code,12,canCommit);
    // 每个时间片仅临时使用本任务的指标上下文；让出页面前恢复主应用状态。
    const run = method => {
        const current = state;
        state = taskState;
        try { return steps[method](); } finally { state = current; }
    };
    try {
        while (isCurrent() && isCalculationInputCurrent(guard)) {
            const result = run('next');
            if (result.done) return result.value;
            await yieldCalculationTurn();
        }
        if (isCurrent() && !isCalculationInputCurrent(guard)) clearOwnInvalidRows();
        return null;
    } finally { run('return'); }
}

function* computeWatchlistSnapshotSteps(full, code, sliceMs = 0, canCommit = null) {
    if (!full || full.length < 60) return null;

    const cachedDecision = getLatestDecisionFromData(full);
    if (cachedDecision && hasWatchlistPositionChangeContext(full)) return cachedDecision;

    const matched = code ? (state.watchlist || []).find(stock => stock.code === code) : null;
    const cacheId = matched ? normalizeSecurityTarget(matched).secid : (code ? codeToSecid(code) : '');
    if (cacheId && typeof buildIndicatorKeyForData === 'function' && typeof derivedIndicatorCache !== 'undefined') {
        const cacheKey = buildIndicatorKeyForData(cacheId, 'daily', state.strategy, full);
        const cached = cacheKey ? derivedIndicatorCache.get(cacheKey) : null;
        const waveStockDaily = state.strategy === '波段抄底型';
        if (cached?.rows?.length === full.length
            && (typeof isCurrentDerivedDecisionCache !== 'function'
                || isCurrentDerivedDecisionCache(cached, { waveStockDaily }))) {
            for (let i = 0; i < full.length; i++) {
                if (!full[i] || !cached.rows[i]) continue;
                full[i]._signals = cached.rows[i]._signals;
                full[i]._signalVersion = cached.rows[i]._signalVersion;
                full[i]._strategy = cached.rows[i]._strategy;
                full[i]._decision = cached.rows[i]._decision;
            }
            return full[full.length - 1]?._decision || null;
        }
    }

    const localIndicators = { ma: {}, macd: null, rsi: null, kdj: null };
    MA_OPTIONS.forEach(n => localIndicators.ma[n] = Calcs.ma(full, n));
    localIndicators.macd = Calcs.macd(full);
    localIndicators.rsi = Calcs.rsi(full);
    localIndicators.kdj = Calcs.kdj(full);

    const snapshotId = cacheId || code || '__watchlist_snapshot__';
    const snapshotStockId = code || cacheId || snapshotId;
    const prevMode = state.mode;
    const prevPeriod = state.period;
    const prevId = state.id;
    const prevStockId = state.stockId;
    const prevIndicators = state.indicators;
    const prevWeeklyData = state.weeklyData;
    const reusableWeeklySeries = cacheId && state.rawData?.[cacheId] === full
        ? (prevWeeklyData?.[cacheId] || null)
        : null;
    const isolatedWeeklyData = { ...(prevWeeklyData || {}), [snapshotId]: reusableWeeklySeries };
    const snapshotFacts = { full, cache: new Map() };
    let prevCalculationFacts = null;
    const enterSnapshotContext = () => {
        state.mode = 'stock';
        state.period = 'daily';
        state.id = snapshotId;
        state.stockId = snapshotStockId;
        state.indicators = localIndicators;
        state.weeklyData = isolatedWeeklyData;
        if (typeof activeCalculationFacts !== 'undefined') {
            prevCalculationFacts = activeCalculationFacts;
            activeCalculationFacts = snapshotFacts;
        }
    };
    const restoreSnapshotContext = () => {
        state.mode = prevMode;
        state.period = prevPeriod;
        state.id = prevId;
        state.stockId = prevStockId;
        state.indicators = prevIndicators;
        state.weeklyData = prevWeeklyData;
        if (typeof activeCalculationFacts !== 'undefined') {
            activeCalculationFacts = prevCalculationFacts;
            snapshotFacts.policyCache = null;
        }
    };
    let prevPos = 0;

    try {
        enterSnapshotContext();

        const tailStartIdx = Math.max(0, full.length - 80);
        const priorDecision = tailStartIdx > 0 ? full[tailStartIdx - 1]?._decision : null;
        const canUseTailRebuild = priorDecision
            && full[tailStartIdx - 1]?._strategy === state.strategy
            && full[tailStartIdx - 1]?._signalVersion === SIGNAL_VERSION
            && (typeof isCurrentDecisionGovernanceVersion !== 'function'
                || isCurrentDecisionGovernanceVersion(priorDecision, { waveStockDaily: state.strategy === '波段抄底型' }));
        const startIdx = canUseTailRebuild ? tailStartIdx : 0;
        const weeklySignalContexts = buildWeeklySignalContexts(full);
        let sliceStarted = performance.now();
        prevPos = canUseTailRebuild ? (priorDecision.position || 0) : 0;
        for (let i = startIdx; i < full.length; i++) {
            if (!full[i]) continue;
            full[i]._signals = calculateDailySignals(i, full, localIndicators, null, weeklySignalContexts[i]);
            full[i]._signalVersion = SIGNAL_VERSION;
            full[i]._strategy = state.strategy;
            full[i]._decision = computeDecisionForIndex(i, full, prevPos);
            prevPos = full[i]._decision.position;
            if (sliceMs && performance.now() - sliceStarted >= sliceMs) {
                restoreSnapshotContext();
                yield i;
                enterSnapshotContext();
                sliceStarted = performance.now();
            }
        }
        if (canCommit && !canCommit()) return null;
        if (cacheId && typeof storeDerivedIndicatorCache === 'function') {
            storeDerivedIndicatorCache(cacheId, 'daily', state.strategy, full, localIndicators);
        }
        return full[full.length - 1]?._decision || null;
    } finally {
        restoreSnapshotContext();
    }
}

let watchlistSnapshotFlushInFlight = false;
async function flushWatchlistSnapshotQueue(deadline) {
    if (watchlistSnapshotFlushInFlight) return;
    watchlistSnapshotFlushHandle = 0;
    if (typeof activeIndicatorUpdate !== 'undefined' && activeIndicatorUpdate && !activeIndicatorUpdate.cancelled) {
        scheduleWatchlistSnapshotQueue();
        return;
    }
    watchlistSnapshotFlushInFlight = true;
    try {
        let spentMs = 0;
        const budgetMs = 8;
        let processed = 0;
        // 冷快照也按逐日时间片让出页面；队列仍受空闲预算控制。调度目标：
        // 1) 繁忙帧（rIC 未超时且 timeRemaining<=4）一只都不塞，把整帧让给鼠标交互（十字光标重绘）；
        // 2) 兜底帧（rIC didTimeout）或空闲帧才推进，且用 8ms 时间片截断，避免一次灌完整队列把某一帧撑爆；
        // 3) 至少推进一只，防止队列饿死——配合 rIC 的 timeout:240，最迟 240ms 内必被兜底触发。
        const canContinue = () => {
            // 只累计本轮同步工作，不把等待分段任务/其他事件的时间计入空闲预算。
            if (processed > 0 && spentMs >= budgetMs) return false;
            if (deadline) {
                // 繁忙且未超时：让位交互，本帧不推进（processed 保持 0，稍后重新排程）。
                return deadline.didTimeout || deadline.timeRemaining() > 4;
            }
            // setTimeout 退化路径无空闲信息：靠“至少一只 + 8ms 时间片”保证前进又不长阻塞。
            return true;
        };
        while (watchlistSnapshotQueue.size && canContinue()) {
            const [code, full] = watchlistSnapshotQueue.entries().next().value;
            watchlistSnapshotQueue.delete(code);
            const startedAt = Date.now();
            const pending = computeWatchlistDecisionSnapshotAsync(full, code);
            spentMs += Date.now() - startedAt;
            const decision = await pending;
            const applyStartedAt = Date.now();
            if (decision) applyWatchlistDecisionSnapshot(code, decision, full.at(-1)?.date, full);
            else {
                const target = state.watchlist.find(stock => stock.code === code);
                const latest = target && getMergedLiveDailyData(normalizeSecurityTarget(target).secid);
                if (latest?.length >= 60) watchlistSnapshotQueue.set(code, latest);
            }
            spentMs += Date.now() - applyStartedAt;
            processed++;
        }
        if (watchlistSnapshotQueue.size) {
            scheduleWatchlistSnapshotQueue();
            return;
        }
        const waiters = watchlistSnapshotQueueWaiters;
        watchlistSnapshotQueueWaiters = [];
        waiters.forEach(resolve => resolve());
        if (watchlistSnapshotBatchDepth > 0) {
            return;
        }
        scheduleWatchlistRender();
    } finally {
        watchlistSnapshotFlushInFlight = false;
        if (watchlistSnapshotQueue.size) scheduleWatchlistSnapshotQueue();
    }
}

function scheduleWatchlistSnapshotQueue() {
    if (watchlistSnapshotBatchDepth > 0) return;
    if (watchlistSnapshotFlushHandle || watchlistSnapshotFlushInFlight) return;
    if (typeof window.requestIdleCallback === 'function') {
        watchlistSnapshotFlushHandle = window.requestIdleCallback(flushWatchlistSnapshotQueue, { timeout: 240 });
        return;
    }
    watchlistSnapshotFlushHandle = window.setTimeout(() => flushWatchlistSnapshotQueue(), 48);
}

function waitForWatchlistSnapshotQueue() {
    if (!watchlistSnapshotQueue.size && !watchlistSnapshotFlushHandle && !watchlistSnapshotFlushInFlight) return Promise.resolve();
    return new Promise(resolve => watchlistSnapshotQueueWaiters.push(resolve));
}

function finishWatchlistSnapshotBatch() {
    watchlistSnapshotBatchDepth = Math.max(0, watchlistSnapshotBatchDepth - 1);
    if (watchlistSnapshotBatchDepth === 0 && watchlistSnapshotQueue.size) scheduleWatchlistSnapshotQueue();
}

function queueWatchlistSignalSnapshot(code, full) {
    if (!code || !full?.length) return;
    primeWatchlistStatusSnapshot(code, full[full.length - 1]?.date || '');
    watchlistSnapshotQueue.set(code, full);
    scheduleWatchlistSnapshotQueue();
}

function syncWatchlistSignalSnapshotFast(code, full) {
    const last = full?.[full.length - 1];
    if (!last) {
        setWatchlistStatusSnapshot(code, { ...WATCHLIST_STATUS_META.pending, action: '暂无数据', strategy: state.strategy, date: '' });
        return;
    }
    const decision = getLatestDecisionFromData(full);
    if (decision) {
        applyWatchlistDecisionSnapshot(code, decision, last.date, full);
        if (hasWatchlistPositionChangeContext(full)) return;
    }
    queueWatchlistSignalSnapshot(code, full);
}

function syncWatchlistSignalSnapshot(code, full) {
    const last = full?.[full.length - 1];
    if (!last) {
        setWatchlistStatusSnapshot(code, { ...WATCHLIST_STATUS_META.pending, action: '暂无数据', strategy: state.strategy, date: '' });
        return;
    }

    const decision = computeWatchlistDecisionSnapshot(full, code);
    applyWatchlistDecisionSnapshot(code, decision, last.date, full);
}

async function refreshWatchlistSignalSnapshots() {
    watchlistSnapshotBatchDepth++;
    try {
        getSupportedWatchlistTargets().forEach(target => {
            const merged = getMergedLiveDailyData(target.secid);
            const full = merged?.length ? merged : state.rawData[target.secid];
            syncWatchlistSignalSnapshotFast(target.code, full);
        });
    } finally {
        finishWatchlistSnapshotBatch();
    }
    await waitForWatchlistSnapshotQueue();
    scheduleWatchlistRender();
}

function resolveWatchlistRowStatus(stock, statusData, lastDate) {
    const historyCheck = state.historyChecks?.[resolveSecuritySecid(stock)];
    if (!statusData?.length && historyCheck?.status === 'insufficient') {
        return { label: '样本不足', detail: `取得 ${historyCheck.sampleCount} 根确认日线，至少需要 30 根才能生成结论。`, toneClass: 'tone-dim' };
    }
    const barSig = getWatchlistBarSignature(statusData);
    const isStatusFresh = nav => nav && nav.strategy === state.strategy && nav.date === lastDate
        && (!barSig || !nav.barSig || nav.barSig === barSig);
    if (isStatusFresh(stock._navStatus)) {
        return stock._navStatus;
    }
    syncWatchlistSignalSnapshotFast(stock.code, statusData);
    if (isStatusFresh(stock._navStatus)) {
        return stock._navStatus;
    }
    const fallback = resolveWatchlistStatus(getLatestDecisionFromData(statusData));
    const status = { ...fallback, positionChange: buildWatchlistPositionChange(statusData), strategy: state.strategy, date: lastDate, barSig };
    setWatchlistStatusSnapshot(stock.code, status);
    return status;
}

async function addToWatchlist(code, name, meta = {}) {
    const target = normalizeSecurityTarget({ ...meta, Code: code, Name: name });
    if (!isSupportedWatchlistSecurity({ ...meta, Code: code })) {
        showUnsupportedSecurityNotice();
        return false;
    }
    const displayName = target.name;
    const existing = state.watchlist.find(s => s.code === target.code);
    if (existing) {
        const next = { ...existing, ...target, name: displayName };
        if (JSON.stringify(existing) !== JSON.stringify(next)) {
            Object.assign(existing, next);
            await saveWatchlist({ type:'upsert', target });
            if (state.mode === 'stock') renderWatchlist();
        }
        return true;
    }
    if(state.watchlist.length >= SYS_CONFIG.WATCHLIST_LIMIT) {
        await customAlert(`最多只能添加 ${SYS_CONFIG.WATCHLIST_LIMIT} 只自选股。`);
        return false;
    }
    state.watchlist.push(target);
    await saveWatchlist({ type:'upsert', target });
    if (state.mode === 'stock') renderWatchlist();
    return true;
}

function focusWatchlistSearch() {
    if (isCompactMobileLayout()) toggleCompactWatchlist(true);
    const input = document.getElementById('stockSearchInput');
    if (!input) return;
    input.focus();
    if (typeof input.select === 'function') input.select();
}

function setWatchlistEmptyState(isEmpty) {
    const active = !!isEmpty;
    const marketWorkspace = document.getElementById('marketWorkspace');
    const chartSection = document.querySelector('.chart-section');
    const chartEmpty = document.getElementById('watchlistEmptyState');
    const refreshBar = document.getElementById('lastRefreshBar');
    const backtestBtn = document.getElementById('btnBacktest');

    if (marketWorkspace) marketWorkspace.classList.toggle('is-watchlist-empty', active);
    if (chartSection) chartSection.classList.toggle('watchlist-empty-mode', active);
    if (chartEmpty) chartEmpty.hidden = !active;
    document.querySelectorAll('.chart-toolbar button, .chart-toolbar input').forEach(control => {
        control.disabled = active;
    });

    if (active) {
        document.querySelectorAll('.empty-hint').forEach(el => el.remove());
        if (refreshBar) refreshBar.style.display = 'none';
        if (backtestBtn) backtestBtn.style.display = 'none';
        applySidebarHTML({ priceHtml: '', analysisHtml: '', isHide: true });
    } else if (backtestBtn && state.mode === 'stock' && state.stockId) {
        backtestBtn.style.display = 'flex';
    }
}

function showEmptyWatchlistView() {
    invalidatePendingSelection();
    if (typeof cancelWorkspaceHydration === 'function') cancelWorkspaceHydration();
    if (typeof releaseChartInteractionBlock === 'function') releaseChartInteractionBlock();
    applyActiveSelectionState({ tab: 'stock', mode: 'stock', id: null, stockId: null });
    resetViewportToLatest(null);
    clearCharts();
    setWatchlistEmptyState(true);
    hideLoading();
}

async function removeStock(code) { 
    var stock = state.watchlist.find(function(s) { return s.code === code; });
    if (!stock) return;
    if (stock._pendingRemove) return;
    
    const removedIndex = state.watchlist.indexOf(stock);
    stock._pendingRemove = true;
    renderWatchlist();
    const displayName = normalizeStockDisplayName(code, stock.name);
    
    showToastWithAction(
        '\u5df2\u79fb\u9664 ' + displayName,
        '\u64a4\u9500',
        function() { stock._pendingRemove = false; renderWatchlist(); },
        'info', 3000
    );
    
    const removeToken = createWatchlistMutationToken();
    setTimeout(async function() {
        if (!isDataTaskCurrent(removeToken) || !stock._pendingRemove) return;
        state.watchlist = state.watchlist.filter(s => s.code !== code); 
        await saveWatchlist({ type:'remove', code });
        renderWatchlist();
        
        if(state.stockId === code) {
            const nextTarget = getSupportedWatchlistFallback(Math.min(removedIndex, state.watchlist.length));
            if (nextTarget) {
                selectStock(nextTarget.code, nextTarget.name, nextTarget.secid, nextTarget.type, nextTarget.tencentSymbol);
            } else {
                showEmptyWatchlistView();
            }
        } else if (!state.watchlist.length && state.tab === 'stock') {
            showEmptyWatchlistView();
        }
        watchlistSnapshotQueue.delete(code);
        retireSecurityData(normalizeSecurityTarget(stock).secid);
    }, 3000);
}

let sidebarFullSyncTimer = 0;
let sidebarFullSyncInFlight = null;
const sidebarFullSyncRuntime = {
    inFlight: false,
    startedAt: 0,
    completedAt: 0,
    runCount: 0,
    skippedCount: 0,
    lastError: ''
};
if (typeof window !== 'undefined') window.__DG_SIDEBAR_FULL_SYNC__ = sidebarFullSyncRuntime;

let watchlistDataRefreshKey = '';
async function updateAllWatchlistData(options = {}) {
    if (!state.watchlist || !state.watchlist.length) return [];
    const batchToken = createDataTaskToken(true);
    const callerCurrent = options.isCurrent || (() => !document.hidden && state.tab === 'stock');
    const isCurrent = () => isDataTaskCurrent(batchToken) && callerCurrent();
    if (!isCurrent()) return [];
    const key = `${globalSelectionSeq}:${state.strategy}:${getSupportedWatchlistTargets().map(stock => stock.secid).sort().join(',')}`;
    if (watchlistDataRefreshInFlight) {
        if (watchlistDataRefreshKey === key) return watchlistDataRefreshInFlight;
        await watchlistDataRefreshInFlight;
        return isCurrent() ? updateAllWatchlistData(options) : [];
    }
    watchlistDataRefreshKey = key;
    const stocks = getSupportedWatchlistTargets().filter(stock => stock.secid !== state.id);
    const batchStrategy = state.strategy;
    const batchWatchlistKey = getSupportedWatchlistTargets().map(stock => stock.secid).sort().join(',');
    const task = (async () => {
        watchlistSnapshotBatchDepth++;
        if (typeof beginLiveOverlayCacheBatch === 'function') beginLiveOverlayCacheBatch();
        let results = [];
        try {
            results = await pLimit(stocks, SYS_CONFIG.SIDEBAR_SYNC_CONCURRENCY, async (stock) => {
                if (!isCurrent()) return { code: stock.code, success: false, reason: 'cancelled' };
                const secid = stock.secid;
                try {
                    const result = await syncDataResult(secid,{historyOnly:!!options.historyOnly});
                    if (!isCurrent()) return {code:stock.code,success:false,reason:'cancelled'};
                    const data = result.rows;
                    if (data && data.length >= 30 && isValidPrice(data[data.length - 1].close, secid)) {
                        setRawData(secid, data);
                        const snapshotSeries = getMergedLiveDailyData(secid);
                        syncWatchlistSignalSnapshotFast(stock.code, snapshotSeries?.length ? snapshotSeries : (state.rawData[secid] || data));
                        return {code:stock.code,success:result.verified,applied:true,origin:result.origin,requestStatus:result.requestStatus};
                    }
                    setWatchlistStatusSnapshot(stock.code, { ...WATCHLIST_STATUS_META.pending, action: '数据不足', strategy: batchStrategy, date: data?.[data.length - 1]?.date || '' });
                    return {code:stock.code,success:false,applied:false,requestStatus:result.requestStatus,reason:'数据不足'};
                } catch (e) {
                    const cached = await dbGet(secid);
                    if (!isCurrent()) return {code:stock.code,success:false,reason:'cancelled'};
                    const cachedData = normalizeConfirmedHistoryData(cached?.data, secid);
                    if (cachedData && cachedData.length >= 30) {
                        setRawData(secid, cachedData);
                        const snapshotSeries = getMergedLiveDailyData(secid);
                        syncWatchlistSignalSnapshotFast(stock.code, snapshotSeries?.length ? snapshotSeries : (state.rawData[secid] || cachedData));
                        return {code:stock.code,success:false,applied:true,origin:'cache',requestStatus:'failed'};
                    }
                    setWatchlistStatusSnapshot(stock.code, { ...WATCHLIST_STATUS_META.pending, action: '同步失败', strategy: batchStrategy, date: '' });
                    return {code:stock.code,success:false,applied:false,requestStatus:'failed',reason:e.message};
                }
            });
        } finally {
            finishWatchlistSnapshotBatch();
            if (typeof endLiveOverlayCacheBatch === 'function') endLiveOverlayCacheBatch();
        }
        await waitForWatchlistSnapshotQueue();

        const currentWatchlistKey = getSupportedWatchlistTargets().map(stock => stock.secid).sort().join(',');
        const isCurrentBatch = isCurrent() && state.strategy === batchStrategy && currentWatchlistKey === batchWatchlistKey;
        if (!isCurrentBatch) return results;

        const successCount = results.filter(result => result?.success).length;
        const appliedCount = results.filter(result => result?.applied || result?.success).length;
        const cachedCount = results.filter(result => result?.applied && !result?.success).length;
        const failedCount = results.filter(result => result?.requestStatus === 'failed').length;
        const shouldMarkRefresh = appliedCount > 0;
        const refreshTxn = shouldMarkRefresh
            ? beginRefreshTransaction('leftList', {
                source: 'watchlist-data',
                expectedCount: stocks.length,
                successCount,verifiedCount:successCount,cachedCount,failedCount,
                appliedCount,
                status: successCount === stocks.length ? 'full' : 'partial'
            })
            : null;
        if (options.renderNow) {
            renderWatchlist();
            if (shouldMarkRefresh) {
                markLeftListRefreshForActiveTab(refreshTxn, {
                    area: 'stock-list',
                    expectedCount: stocks.length,
                    appliedCount,verifiedCount:successCount,cachedCount,failedCount,
                    status: successCount === stocks.length ? 'full' : 'partial'
                });
            }
        } else {
            scheduleWatchlistRender({ markRefresh: shouldMarkRefresh, refreshTxn });
        }
        return results;
    })();

    watchlistDataRefreshInFlight = task;
    try {
        return await task;
    } finally {
        if (watchlistDataRefreshInFlight === task) watchlistDataRefreshInFlight = null;
    }
}

let _sidebarRefreshFailCount = 0;
function getSidebarRealtimeTargetIds() {
    let ids = [];
    if (state.tab === 'index' || state.mode === 'index') {
        ids = [...INDEX_IDS];
    } else if (state.tab === 'stock' || state.mode === 'stock') {
        ids = getSupportedWatchlistTargets().map(stock => stock.secid);
        const activeTarget = getActiveSecurityTarget();
        if (state.id && activeTarget && isSupportedWatchlistSecurity(activeTarget)) ids.push(state.id);
    }
    return Array.from(new Set(ids));
}

function getSidebarRealtimeArea() {
    if (state.tab === 'stock' || state.mode === 'stock') return 'stock-list';
    if (state.tab === 'index' || state.mode === 'index') return 'index-list';
    return '';
}

function isCurrentSidebarRealtimeBatch(area, ids) {
    const currentIds = getSidebarRealtimeTargetIds();
    return getSidebarRealtimeArea() === area &&
        currentIds.slice().sort().join(',') === ids.slice().sort().join(',');
}

function shouldSkipScheduledActiveRefresh(id) {
    if (!id || !state.rawData?.[id]?.length) return false;
    const batchAt = Number(state.realtimeBatchAt?.[id]) || 0;
    if (!batchAt || Date.now() - batchAt >= SYS_CONFIG.THROTTLE_MS) return false;
    const lastHistoryCheckAt = Number(state.activeHistoryRefreshAt?.[id]) || 0;
    const historyCheckInterval = SYS_CONFIG.THROTTLE_MS * 6;
    if (Date.now() - lastHistoryCheckAt >= historyCheckInterval) {
        if (!state.activeHistoryRefreshAt) state.activeHistoryRefreshAt = {};
        state.activeHistoryRefreshAt[id] = Date.now();
        return false;
    }
    return true;
}

let sidebarRealtimePendingKey = '';
let sidebarRealtimeRunningKey = '';
function refreshSidebarRealtime() {
    if (document.hidden || (typeof canRequestMarketData === 'function' && !canRequestMarketData())) return;
    const taskToken = createDataTaskToken(true);
    const ids = getSidebarRealtimeTargetIds();
    const key = `${getSidebarRealtimeArea()}:${ids.slice().sort().join(',')}`;
    if (sidebarRealtimeInFlight) {
        sidebarRealtimePendingKey = key === sidebarRealtimeRunningKey ? '' : key;
        return sidebarRealtimeInFlight;
    }
    if (!ids.length) return;

    const area = getSidebarRealtimeArea();
    sidebarRealtimeRunningKey = key;
    const batchId = ++sidebarRealtimeBatchSeq;
    const task = (async () => {
        const now = Date.now();
        const requestIds = ids.filter(id => {
            const limiter = requestManager.limiters.get(id);
            return !limiter?.isFetching && now - Number(limiter?.lastCall || 0) >= SYS_CONFIG.THROTTLE_MS;
        });
        if (!requestIds.length) return { status: 'deferred', batchId, expectedCount: ids.length, receivedCount: 0, appliedCount: 0 };
        const prices = await batchGetRealtimePrices(requestIds);
        if (!isDataTaskCurrent(taskToken) || !isCurrentSidebarRealtimeBatch(area, ids)) return { status: 'stale', batchId };

        const receivedIds = ids.filter(id => Object.prototype.hasOwnProperty.call(prices, id));
        if (!state.quoteRefreshFailures) state.quoteRefreshFailures = {};
        requestIds.forEach(id => { state.quoteRefreshFailures[id] = !receivedIds.includes(id); });
        if (typeof updateDataStatusRefreshBadge === 'function') updateDataStatusRefreshBadge();
        if (!receivedIds.length) {
            _sidebarRefreshFailCount++;
            if (_sidebarRefreshFailCount >= 2) {
                showToast('\u884c\u60c5\u8fde\u63a5\u5f02\u5e38\uff0c\u4fa7\u8fb9\u680f\u4ef7\u683c\u53ef\u80fd\u5ef6\u8fdf', 'warn', 4000);
            }
            return { status: 'failed', batchId, expectedCount: ids.length, receivedCount: 0, appliedCount: 0 };
        }
        _sidebarRefreshFailCount = 0;

        const batchFetchedAt = Date.now();
        // 无历史报价也会进入 liveQuotes；历史就绪后重新 gate，无需重复请求。
        receivedIds.forEach(id => {
            const limiter = requestManager.limiters.get(id) || { lastCall: 0, isFetching: false };
            requestManager.limiters.set(id, { ...limiter, lastCall: batchFetchedAt, isFetching: false });
        });

        const appliedIds = [];
        const overlayChangedIds = [];
        let activeOverlayChanged = false;
        if (typeof beginLiveOverlayCacheBatch === 'function') beginLiveOverlayCacheBatch();
        try {
            for (const id of ids) {
                const rtBar = prices[id];
                const series = state.rawData[id];
                if (!rtBar || !isValidPrice(rtBar.close, id)) continue;
                const lastBar = series?.[series.length - 1];
                if (lastBar && rtBar.date < lastBar.date) continue;
                const hadLiveOverlay = !!state.liveBars?.[id];
                const applyResult = applyRealtimeQuoteForSeries(id, series, rtBar);
                if (!applyResult) continue;
                appliedIds.push(id);
                // 准入失败移除旧 overlay 时，图表与右侧也必须回到确认历史；纯 quote-only 更新不重绘。
                const overlayRemoved = hadLiveOverlay && !state.liveBars?.[id];
                if (applyResult === 'overlay' || applyResult === 'cached-overlay' || overlayRemoved) {
                    overlayChangedIds.push(id);
                    if (id === state.id) activeOverlayChanged = true;
                }
            }
        } finally {
            if (typeof endLiveOverlayCacheBatch === 'function') endLiveOverlayCacheBatch();
        }

        if (!appliedIds.length) {
            return { status: 'failed', batchId, expectedCount: ids.length, receivedCount: receivedIds.length, appliedCount: 0 };
        }

        if (area === 'stock-list' && overlayChangedIds.length) {
            watchlistSnapshotBatchDepth++;
            try {
                overlayChangedIds.forEach(id => {
                    if (id === state.id) return;
                    const stock = (state.watchlist || []).find(item => normalizeSecurityTarget(item).secid === id);
                    if (!stock) return;
                    const merged = getMergedLiveDailyData(id);
                    if (merged?.length >= 60) syncWatchlistSignalSnapshotFast(stock.code, merged);
                });
            } finally {
                finishWatchlistSnapshotBatch();
            }
        }

        const status = appliedIds.length === ids.length ? 'full' : 'partial';
        const missingIds = ids.filter(id => !appliedIds.includes(id));
        const leftTxn = beginRefreshTransaction('leftList', {
            source: 'realtime-batch',
            batchId,
            expectedCount: ids.length,
            receivedCount: receivedIds.length,
            appliedCount: appliedIds.length,
            status
        });
        if (appliedIds.includes(state.id) && typeof updatePendingSelectionPrice === 'function') updatePendingSelectionPrice(state.id);
        if (area === 'index-list') refreshIndexListQuotes();
        if (area === 'stock-list') refreshWatchlistQuotes();
        markLeftListRefreshForActiveTab(leftTxn, {
            area,
            batchId,
            expectedCount: ids.length,
            receivedCount: receivedIds.length,
            appliedCount: appliedIds.length,
            missingIds,
            status
        });
        if (activeOverlayChanged) {
            const activeId = state.id;
            if (!state.realtimeBatchAt) state.realtimeBatchAt = {};
            if (state.liveBars?.[activeId]) state.realtimeBatchAt[activeId] = batchFetchedAt;
            else delete state.realtimeBatchAt[activeId];
        }
        if (activeOverlayChanged && !state.isFrozen) {
            const activeId = state.id;
            const applyActiveRefresh = async () => {
                if (!isDataTaskCurrent(taskToken) || activeId !== state.id || state.isFrozen || !isCurrentSidebarRealtimeBatch(area, ids) || document.hidden) return;
                if (typeof isChartInteractionActive === 'function' && isChartInteractionActive()) {
                    window.setTimeout(applyActiveRefresh, 120);
                    return;
                }
                const rightTxn = beginRefreshTransaction('rightPanel', { source: 'realtime-batch', id: activeId });
                const applyStatus=await applyActiveDataRefresh(activeId);
                if(applyStatus==='skipped' || applyStatus==='no-data')return;
                markRefreshTime(rightTxn, { path: state.liveBars?.[activeId] ? 'active-overlay' : 'confirmed-fallback' });
            };
            await applyActiveRefresh();
        }
        return { status, batchId, expectedCount: ids.length, receivedCount: receivedIds.length, appliedCount: appliedIds.length };
    })();

    sidebarRealtimeInFlight = task;
    return task.finally(() => {
        if (sidebarRealtimeInFlight === task) {
            sidebarRealtimeInFlight = null;
            sidebarRealtimeRunningKey = '';
            const pending = sidebarRealtimePendingKey;
            sidebarRealtimePendingKey = '';
            if (pending && !document.hidden && isMarketOpen()) void refreshSidebarRealtime();
        }
    });
}

async function runSidebarFullSync() {
    if (sidebarFullSyncInFlight) {
        sidebarFullSyncRuntime.skippedCount++;
        return sidebarFullSyncInFlight;
    }
    if (document.hidden) return null;
    if (!isMarketOpen()) return null;
    if (typeof canRequestMarketData === 'function' && !canRequestMarketData()) return null;
    sidebarFullSyncRuntime.inFlight = true;
    sidebarFullSyncRuntime.startedAt = Date.now();
    sidebarFullSyncRuntime.runCount++;
    sidebarFullSyncRuntime.lastError = '';
    const taskToken = createDataTaskToken(true);
    const task = (async () => {
        // 先占住慢通道，再等待快通道，避免多个调用同时越过等待点。
        if (sidebarRealtimeInFlight) {
            try { await sidebarRealtimeInFlight; } catch (error) {}
        }
        if (document.hidden || !isMarketOpen() || !canRequestMarketData()) return null;
        if (state.tab === 'index' || state.mode === 'index') {
            const selectionSeq = globalSelectionSeq;
            const ids = INDEX_IDS.filter(id => id !== state.id);
            const isCurrent = () => isDataTaskCurrent(taskToken) && !document.hidden && state.tab === 'index' && selectionSeq === globalSelectionSeq;
            let failCnt = 0, verifiedCount=0, cachedCount=0, appliedCount=0;
            if (typeof beginLiveOverlayCacheBatch === 'function') beginLiveOverlayCacheBatch();
            try {
                await pLimit(ids, SYS_CONFIG.SIDEBAR_SYNC_CONCURRENCY, async (id) => {
                    if (!isCurrent()) return;
                    try {
                        const result = await syncDataResult(id);
                        if (!isCurrent()) return;
                        const data=result.rows;
                        if (data && data.length >= 30) {setRawData(id,data);appliedCount++;}
                        if(result.verified)verifiedCount++;else if(data?.length)cachedCount++;
                        if(result.requestStatus==='failed' || !data?.length)failCnt++;
                    } catch(e) { failCnt++; }
                });
            } finally {
                if (typeof endLiveOverlayCacheBatch === 'function') endLiveOverlayCacheBatch();
            }
            if (!isCurrent()) return;
            if (failCnt >= 2) showToast('\u90e8\u5206\u6307\u6570\u5386\u53f2\u6570\u636e\u540c\u6b65\u5931\u8d25', 'warn', 4000);
            const leftTxn = appliedCount ? beginRefreshTransaction('leftList',{source:'sidebar-full-sync',area:'index-list',expectedCount:ids.length,appliedCount,verifiedCount,cachedCount,failedCount:failCnt,status:verifiedCount===ids.length?'full':'partial'}) : null;
            renderIndexList();
            if (leftTxn) markLeftListRefreshForActiveTab(leftTxn, { area: 'index-list' });
        } else if (state.tab === 'stock' || state.mode === 'stock') {
            if (!state.watchlist || !state.watchlist.length) return;
            const results = await updateAllWatchlistData();
            const failCount = results ? results.filter(r=>r.requestStatus==='failed' || (!r.applied && r.reason!=='cancelled')).length : 0;
            if (failCount >= 2) showToast('\u90e8\u5206\u81ea\u9009\u80a1\u6570\u636e\u540c\u6b65\u5931\u8d25', 'warn', 4000);
        }
        return true;
    })();
    sidebarFullSyncInFlight = task;
    try {
        return await task;
    } catch (error) {
        sidebarFullSyncRuntime.lastError = error?.message || String(error || '后台全量同步失败');
        throw error;
    } finally {
        if (sidebarFullSyncInFlight === task) sidebarFullSyncInFlight = null;
        sidebarFullSyncRuntime.inFlight = false;
        sidebarFullSyncRuntime.completedAt = Date.now();
    }
}

function startSidebarFullSync() {
    if (sidebarFullSyncTimer) return;
    sidebarFullSyncTimer = setInterval(() => {
        runSidebarFullSync().catch(error => {
            console.error('[DailyGlance] sidebar full sync failed', error);
        });
    }, 90000);
}

function stopSidebarFullSync() {
    if (sidebarFullSyncTimer) clearInterval(sidebarFullSyncTimer);
    sidebarFullSyncTimer = 0;
}

// 选择意图立即生效；防抖只合并尚未发出的网络工作。
let _selectDebounceTimer = 0;
let _resolveSelectionDelay = null;
let activeSelectionLoad = null;
function invalidatePendingSelection() {
    cancelCurrentCalculation('selection');
    if (_selectDebounceTimer) clearTimeout(_selectDebounceTimer);
    _selectDebounceTimer = 0;
    if (_resolveSelectionDelay) _resolveSelectionDelay(false);
    _resolveSelectionDelay = null;
    return ++globalSelectionSeq;
}

function createSelectionNetworkGate(selectionSeq, debounce) {
    let ready = null;
    return () => {
        if (selectionSeq !== globalSelectionSeq) return Promise.resolve(false);
        if (!debounce) return Promise.resolve(true);
        if (!ready) ready = new Promise(resolve => {
            _resolveSelectionDelay = resolve;
            _selectDebounceTimer = setTimeout(() => {
                _selectDebounceTimer = 0;
                _resolveSelectionDelay = null;
                resolve(selectionSeq === globalSelectionSeq);
            }, 120);
        });
        return ready;
    };
}

function prepareMarketSelection(selection) {
    const selectionSeq = invalidatePendingSelection();
    const interactionToken = beginChartInteractionBlock();
    const repeated = state.tab === selection.tab && state.id === selection.id && state.renderedSelectionId === selection.id && !!state.charts?.main;
    if (!repeated) applyActiveSelectionState(selection);
    setPrimaryWorkspace(selection.tab);
    setWatchlistEmptyState(false);
    document.getElementById('indexNavList').style.display = selection.tab === 'index' ? 'flex' : 'none';
    document.getElementById('stockNavList').style.display = selection.tab === 'stock' ? 'flex' : 'none';
    document.getElementById('btnBacktest').style.display = selection.tab === 'stock' ? 'flex' : 'none';
    if (!repeated) {
        resetViewportToLatest(null);
        resetIndicatorState();
        renderCache.clear();
        if (!state.rawData[selection.id]?.length) {
            renderActiveSelectionStatus('loading');
            clearCharts('loading');
        } else {
            renderActiveSelectionStatus('calculating');
            clearCharts('calculating');
        }
    }
    hideLoading();
    if (selection.tab === 'index') renderIndexList();
    else renderWatchlist();
    if (typeof requestVisibleWorkspaceRefresh === 'function') requestVisibleWorkspaceRefresh();
    return { selectionSeq, interactionToken, forceRender: !repeated };
}

function selectIndex(id) {
    return _selectIndexImpl(id, { debounce: true }).catch(error => console.error('[DailyGlance] index selection failed', error));
}

async function _selectIndexImpl(id, options = {}) {
    if (!getIndexConfig(id)) return;
    const perfTrace = PERF.start('selectIndex', { id });
    const { selectionSeq, interactionToken, forceRender } = prepareMarketSelection({ tab: 'index', mode: 'index', id, stockId: null });
    lastWorkspaceSelection.index = id;
    try {
        const beforeNetwork = createSelectionNetworkGate(selectionSeq, options.debounce);
        const promise = cachedFetch(id, { forceRender, beforeNetwork });
        activeSelectionLoad = { selectionSeq, promise, beforeNetwork };
        await promise;
        PERF.mark(perfTrace, 'cachedFetch');
        if (selectionSeq !== globalSelectionSeq || state.mode !== 'index' || state.id !== id) return;
        renderIndexList();
    } finally {
        if (selectionSeq === globalSelectionSeq) {
            hideLoading();
            releaseChartInteractionAfterPaint(interactionToken);
        }
        PERF.end(perfTrace, { selected: state.id, selectionSeq });
    }
}

function selectStock(code, name, secid = '', type = '', tencentSymbol = '') {
    return _selectStockImpl(code, name, secid, type, tencentSymbol, { debounce: true })
        .catch(error => console.error('[DailyGlance] stock selection failed', error));
}

async function _selectStockImpl(code, name, secid = '', type = '', tencentSymbol = '', options = {}) {
    const target = normalizeSecurityTarget({ Code: code, Name: name, QuoteID: secid, type, tencentSymbol });
    if (!/^\d{6}$/.test(target.code)) return;
    if (!isSupportedWatchlistSecurity({ Code: code, QuoteID: secid, type })) {
        showUnsupportedSecurityNotice();
        return;
    }
    if (!state.watchlist.some(item => item.code === target.code) && state.watchlist.length >= SYS_CONFIG.WATCHLIST_LIMIT) {
        await customAlert(`最多只能添加 ${SYS_CONFIG.WATCHLIST_LIMIT} 只自选股。`);
        return;
    }
    // 添加先更新会话数据，持久化不阻塞用户选择，也不在完成后重新导航。
    void addToWatchlist(target.code, target.name, target).catch(error => console.error('[DailyGlance] watchlist save failed', error));
    const perfTrace = PERF.start('selectStock', { code });
    const { selectionSeq, interactionToken, forceRender } = prepareMarketSelection({ tab: 'stock', mode: 'stock', id: target.secid, stockId: target.code });
    lastWorkspaceSelection.stock = target.code;
    if (isCompactMobileLayout()) {
        toggleCompactWatchlist(false);
    }
    const isCurrent = () => selectionSeq === globalSelectionSeq && state.mode === 'stock' && state.id === target.secid;
    try {
        const beforeNetwork = createSelectionNetworkGate(selectionSeq, options.debounce);
        const promise = cachedFetch(target.secid, { forceRender, beforeNetwork });
        activeSelectionLoad = { selectionSeq, promise, beforeNetwork };
        await promise;
        PERF.mark(perfTrace, 'cachedFetch');
        if (!isCurrent()) return;
        // 数据充足性检查以确认日线为准，不把周线条数当成日线条数。
        const data = state.rawData[target.secid];
        if (data?.length && (data.length < 30 || !isValidPrice(data.at(-1).close, target.secid))) {
            showMissingHistory(target.secid);
        }
    } catch (error) {
        if (!isCurrent()) return;
        if (!state.rawData[target.secid]?.length) {
            showMissingHistory(target.secid);
        }
    } finally {
        if (isCurrent()) {
            hideLoading();
            renderWatchlist();
            releaseChartInteractionAfterPaint(interactionToken);
        }
        PERF.end(perfTrace, { selected: state.stockId, selectionSeq });
    }
}

function markLeftListRefreshForActiveTab(txn = null, patch = {}) {
    if (typeof markLeftListRefreshTime === 'function' && (state.tab === 'index' || state.tab === 'stock' || state.mode === 'index' || state.mode === 'stock')) {
        const refreshTxn = txn && typeof txn === 'object' ? txn : beginRefreshTransaction('leftList', { source: 'left-list' });
        markLeftListRefreshTime(refreshTxn, patch);
    }
}

let mobileNavAutoScrollKey = '';
const lastWorkspaceSelection = { index: null, stock: null };
let compactWatchlistOpen = false;

function updateCompactWatchlistPicker(container = document.getElementById('stockNavList')) {
    if (!container) return;
    const selected = state.watchlist.find(stock => stock.code === state.stockId);
    const expanded = compactWatchlistOpen || !state.watchlist.length;
    const button = container.querySelector('.compact-watchlist-picker');
    const name = container.querySelector('[data-compact-stock-name]');
    const count = container.querySelector('[data-compact-stock-count]');
    const emptyLabel = container.querySelector('.compact-watchlist-empty');
    if (emptyLabel) emptyLabel.hidden = !!state.watchlist.length;
    if (name) name.textContent = selected ? getSecurityShortName(selected) : '本机自选';
    if (count) count.textContent = state.watchlist.length ? `${state.watchlist.length}只 · ${expanded ? '收起' : '选择'}` : '';
    if (button) {
        button.hidden = !state.watchlist.length;
        button.setAttribute('aria-expanded', String(expanded));
    }
    container.classList?.toggle('compact-watchlist-open', expanded);
}

function toggleCompactWatchlist(open = !compactWatchlistOpen) {
    compactWatchlistOpen = Boolean(open);
    const container = document.getElementById('stockNavList');
    if (!open && isCompactMobileLayout() && container?.contains?.(document.activeElement)) {
        container.querySelector('.compact-watchlist-picker')?.focus({ preventScroll: true });
    }
    updateCompactWatchlistPicker(container);
}

function scrollActiveMobileNavItemIntoView(container) {
    if (!isCompactMobileLayout() || !container || typeof requestAnimationFrame !== 'function') return;
    const nextKey = `${state.mode || state.tab}:${state.id || state.stockId || ''}`;
    if (!nextKey || nextKey === mobileNavAutoScrollKey) return;
    mobileNavAutoScrollKey = nextKey;
    requestAnimationFrame(() => {
        const activeItem = container.querySelector('.nav-list-item.active');
        const track = container.querySelector('.index-list-items');
        if (!activeItem || !track) return;
        const itemRect = activeItem.getBoundingClientRect();
        const trackRect = track.getBoundingClientRect();
        // 只调整指数轨道，不能把正在阅读结论的整页拉回顶部。
        if (itemRect.left < trackRect.left + 12) track.scrollLeft -= trackRect.left + 12 - itemRect.left;
        else if (itemRect.right > trackRect.right - 12) track.scrollLeft += itemRect.right - trackRect.right + 12;
    });
}

function renderActiveLeftListAfterDataApply(txn = null, patch = {}) {
    // 当前标的先就绪不等于多行列表完成；单行表才可以用它作首次列表快照。
    const shouldCommitRefresh = patch.commitRefresh === true || (!getLeftListSnapshot() && getSidebarRealtimeTargetIds().length === 1);
    const refreshTxn = shouldCommitRefresh
        ? (txn && typeof txn === 'object' ? txn : beginRefreshTransaction('leftList', { source: 'active-data' }))
        : null;
    if (state.mode === 'index') {
        renderIndexList();
        if (shouldCommitRefresh) markLeftListRefreshForActiveTab(refreshTxn, { area: 'index-list', ...patch });
    } else if (state.mode === 'stock' && typeof scheduleWatchlistRender === 'function') {
        if (patch.renderNow === true && !watchlistDragCode) {
            renderWatchlist();
            if (shouldCommitRefresh) markLeftListRefreshForActiveTab(refreshTxn, { area: 'stock-list', ...patch });
        } else {
            scheduleWatchlistRender({ markRefresh: shouldCommitRefresh, refreshTxn });
        }
    }
}

function renderIndexList() {
    const container = document.getElementById('indexNavList'); 
    if(!container) return;
    if (isCompactMobileLayout() && container.querySelector?.('.index-list-items [data-index-id]')) {
        // 保留滚动节点和卡片，报价刷新不能打断手指在指数轨道上的位置。
        container.querySelectorAll('[data-index-id]').forEach(button => {
            const active = state.mode === 'index' && button.dataset.indexId === state.id;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
        refreshIndexListQuotes();
        updateLeftListRefreshLabels();
    } else buildIndexListShell(container);

    scrollActiveMobileNavItemIntoView(container);
}

function buildIndexListShell(container) {
    const html = INDEX_IDS.map(id => {
        const config = INDEX_CONFIG[id];
        const active = state.id === id && state.mode === 'index' ? 'active' : '';
        const indexCode = (config.tencent || id).toUpperCase();
        const quoteDisplay = getLeftQuoteDisplay(id);
        
        const priceHtml = `<span class="lprice mono ${quoteDisplay.cl}" data-code="${id}">${quoteDisplay.priceText}</span><span class="lchange mono ${quoteDisplay.cl}" data-code="${id}">${quoteDisplay.changeText}</span>`;
            
        return `
            <button type="button" class="nav-list-item ${active}" data-index-id="${id}" aria-pressed="${!!active}" onclick="selectIndex('${id}')">
                <div class="nav-list-main">
                    <div class="lname-wrap">
                        <span class="lname">${config.name}</span>
                    </div>
                </div>
                <div class="nav-list-sub">
                    <span class="lcode mono">${escapeHTML(indexCode)}</span>
                    <div class="lquote">${priceHtml}</div>
                </div>
            </button>
        `;
    }).join('');
    
    container.innerHTML = `
        <div class="index-list-sticky-head">${renderLeftListHeader('市场与板块指数', { area: 'index-list' })}</div>
        <div class="index-list-items">
            <div>${html}</div>
        </div>
    `;
}

function getLeftQuoteDisplay(id) {
    const quoteId = id && typeof id === 'object' ? resolveSecuritySecid(id) : id;
    const d = getVisibleQuoteData(quoteId);
    const price = d?.length ? Number(d[d.length - 1].close) : 0;
    const prev = Number(getVisibleQuoteChangeBase(quoteId, d));
    const hasPrice = Number.isFinite(price) && price > 0;
    const hasPrev = Number.isFinite(prev) && prev > 0;
    const change = hasPrice && hasPrev ? price - prev : 0;
    const pct = hasPrice && hasPrev ? change / prev * 100 : null;
    const precision = getSecurityPricePrecision(id);
    // 盘中还没拿到今天的报价时，最后一根仍是昨日确认 K 线，其涨跌是昨天的。
    // 价格照常显示，涨跌先留 "--" 且不着色，避免打开瞬间先绿后红地翻色。
    const lastDate = d?.length ? d[d.length - 1].date : '';
    const awaitingTodayQuote = hasPrice && isMarketOpen() && lastDate < formatBJDate();
    const cl = awaitingTodayQuote || !hasPrice || !hasPrev || change === 0 ? 'flat' : (change > 0 ? 'up' : 'down');
    return {
        priceText: hasPrice ? price.toFixed(precision) : '--',
        changeText: awaitingTodayQuote || pct == null ? '--' : `${change > 0 ? '+' : ''}${pct.toFixed(2)}%`,
        cl
    };
}

function renderWatchlist() {
    const container = document.getElementById('stockNavList'); 
    if(!container) return;
    
    const sHtml = `
        <div class="stock-search">
            <input id="stockSearchInput" placeholder="输入股票代码或名称" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="stockSuggest" aria-expanded="false">
            <div class="stock-suggest" id="stockSuggest" role="listbox" aria-label="股票搜索建议"></div>
        </div>
    `;
    const updateWatchlistShell = (headerHtml, bodyHtml) => {
        const stickyHead = container.querySelector('.watchlist-sticky-head');
        const headerSlot = stickyHead?.querySelector('.watchlist-header-slot');
        const searchBox = stickyHead?.querySelector('.stock-search');
        const itemsSlot = container.querySelector('.watchlist-items');
        if (headerSlot && searchBox && itemsSlot) {
            headerSlot.innerHTML = headerHtml;
            itemsSlot.innerHTML = bodyHtml;
            updateCompactWatchlistPicker(container);
            return;
        }
        container.innerHTML = `
            <div class="compact-watchlist-toolbar">
                <span class="compact-watchlist-empty" hidden>还没有自选股</span>
                <button type="button" class="compact-watchlist-picker" aria-expanded="false" aria-controls="compactWatchlistSearch compactWatchlistItems">
                    <strong data-compact-stock-name>本机自选</strong><span data-compact-stock-count></span>
                </button>
                <button type="button" class="compact-watchlist-add">＋ 添加</button>
            </div>
            <p class="compact-watchlist-note">仅保存在当前浏览器，不与电脑同步</p>
            <div class="watchlist-sticky-head" id="compactWatchlistSearch">
                <div class="watchlist-header-slot">${headerHtml}</div>
                ${sHtml}
            </div>
            <div class="watchlist-items" id="compactWatchlistItems">${bodyHtml}</div>
        `;
        updateCompactWatchlistPicker(container);
        container.querySelector('.compact-watchlist-picker')?.addEventListener('click', () => toggleCompactWatchlist());
        container.querySelector('.compact-watchlist-add')?.addEventListener('click', focusWatchlistSearch);
        bindStockSearchInput(container.querySelector('#stockSearchInput'));
    };
    
    if(!state.watchlist.length) { 
        updateWatchlistShell(
            renderLeftListHeader(`自选股池 · 0/${SYS_CONFIG.WATCHLIST_LIMIT}`, { showRefresh: false }),
            '<div class="watchlist-items-empty" aria-hidden="true"></div>'
        );
        return; 
    }
    
    const targets = state.watchlist.map(stock => normalizeSecurityTarget(stock));
    const lHtml = state.watchlist.map((s, index) => {
        const target = targets[index];
        const isSupported = isSupportedWatchlistSecurity(target);
        const displayName = target.name;
        const shortName = getSecurityShortName(target);
        const id = target.secid;
        const d = getVisibleQuoteData(id);
        const statusData = getMergedLiveDailyData(id);
        const lastDate = statusData?.length ? statusData[statusData.length - 1].date : '';
        const rowStatus = isSupported
            ? resolveWatchlistRowStatus(s, statusData, lastDate)
            : { label: '不支持', action: '暂不支持场外基金', detail: '当前仅支持 A 股或交易所 ETF/LOF', toneClass: 'tone-warn' };
        const quoteDisplay = isSupported ? getLeftQuoteDisplay(target) : { priceText: '--', changeText: '--', cl: 'flat' };
        const statusTitle = rowStatus.detail || rowStatus.action || rowStatus.label;
        const positionChangeHtml = rowStatus.positionChange
            ? `<span class="wl-position-change">${escapeHTML(rowStatus.positionChange)}</span>`
            : '';
        const selectTargetAttrs = s._pendingRemove
            ? ''
            : `role="button" tabindex="0" aria-label="查看 ${escapeHTML(displayName)}"`;
        
        return `
            <div class="nav-list-item watchlist-item ${isSupported ? '' : 'is-unsupported '}${target.code === state.stockId ? 'active' : ''}${s._pendingRemove ? ' pending-remove' : ''}" data-code="${escapeHTML(target.code)}">
                <div class="nav-list-main">
                    ${s._pendingRemove ? '' : `
                    <button type="button" class="wl-drag-handle" data-code="${escapeHTML(target.code)}" draggable="true" title="拖动调整顺序" aria-label="拖动或使用上下方向键调整 ${escapeHTML(displayName)} 的顺序">
                        <svg viewBox="0 0 12 18" aria-hidden="true"><circle cx="3" cy="3" r="1.2"></circle><circle cx="9" cy="3" r="1.2"></circle><circle cx="3" cy="9" r="1.2"></circle><circle cx="9" cy="9" r="1.2"></circle><circle cx="3" cy="15" r="1.2"></circle><circle cx="9" cy="15" r="1.2"></circle></svg>
                    </button>`}
                    <div class="lname-wrap watchlist-select-target" ${selectTargetAttrs}>
                        <span class="lname" title="${escapeHTML(displayName)}">${escapeHTML(shortName)}</span>
                        <span class="wl-status ${rowStatus.toneClass}" title="${escapeHTML(statusTitle)}">${rowStatus.label}</span>
                        ${positionChangeHtml}
                    </div>
                    ${s._pendingRemove ? '' : `<button type="button" class="wl-close" title="移除自选股" aria-label="移除 ${escapeHTML(displayName)}">×</button>`}
                </div>
                <div class="nav-list-sub">
                    <div class="wl-sub-left">
                        <span class="lcode mono">${escapeHTML(target.code)}</span>
                    </div>
                    <div class="lquote">
                        <span class="lprice mono ${quoteDisplay.cl}" data-code="${escapeHTML(target.code)}">${quoteDisplay.priceText}</span>
                        <span class="lchange mono ${quoteDisplay.cl}" data-code="${escapeHTML(target.code)}">${quoteDisplay.changeText}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    
    updateWatchlistShell(
        renderLeftListHeader(`自选股池 · ${state.watchlist.length}/${SYS_CONFIG.WATCHLIST_LIMIT}`, { area: 'stock-list' }),
        `<div>${lHtml}</div>`
    );
    // 仅向本次新建的行绑定监听器；外部名称和标识只作为闭包数据，不拼进可执行属性。
    container.querySelectorAll('.watchlist-item').forEach((row, index) => {
        const target = targets[index];
        if (state.watchlist[index]._pendingRemove) return;
        const select = () => {
            if (!isSupportedWatchlistSecurity(target)) return showUnsupportedSecurityNotice();
            selectStock(target.code, target.name, target.secid, target.type, target.tencentSymbol);
        };
        row.addEventListener('click', select);
        row.addEventListener('dragover', event => updateWatchlistDragTarget(event, target.code));
        row.addEventListener('drop', event => dropWatchlistItem(event, target.code));
        const selectTarget = row.querySelector('.watchlist-select-target');
        selectTarget?.addEventListener('click', event => { event.stopPropagation(); select(); });
        selectTarget?.addEventListener('keydown', event => handleWatchlistSelectKeydown(event));
        const handle = row.querySelector('.wl-drag-handle');
        handle?.addEventListener('click', event => event.stopPropagation());
        handle?.addEventListener('dragstart', event => startWatchlistDrag(event, target.code));
        handle?.addEventListener('dragend', finishWatchlistDrag);
        handle?.addEventListener('keydown', event => handleWatchlistDragKeydown(event, target.code));
        row.querySelector('.wl-close')?.addEventListener('click', event => {
            event.stopPropagation();
            removeStock(target.code);
        });
    });
    scrollActiveMobileNavItemIntoView(container);
}

function refreshWatchlistQuotes() {
    (state.watchlist || []).forEach(s => {
        const target = normalizeSecurityTarget(s);
        const quoteDisplay = getLeftQuoteDisplay(target);
        const priceEl = document.querySelector(`#stockNavList .lprice[data-code="${target.code}"]`);
        const changeEl = document.querySelector(`#stockNavList .lchange[data-code="${target.code}"]`);
        if (priceEl) {
            priceEl.textContent = quoteDisplay.priceText;
            priceEl.className = `lprice mono ${quoteDisplay.cl}`;
        }
        if (changeEl) {
            changeEl.textContent = quoteDisplay.changeText;
            changeEl.className = `lchange mono ${quoteDisplay.cl}`;
        }
    });
}

function refreshIndexListQuotes() {
    INDEX_IDS.forEach(id => {
        const quoteDisplay = getLeftQuoteDisplay(id);
        const priceEl = document.querySelector(`#indexNavList .lprice[data-code="${id}"]`);
        const changeEl = document.querySelector(`#indexNavList .lchange[data-code="${id}"]`);
        if (priceEl) {
            priceEl.textContent = quoteDisplay.priceText;
            priceEl.className = `lprice mono ${quoteDisplay.cl}`;
        }
        if (changeEl) {
            changeEl.textContent = quoteDisplay.changeText;
            changeEl.className = `lchange mono ${quoteDisplay.cl}`;
        }
    });
}

function toggleMA(n) { 
    if(state.activeMAs.includes(n)) {
        state.activeMAs = state.activeMAs.filter(v => v !== n); 
    } else {
        state.activeMAs.push(n); 
    }
    state.activeMAs.sort((a, b) => a - b); 
    renderMASelector(); 
    redrawCurrentViewport(); 
}

function renderMASelector() { 
    const c = document.getElementById('indicatorGroup'); 
    if(c) {
        c.innerHTML = MA_OPTIONS.map(n => { 
            const isActive = state.activeMAs.includes(n);
            const color = MA_COLORS[n]; 
            return `
                <label class="ma-checkbox" style="color:${isActive ? color : 'var(--text-dim)'}">
                    <input type="checkbox" ${isActive ? 'checked' : ''} onchange="toggleMA(${n})">
                    <span class="check-box" style="border-color:${color}; background-color:${isActive ? color : 'transparent'}"></span>
                    MA${n}
                </label>
            `; 
        }).join(''); 
    }
}

function redrawCurrentViewport() {
    if (typeof drawViewport === 'function') drawViewport();
    else draw();
}

function suppressStaleHoverSelection() {
    if (typeof suppressChartHoverSelection === 'function') {
        suppressChartHoverSelection();
        return;
    }
    if (typeof pendingHoverIdx !== 'undefined') pendingHoverIdx = -1;
    if (typeof hoverRAF !== 'undefined' && hoverRAF) {
        cancelAnimationFrame(hoverRAF);
        hoverRAF = null;
    }
    if (typeof chartHoverSuppressUntil !== 'undefined') chartHoverSuppressUntil = Date.now() + 350;
}

function stepChartDay(delta) {
    const data = getActiveData();
    const idx = state.lockIdx + delta;
    if (!data?.length || idx < 0 || idx >= data.length) return;
    const mobileRange = isCompactMobileLayout() ? getVisibleRange(data) : null;
    applyHistoryNavigationState({ lockIdx: idx, isFrozen: idx < data.length - 1 });
    if (!state.isFrozen) {
        suppressStaleHoverSelection();
        resetViewportToLatest(data);
    } else if (mobileRange) {
        // 窗内只移动选中线，跨边界才让图表跟进一根。
        const end = idx < mobileRange.start ? idx + mobileRange.length - 1 : Math.max(mobileRange.end, idx);
        state.viewport = { mode: 'pan', endIdx: end, anchorIdx: idx };
    } else {
        anchorViewportAt(idx);
    }
    clearStaleTooltips();
    redrawCurrentViewport();
    safeUpdateSidebar();
    if (typeof updateNavCapsuleVisuals === 'function') updateNavCapsuleVisuals(idx, data.length);
    updateFreezeBadge();
}

function prevDay() { stepChartDay(-1); }
function nextDay() { stepChartDay(1); }

function resetLatest() {
    const rd = getActiveData();
    if(rd) {
        suppressStaleHoverSelection();
        applyHistoryNavigationState({ lockIdx: rd.length - 1, isFrozen: false });
        resetViewportToLatest(rd);
        clearStaleTooltips();
        redrawCurrentViewport();
        safeUpdateSidebar();
        updateNavCapsuleVisuals(rd.length - 1, rd.length);
        updateFreezeBadge();
    }
}

function toggleDialogOverlay(overlay, { beforeOpen, fallbackFocus } = {}) {
    if (!overlay) return;
    const opening = !overlay.classList.contains('show');
    if (opening) {
        beforeOpen?.();
        const currentFocus = document.activeElement;
        overlay._returnFocus = currentFocus?.offsetParent !== null ? currentFocus : fallbackFocus;
        overlay.classList.add('show');
        requestAnimationFrame(() => overlay.querySelector('.sg-close, button, [href], input, [tabindex]:not([tabindex="-1"])')?.focus());
        return;
    }
    overlay.classList.remove('show');
    const returnFocus = overlay._returnFocus || fallbackFocus;
    overlay._returnFocus = null;
    requestAnimationFrame(() => returnFocus?.isConnected !== false && returnFocus?.focus?.());
}

function toggleHelp() {
    toggleDialogOverlay(document.getElementById('helpOverlay'), { fallbackFocus: document.getElementById('btnHelp') });
}

function isHeaderMoreMenuOpen() {
    const menu = document.getElementById('headerMoreMenu');
    return !!menu && !menu.hidden;
}

function closeHeaderMoreMenu(options = {}) {
    const menu = document.getElementById('headerMoreMenu');
    const trigger = document.getElementById('btnMore');
    if (!menu || !trigger) return;
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (options.restoreFocus) trigger.focus();
}

function openHeaderMoreMenu(options = {}) {
    const menu = document.getElementById('headerMoreMenu');
    const trigger = document.getElementById('btnMore');
    if (!menu || !trigger) return;
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    if (options.focusFirst) menu.querySelector('[role="menuitem"]')?.focus();
}

function toggleHeaderMoreMenu(event) {
    event?.stopPropagation();
    if (isHeaderMoreMenuOpen()) closeHeaderMoreMenu();
    else openHeaderMoreMenu();
}

function handleHeaderMoreTriggerKeydown(event) {
    if (event.key === 'ArrowDown') {
        event.preventDefault();
        event.stopPropagation();
        openHeaderMoreMenu({ focusFirst: true });
    } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeHeaderMoreMenu();
    }
}

function handleHeaderMoreMenuKeydown(event) {
    const menu = document.getElementById('headerMoreMenu');
    const items = Array.from(menu?.querySelectorAll('[role="menuitem"]') || []);
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement);
    let nextIndex = currentIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeHeaderMoreMenu({ restoreFocus: true });
        return;
    } else {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    items[nextIndex].focus();
}

function runHeaderMoreAction(event, action) {
    event?.stopPropagation();
    closeHeaderMoreMenu();
    if (action === 'performance') togglePerfPanel();
    else if (action === 'reset') handleClearCache();
}

document.addEventListener('click', event => {
    const wrap = document.getElementById('headerMoreWrap');
    if (wrap && !wrap.contains(event.target)) closeHeaderMoreMenu();
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isHeaderMoreMenuOpen()) {
        event.preventDefault();
        closeHeaderMoreMenu({ restoreFocus: true });
    }
});

function isBackgroundPerfTrace(item) {
    const label = String(item?.label || '');
    return [
        'cachedFetchRefresh',
        'cachedFetchRefreshApply',
        'refreshSidebarRealtime',
        'syncData'
    ].includes(label);
}

function splitPerfItems(items) {
    return (items || []).reduce((groups, item) => {
        if (isBackgroundPerfTrace(item)) groups.background.push(item);
        else groups.interaction.push(item);
        return groups;
    }, { interaction: [], background: [] });
}

function renderPerfPanel() {
    const panel = document.getElementById('perfPanel');
    if (!panel) return;

    const traces = (window.__DG_PERF__?.traces || []).slice().reverse();
    const baseline = window.__DG_PERF__?.baseline?.() || [];
    const traceGroups = splitPerfItems(traces);
    const baselineGroups = splitPerfItems(baseline);
    const longTaskSummary = window.__DG_PERF__?.longTaskSummary?.() || { count: 0, avg: 0, max: 0, last: 0 };
    const longTaskHtml = longTaskSummary.count ? `
        <div class="perf-item">
            <div class="perf-item-head">
                <div class="perf-item-title">长任务</div>
                <div class="perf-item-total mono">峰值 ${longTaskSummary.max}ms</div>
            </div>
            <div class="perf-item-meta">次数 ${longTaskSummary.count} · 平均 ${longTaskSummary.avg}ms · 最近 ${longTaskSummary.last}ms</div>
        </div>
    ` : '<div class="perf-empty">暂无浏览器长任务记录。</div>';
    const renderBaselineList = (items, emptyText) => items.length ? items.map(item => {
        const title = item.path ? `${item.label} · ${item.path}` : item.label;
        return `
            <div class="perf-item">
                <div class="perf-item-head">
                    <div class="perf-item-title">${escapeHTML(title)}</div>
                    <div class="perf-item-total mono">平均 ${item.avg}ms</div>
                </div>
                <div class="perf-item-meta">次数 ${item.count} · 峰值 ${item.max}ms · 最近 ${item.last}ms</div>
            </div>
        `;
    }).join('') : `<div class="perf-empty">${escapeHTML(emptyText)}</div>`;
    const baselineHtml = `
        <div class="perf-section-note">交互手感：点击、切换、绘图等用户能直接感到的耗时。</div>
        <div class="perf-list">${renderBaselineList(baselineGroups.interaction, '暂无交互性能基线。')}</div>
        <div class="perf-item-title perf-subheading">后台同步</div>
        <div class="perf-section-note">后台同步：网络等待或刷新应用，不直接代表点击卡顿。</div>
        <div class="perf-list">${renderBaselineList(baselineGroups.background, '暂无后台同步性能基线。')}</div>
    `;
    const renderTraceList = (items, emptyText) => items.length ? items.map(item => {
        const metaEntries = Object.entries(item.meta || {});
        const refreshPath = metaEntries.find(([k]) => k === 'path')?.[1] || '';
        const meta = metaEntries.filter(([k]) => k !== 'path').map(([k, v]) => `${k}: ${v}`).join(' · ');
        const steps = (item.steps || []).map(step => `
            <div class="perf-step">
                <span class="step-name">${escapeHTML(step.step)}</span>
                <span class="mono">${step.duration}ms</span>
            </div>
        `).join('');
        return `
            <div class="perf-item">
                <div class="perf-item-head">
                    <div class="perf-item-title">${escapeHTML(item.label)}</div>
                    <div class="perf-item-total mono">${item.total}ms</div>
                </div>
                ${refreshPath ? `
                <div class="perf-path-row">
                    <span class="perf-path-label">刷新路径</span>
                    <span class="perf-path-value mono">${escapeHTML(refreshPath)}</span>
                </div>
                ` : ''}
                <div class="perf-item-meta">${escapeHTML(meta || '无额外信息')}</div>
                <div class="perf-steps">${steps || '<div class="perf-item-meta">无分步记录</div>'}</div>
            </div>
        `;
    }).join('') : `<div class="perf-empty">${escapeHTML(emptyText)}</div>`;
    const interactionHtml = renderTraceList(traceGroups.interaction, '切换标的或周期后，这里会显示交互耗时。');
    const backgroundHtml = renderTraceList(traceGroups.background, '暂无后台同步记录。');

    panel.innerHTML = `
        <div class="sg-header">
            <h2 id="perfDialogTitle">性能诊断</h2>
            <button type="button" class="sg-close" onclick="togglePerfPanel()" title="关闭性能诊断" aria-label="关闭性能诊断">×</button>
        </div>
        <div class="sg-body">
            <div class="perf-toolbar">
                <button type="button" onclick="renderPerfPanel()">刷新</button>
                <button type="button" onclick="copyPerfSummary()">复制摘要</button>
                <button type="button" onclick="clearPerfSummary()">清空记录</button>
            </div>
            <div class="perf-item-title perf-root-heading">性能基线</div>
            <div class="perf-list">${baselineHtml}</div>
            <div class="perf-item-title perf-section-heading">长任务</div>
            <div class="perf-list">${longTaskHtml}</div>
            <div class="perf-item-title perf-section-heading">交互手感</div>
            <div class="perf-list">${interactionHtml}</div>
            <div class="perf-item-title perf-section-heading">后台同步</div>
            <div class="perf-section-note">网络等待或刷新应用，不直接代表点击卡顿。</div>
            <div class="perf-list">${backgroundHtml}</div>
        </div>
    `;
}

function togglePerfPanel() {
    const overlay = document.getElementById('perfOverlay');
    if (!overlay) return;
    toggleDialogOverlay(overlay, {
        beforeOpen: renderPerfPanel,
        fallbackFocus: document.getElementById('btnMore')
    });
}

async function copyPerfSummary() {
    const text = JSON.stringify(window.__DG_PERF__?.summary() || [], null, 2);
    try {
        await navigator.clipboard.writeText(text);
        await customAlert('性能摘要已复制。');
    } catch (e) {
        await customAlert('复制失败，请稍后重试。');
    }
}

function clearPerfSummary() {
    if (window.__DG_PERF__) {
        window.__DG_PERF__.traces = [];
        window.__DG_PERF__.longTasks = [];
    }
    renderPerfPanel();
}

function formatSectorTrendTime(timestamp, includeDate = false) {
    if (!Number.isFinite(Number(timestamp)) || Number(timestamp) <= 0) return '--';
    const options = includeDate
        ? { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }
        : { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false };
    return new Intl.DateTimeFormat('zh-CN', options).format(new Date(Number(timestamp)));
}

function formatExternalLeadTradingDate(timestamp) {
    if (!Number.isFinite(Number(timestamp)) || Number(timestamp) <= 0) return '';
    const parts = {};
    new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date(Number(timestamp))).forEach(part => { parts[part.type] = part.value; });
    return parts.month && parts.day ? `${parts.month}/${parts.day}` : '';
}

function formatSectorTrendSigned(value, decimals = 2, suffix = '') {
    const number = finiteMarketNumber(value);
    if (!Number.isFinite(number)) return '--';
    const normalized = Math.abs(number) < Math.pow(10, -decimals) / 2 ? 0 : number;
    return `${normalized > 0 ? '+' : ''}${normalized.toFixed(decimals)}${suffix}`;
}

function formatSectorTrendAmount(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return '--';
    if (amount >= 1e8) return `${(amount / 1e8).toFixed(amount >= 1e10 ? 0 : 1)}亿`;
    if (amount >= 1e4) return `${(amount / 1e4).toFixed(0)}万`;
    return amount.toFixed(0);
}

function getSectorTrendMetricClass(value) {
    const number = Number(value);
    return number > 0 ? 'up' : (number < 0 ? 'down' : 'flat');
}

function renderExternalLeadStrip() {
    loadExternalLeadStripCache();
    const container = document.getElementById('externalLeadStrip');
    if (!container) return;
    const strip = container.closest?.('section');
    if (strip) {
        const now = getBJDate();
        const preOpen = isTradingDay(formatBJDate(now)) && now.getHours() * 60 + now.getMinutes() < 9 * 60 + 30;
        const next = document.getElementById(preOpen ? 'sectorLeadersTitle' : 'sectorConceptTitle')?.closest('section');
        if (next && strip.nextElementSibling !== next) next.before(strip);
    }
    const themes = externalLeadStripState.themes.length
        ? externalLeadStripState.themes
        : buildExternalLeadStripThemes(externalLeadStripState.items || {});
    container.innerHTML = themes.map(theme => {
        const average = Number.isFinite(theme.averageChangePct)
            ? formatSectorTrendSigned(theme.averageChangePct, 2, '%')
            : '--';
        const changeClass = getSectorTrendMetricClass(theme.averageChangePct);
        const symbol = theme.state === '隔夜偏强' ? '▲' : (theme.state === '隔夜偏弱' ? '▼' : (theme.state === '隔夜分化' ? '◆' : '◇'));
        const anchorKeys = new Set((theme.anchorEvidence || []).map(item => item.key));
        const evidence = theme.evidence.length
            ? theme.evidence.map(item => `${anchorKeys.has(item.key) ? '主' : '确认'} ${item.name} ${formatSectorTrendSigned(item.changePct, 2, '%')}${item.stale ? '（缓存）' : ''}`).join(' · ')
            : '等待美股行情证据';
        const industries = theme.industries.join('、');
        const shortIndustries = theme.shortIndustries.join('/');
        const title = `${theme.name}｜${evidence}｜主方向加权变化 ${average} → ${theme.direction}：${industries}｜仅作外部环境推测，待 A 股确认`;
        return `
            <div class="external-env-strip-item ${theme.tone}" title="${escapeHTML(title)}" aria-label="${escapeHTML(title)}">
                <span class="external-env-strip-theme">${escapeHTML(theme.shortName)}</span>
                <span class="external-env-strip-change mono ${changeClass}">${symbol} ${average}</span>
                <span class="external-env-strip-arrow">→</span>
                <span class="external-env-strip-industries">${escapeHTML(shortIndustries)}</span>
            </div>
        `;
    }).join('');
    const metaEl = document.getElementById('externalLeadStripMeta');
    if (metaEl) {
        const items = Object.values(externalLeadStripState.items || {});
        const count = items.length;
        const tradingDates = Array.from(new Set(items.map(item => formatExternalLeadTradingDate(item.quoteAt)).filter(Boolean))).sort();
        const tradingDateText = tradingDates.length === 1
            ? `美股 ${tradingDates[0]} 收盘`
            : (tradingDates.length > 1 ? '美股日期不一致' : '美股日期待确认');
        const cachePrefix = externalLeadStripState.status === 'cached'
            ? '缓存 · '
            : (externalLeadStripState.status === 'partial' ? '部分缓存 · ' : '');
        if (externalLeadStripState.status === 'loading') metaEl.textContent = count ? `更新中 · ${tradingDateText}` : '正在更新外盘';
        else if (count) metaEl.textContent = `${cachePrefix}${tradingDateText}`;
        else metaEl.textContent = externalLeadStripState.status === 'error' ? '外盘暂不可用' : '等待外盘';
        const fetchedText = externalLeadStripState.fetchedAt ? `北京时间 ${formatSectorTrendTime(externalLeadStripState.fetchedAt, true)} 获取` : '尚无获取时间';
        metaEl.title = [
            `${count}/${Object.keys(EXTERNAL_LEAD_STRIP_CONFIG.ITEMS).length} 项外盘证据`,
            tradingDates.length > 1 ? `交易日 ${tradingDates.join('、')}` : '',
            fetchedText,
            externalLeadStripState.error
        ].filter(Boolean).join(' · ');
    }
    updateExternalRefreshButton();
}

function getSectorTrendLead(summary, groups) {
    if (!(summary.totalCount > (summary.insufficientCount || 0))) return '没有足够的行业数据，暂不能判断上涨趋势。';
    const n = summary.uptrendCount;
    if (n > 0) {
        const names = groups.uptrend.slice(0, 2).map(b => b.name);
        const subject = names.length ? names.join('、') + (n > names.length ? `等 ${n} 个行业` : '') : `${n} 个行业`;
        return `${subject}符合上涨趋势条件。`;
    }
    const watch = groups.turning[0], spike = groups.momentum[0];
    const context = watch ? `；${watch.name}处于转强观察，尚需确认` : spike ? `；${spike.name}当日涨幅突出，但还不算趋势` : '';
    return `已判定的行业中未见上涨趋势${context}。`;
}

function formatSectorMove({ name, from, to }) {
    if (to === 'neutral') return `${name}退出${SECTOR_GROUP_NAMES[from]}，本轮未入三组`;
    if (from === 'neutral') return `${name}新进入${SECTOR_GROUP_NAMES[to]}`;
    return `${name}从${SECTOR_GROUP_NAMES[from]}转入${SECTOR_GROUP_NAMES[to]}`;
}

function renderSectorKeyChanges(comparison) {
    if (!comparison?.comparable) return ''; // 无对照原因在概览下方说明。
    const moves = comparison.moves;
    if (!moves.length) return '<p class="sector-key-changes"><strong>对比变化</strong>可对照行业的分类均未改变。</p>';
    // 优先各选一例进入、退出上涨趋势，避免同方向变化占满摘要。
    const chosen = new Set();
    const enter = moves.find(m => m.from === 'turning' && m.to === 'uptrend') || moves.find(m => m.to === 'uptrend');
    const exit = moves.find(m => m.from === 'uptrend');
    if (enter) chosen.add(enter);
    if (exit) chosen.add(exit);
    for (const m of moves) { if (chosen.size === 2) break; chosen.add(m); }
    const rest = moves.filter(m => !chosen.has(m));
    const text = m => escapeHTML(formatSectorMove(m));
    return `<p class="sector-key-changes"><strong>对比变化</strong>${[...chosen].map(text).join('；')}。</p>` + (rest.length
        ? `<details class="sector-other-moves"><summary>其余 ${rest.length} 项变化</summary><ul>${rest.map(m => `<li>${text(m)}</li>`).join('')}</ul></details>` : '');
}

function formatSectorScanScope(summary) {
    const scanned = summary.totalCount || 0, total = summary.industryTotal;
    if (!Number.isSafeInteger(total) || total <= 0) return `已获取 ${scanned} 个行业（总数未知）`;
    if (scanned < total) return `已获取 ${scanned} / ${total} 个行业，仅统计已获取部分`;
    if (scanned !== total || summary.industryComplete === false) return `已获取 ${scanned} 个行业，覆盖范围待核对`;
    return `已扫描 ${scanned} 个行业`;
}

function renderSectorTrendOverview() {
    const container = document.getElementById('sectorTrendOverview');
    if (!container) return;
    if (isSectorTrendUnavailable()) {
        container.innerHTML = `
            <div class="sector-workspace-state is-error" role="alert">
                <div class="sector-workspace-state-kicker">行情连接异常</div>
                <h3>板块行情暂不可用</h3>
                <p>未取得可用于趋势统计的板块快照，因此不会把缺失数据显示为 0。</p>
                <button type="button" id="sectorRetryBtn" class="state-retry-action" onclick="handleExternalRefresh()">重新扫描板块</button>
            </div>`;
        return;
    }
    if ((sectorTrendState.status === 'idle' || sectorTrendState.status === 'loading') && !hasSectorTrendSnapshot()) {
        container.innerHTML = `
            <div class="sector-workspace-state" role="status">
                <div class="sector-workspace-state-kicker">正在准备行情</div>
                <h3>${sectorTrendState.status === 'loading' ? '正在扫描板块趋势' : '等待首次扫描'}</h3>
                <p>扫描完成后会显示上涨趋势、转强观察和单日异动。</p>
            </div>`;
        return;
    }
    const summary = sectorTrendState.summary || {};
    const scanned = summary.totalCount || 0, missing = summary.insufficientCount || 0;
    const counts = scanned > missing ? ` · 转强观察 ${summary.turningCount || 0} 个 · 单日异动 ${summary.momentumCount || 0} 个` : '';
    container.innerHTML = `<article class="sector-brief">
        <h3>${escapeHTML(getSectorTrendLead(summary, sectorTrendState.groups))}</h3>
        ${sectorTrendState.status === 'cached' ? '' : renderSectorKeyChanges(sectorTrendState.comparison)}
        <p class="sector-brief-counts">${escapeHTML(formatSectorScanScope(summary))}${missing ? ` · ${missing} 个数据不足` : ''}${counts}</p>
    </article>`;
}

function renderSectorTrendCandidates(board) {
    const candidates = Array.isArray(board.candidates) ? board.candidates : [];
    if (!candidates.length) return `<div class="sector-candidate-empty">${sectorTrendState.candidateStatuses?.[board.key] === 'loading' ? '正在补充活跃个股…' : '暂无可用活跃个股'}</div>`;
    return candidates.map(candidate => `
        <span class="sector-candidate-chip">
            <span>${escapeHTML(normalizeStockDisplayName(candidate.code, candidate.name))}</span>
            <span class="mono">${escapeHTML(candidate.code)} · ${formatSectorTrendSigned(candidate.changePct, 2, '%')}</span>
        </span>
    `).join('');
}

function renderSectorConceptHighlights() {
    const container = document.getElementById('sectorConceptHighlights');
    if (!container) return;
    const concepts = Array.isArray(sectorTrendState.concepts) ? sectorTrendState.concepts : [];
    if (!concepts.length) {
        const copy = { loading: '正在加载概念热点…', error: '本轮未取得概念热点数据。' };
        container.innerHTML = `<div class="sector-concept-empty">${copy[sectorTrendState.conceptStatus] || '暂无概念热点数据。'}</div>`;
        return;
    }
    container.innerHTML = concepts.map((concept, index) => {
        const leader = concept.candidates?.[0];
        return `
            <article class="sector-concept-row">
                <div class="sector-concept-identity">
                    <strong>${index + 1}. ${escapeHTML(concept.name)}</strong>
                    <span class="mono">${escapeHTML(concept.code)}</span>
                </div>
                <div><span>今日</span><strong class="mono ${getSectorTrendMetricClass(concept.changePct)}">${formatSectorTrendSigned(concept.changePct, 2, '%')}</strong></div>
                <div><span>5日</span><strong class="mono ${getSectorTrendMetricClass(concept.return5)}">${formatSectorTrendSigned(concept.return5, 2, '%')}</strong></div>
                <div><span>10日</span><strong class="mono ${getSectorTrendMetricClass(concept.return10)}">${formatSectorTrendSigned(concept.return10, 2, '%')}</strong></div>
                <div>
                    <span>代表股</span>
                    <span class="sector-concept-leader">${leader ? `<span class="sector-concept-leader-name">${escapeHTML(normalizeStockDisplayName(leader.code, leader.name))}</span><span class="sector-concept-leader-code mono">${escapeHTML(leader.code)}</span>` : '--'}</span>
                </div>
            </article>
        `;
    }).join('');
}

// 单个行业按需预览：悬停短暂停留才请求，点击（含键盘）固定；同一时刻只保留一个请求。
const sectorPreview = { timer: 0, anchor: null, pinned: false, controller: null };

function closeSectorHistoryPreview() {
    clearTimeout(sectorPreview.timer);
    if (sectorPreview.anchor) {
        sectorPreview.anchor.querySelector('button').setAttribute('aria-expanded', 'false');
        sectorPreview.anchor.querySelector('.sector-history-panel').hidden = true;
    }
    sectorPreview.controller?.abort();
    Object.assign(sectorPreview, { timer: 0, anchor: null, pinned: false, controller: null });
}

function sectorHistoryPointer(anchor, entering) {
    clearTimeout(sectorPreview.timer);
    if (sectorPreview.pinned) return;
    if (entering) {
        if (sectorPreview.anchor && sectorPreview.anchor !== anchor) closeSectorHistoryPreview();
        sectorPreview.timer = setTimeout(() => openSectorHistoryPreview(anchor, false), 220);
    }
    else if (sectorPreview.anchor === anchor) sectorPreview.timer = setTimeout(closeSectorHistoryPreview, 140);
}

function sectorHistoryChart(rows) {
    const values = rows.map(row => row.close), first = rows[0], last = rows.at(-1);
    const min = Math.min(...values), max = Math.max(...values);
    const points = values.map((v, i) => `${(3 + i * 274 / (values.length - 1)).toFixed(1)},${(max === min ? 39 : 74 - 70 * (v - min) / (max - min)).toFixed(1)}`).join(' ');
    const change = formatSectorTrendSigned((last.close / first.close - 1) * 100, 2, '%');
    return `<div class="sector-history-value"><strong class="mono">${last.close.toFixed(2)}</strong> 收盘点位 · 区间 ${change}</div>
        <svg viewBox="0 0 280 78" role="img" aria-label="收盘走势：区间最低 ${min.toFixed(2)}，最高 ${max.toFixed(2)}"><path d="M3 4H277 M3 39H277 M3 74H277"/><polyline points="${points}"/></svg>
        <div class="sector-history-dates mono"><span>${first.date}</span><span>${last.date}</span></div>
        <div class="sector-history-caption">${rows.length} 个交易日 · 截至 ${last.date} 收盘</div>`;
}

async function openSectorHistoryPreview(anchor, pin) {
    clearTimeout(sectorPreview.timer);
    if (sectorPreview.anchor === anchor) {
        if (pin && sectorPreview.pinned) closeSectorHistoryPreview();
        else if (pin) sectorPreview.pinned = true;
        return;
    }
    if (!pin && sectorPreview.pinned) return;
    closeSectorHistoryPreview();
    if (!anchor.isConnected || state.tab !== 'external' || document.hidden) return;
    const panel = anchor.querySelector('.sector-history-panel');
    const content = panel.querySelector('.sector-history-body');
    const controller = new AbortController();
    Object.assign(sectorPreview, { anchor, pinned: pin, controller });
    anchor.querySelector('button').setAttribute('aria-expanded', 'true');
    content.textContent = '正在读取收盘走势…';
    panel.hidden = false;
    const rect = anchor.getBoundingClientRect();
    panel.style.left = Math.min(0, window.innerWidth - rect.left - panel.offsetWidth - 12) + 'px';
    panel.classList.toggle('above', rect.bottom + 190 > window.innerHeight && rect.top > 230);
    try {
        const rows = await loadSectorClosingPrices(anchor.dataset.code, controller.signal);
        if (!controller.signal.aborted) content.innerHTML = sectorHistoryChart(rows);
    } catch (_) {
        if (!controller.signal.aborted) content.textContent = '历史走势暂不可用，稍后可再试。';
    }
}

document.addEventListener('pointerdown', e => {
    if (sectorPreview.anchor && !sectorPreview.anchor.contains(e.target)) closeSectorHistoryPreview();
});
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSectorHistoryPreview();
});

function renderSectorHistoryEntry(board) {
    const code = escapeHTML(board.code), name = escapeHTML(board.name);
    return `<div class="sector-history-entry" data-code="${code}" onpointerenter="sectorHistoryPointer(this, true)" onpointerleave="sectorHistoryPointer(this, false)" onfocusout="if (!this.contains(event.relatedTarget)) closeSectorHistoryPreview()">
        <button type="button" class="sector-history-trigger" aria-label="${name}：看走势" aria-expanded="false" aria-controls="sectorHistory-${code}" onclick="openSectorHistoryPreview(this.parentElement, true)">看走势</button>
        <div id="sectorHistory-${code}" class="sector-history-panel" hidden role="region" aria-label="${name}历史走势"><strong>${name} · 近 60 日走势</strong><div class="sector-history-body" aria-live="polite"></div></div>
    </div>`;
}

function formatSectorBreadth(value) {
    if (!Number.isFinite(value)) return '--';
    const rounded = Number(value.toFixed(1));
    return ((rounded === 50 || rounded === 55) && value < rounded ? '<' : '') + rounded + '%';
}

function getSectorEntryReason(board) {
    const breadth = `上涨家数占 ${formatSectorBreadth(board.breadthPct)}`;
    const change = v => formatSectorTrendSigned(v, 2, '%');
    if (board.trendState === 'uptrend') return `近5日、10日、60日涨幅均为正，${breadth}。`;
    if (board.trendState === 'turning') {
        const support = board.return10 > 0 ? '近10日也为正' : '近5日表现高于行业中位数';
        return `近5日 ${change(board.return5)}，${support}；${breadth}。`;
    }
    if (board.trendState === 'momentum') {
        const lag = [[5, board.return5], [10, board.return10], [60, board.return60]].find(([, v]) => Number.isFinite(v) && v <= 0);
        return `当日 ${change(board.changePct)}，但${lag ? `近${lag[0]}日涨幅尚未转正` : '上涨的成分股不足55%'}。`;
    }
    return '数据不足，暂不解释入组原因。';
}

function renderSectorTrendCards(targetId, boards, emptyCopy, group) {
    const container = document.getElementById(targetId);
    if (!container) return;
    const comparison = sectorTrendState.status === 'cached' ? null : sectorTrendState.comparison;
    const exits = comparison?.moves.filter(m => m.from === group) || [];
    const exitName = m => `${escapeHTML(m.name)}（${m.to === 'neutral' ? '本轮未入三组' : '转入' + SECTOR_GROUP_NAMES[m.to]}）`;
    const exitText = exits.length ? `<div class="sector-group-exits"><strong>已退出本组 · ${exits.length}</strong> ${exits.slice(0, 5).map(exitName).join('、')}${exits.length > 5 ? `<details><summary>另 ${exits.length - 5} 个</summary>${exits.slice(5).map(exitName).join('、')}</details>` : ''}</div>` : '';
    if (!boards?.length) {
        const summary = sectorTrendState.summary;
        const unknown = summary.totalCount > 0 && summary.insufficientCount === summary.totalCount;
        container.innerHTML = `<div class="sector-trend-empty">${unknown ? '行业数据不足，暂不能判断本组。' : escapeHTML(emptyCopy)}</div>` + exitText;
        return;
    }
    const openCodes = new Set([...container.querySelectorAll('details[data-sector-detail][open]')].map(el => el.dataset.sectorDetail));
    const focused = document.activeElement?.closest?.('details[data-sector-detail] > summary');
    const focusCode = focused && container.contains(focused) ? focused.parentElement.dataset.sectorDetail : null;
    container.innerHTML = boards.map((board, index) => {
        const breadthText = board.memberCount
            ? `${board.upCount}涨 / ${board.downCount}跌 / ${board.flatCount}平`
            : '成分广度暂缺';
        const flowText = Number.isFinite(board.mainFlowPct)
            ? `主力净流入占比 ${formatSectorTrendSigned(board.mainFlowPct, 2, '%')}`
            : '资金数据暂缺';
        return `
            <article class="sector-trend-card" aria-label="${escapeHTML(`${board.name}，${board.trendLabel}`)}">
                <div class="sector-trend-card-head">
                    <div class="sector-name-row"><h3>${index + 1}. ${escapeHTML(board.name)}</h3>
                        ${comparison?.labels[board.code] ? `<span class="sector-membership${comparison.labels[board.code] === '新进入' ? ' is-new' : ''}">${comparison.labels[board.code]}</span>` : ''}
                    </div>
                    ${renderSectorHistoryEntry(board)}
                </div>
                <p class="sector-entry-reason">${escapeHTML(getSectorEntryReason(board))}</p>
                <div class="sector-trend-invalid"><strong>接下来看</strong><span>${escapeHTML(board.invalidCondition || '等待更完整数据后再判断。')}</span></div>
                <details class="sector-details" data-sector-detail="${escapeHTML(board.code)}"${openCodes.has(board.code) ? ' open' : ''}>
                    <summary>查看指标与参考</summary>
                    <div class="sector-detail-body">
                        <div class="sector-detail-meta">行业代码 ${escapeHTML(board.code)} · 排序用趋势分 ${Number.isFinite(board.score) ? board.score : '--'}</div>
                        <div class="sector-trend-metrics">
                            <div><span>今日</span><strong class="mono ${getSectorTrendMetricClass(board.changePct)}">${formatSectorTrendSigned(board.changePct, 2, '%')}</strong></div>
                            <div><span>5日</span><strong class="mono ${getSectorTrendMetricClass(board.return5)}">${formatSectorTrendSigned(board.return5, 2, '%')}</strong></div>
                            <div><span>10日</span><strong class="mono ${getSectorTrendMetricClass(board.return10)}">${formatSectorTrendSigned(board.return10, 2, '%')}</strong></div>
                            <div><span>60日</span><strong class="mono ${getSectorTrendMetricClass(board.return60)}">${formatSectorTrendSigned(board.return60, 2, '%')}</strong></div>
                            <div><span>5日较行业中位数</span><strong class="mono ${getSectorTrendMetricClass(board.relative5)}">${formatSectorTrendSigned(board.relative5, 2, ' 个百分点')}</strong></div>
                            <div><span>上涨覆盖</span><strong class="mono">${escapeHTML(formatSectorBreadth(board.breadthPct))}</strong></div>
                        </div>
                        <div class="sector-trend-evidence">
                            <span>${escapeHTML(breadthText)}</span>
                            <span>成交额 ${escapeHTML(formatSectorTrendAmount(board.amount))}</span>
                            <span class="${getSectorTrendMetricClass(board.mainFlowPct)}">${escapeHTML(flowText)}</span>
                        </div>
                        ${board.etfMappingChecked ? `
                            <div class="sector-trend-etf">
                                <span>${board.etfMapping?.relation === 'related' ? '相近参考（非直接对应）' : '官方指数 / 参考 ETF'}</span>
                                ${board.etfMapping
                                    ? `<strong>${escapeHTML(board.etfMapping.indexName)}${board.etfMapping.indexCode ? ` <em class="mono">${escapeHTML(board.etfMapping.indexCode)}</em>` : ''}</strong><strong>${escapeHTML(board.etfMapping.etfName)} <em class="mono">${escapeHTML(board.etfMapping.etfCode)}</em></strong>`
                                    : '<strong class="is-unmapped">暂无稳定对应 ETF</strong>'}
                            </div>
                        ` : ''}
                        <div class="sector-trend-candidates">
                            <span>当前活跃个股</span>
                            <div data-sector-candidates="${escapeHTML(board.key)}">${renderSectorTrendCandidates(board)}</div>
                        </div>
                    </div>
                </details>
            </article>
        `;
    }).join('') + exitText;
    if (focusCode) container.querySelector(`details[data-sector-detail="${focusCode}"] > summary`)?.focus({ preventScroll: true });
}

function updateExternalRefreshButton() {
    const refreshBtn = document.getElementById('externalRefreshBtn');
    if (!refreshBtn) return;
    const isLoading = sectorTrendState.status === 'loading' || externalLeadStripState.status === 'loading';
    const seconds = Math.ceil(getSectorTrendCooldownRemaining() / 1000);
    refreshBtn.disabled = isLoading || seconds > 0;
    const retry = document.getElementById('sectorRetryBtn');
    if (retry) {
        retry.disabled = refreshBtn.disabled;
        const text = seconds > 0 ? `${seconds} 秒后可重试` : '重新扫描板块';
        if (retry.textContent !== text) retry.textContent = text;
    }
    const icon = refreshBtn.querySelector('svg');
    const label = refreshBtn.querySelector('span');
    if (icon) icon.classList.toggle('spin', isLoading);
    const text = isLoading ? (sectorTrendState.phase === 'supplement' ? '补充中' : '正在扫描')
        : (seconds > 0 && !retry ? `${seconds} 秒后可重扫` : '重新扫描');
    if (label && label.textContent !== text) label.textContent = text;
}

function getSectorTrendWorkspaceStatus() {
    return { key: sectorTrendState.status || 'idle', error: sectorTrendState.error || '' };
}

function hasSectorTrendSnapshot() {
    return !!(sectorTrendState.summary.totalCount || (sectorTrendState.boards && sectorTrendState.boards.length) || (sectorTrendState.concepts && sectorTrendState.concepts.length));
}

function isSectorTrendUnavailable() {
    return sectorTrendState.status === 'error' && !hasSectorTrendSnapshot();
}

function renderSectorTrendWorkspaceStatus() {
    const statusEl = document.getElementById('sectorTrendStatus');
    if (!statusEl) return;
    const snapshotStatus = getSectorTrendWorkspaceStatus();
    if(getMarketRefreshOwnershipNotice())snapshotStatus.key='paused';
    const statusMap = {
        paused:{label:'暂停更新',tone:'data-status-warn',tooltip:getMarketRefreshOwnershipNotice()},
        idle: { label: '等待扫描', tone: 'data-status-info', tooltip: '进入页面后将扫描 A 股行业与概念板块' },
        loading: { label: '正在扫描', tone: 'data-status-info', tooltip: '正在计算板块多周期强度并补充活跃个股' },
        ready: { label: '扫描完成', tone: 'data-status-ok', tooltip: '行业板块已完成趋势排名，概念板块已取今日热点首100' },
        partial: { label: '部分完成', tone: 'data-status-warn', tooltip: snapshotStatus.error || '部分板块或活跃个股数据暂缺' },
        cached: { label: '缓存结果', tone: 'data-status-info', tooltip: snapshotStatus.error || '公开接口暂不可用，当前显示最近扫描结果' },
        error: { label: '暂不可用', tone: 'data-status-warn', tooltip: snapshotStatus.error || '板块行情暂不可用' }
    };
    let status = statusMap[snapshotStatus.key] || statusMap.idle;
    if (snapshotStatus.key === 'loading' && sectorTrendState.phase === 'supplement') {
        status = sectorTrendState.summary.industryComplete === false
            ? { label: '行业未取全', tone: 'data-status-warn', tooltip: '仅统计已获取的行业，正在补充概念热点和活跃个股' }
            : { label: '趋势已就绪', tone: 'data-status-info', tooltip: '行业趋势已完成，正在补充概念热点和活跃个股' };
    }
    statusEl.dataset.currentStatusKey = snapshotStatus.key;
    statusEl.classList.remove('data-status-ok', 'data-status-info', 'data-status-warn');
    statusEl.classList.add(status.tone);
    statusEl.dataset.tooltip = status.tooltip;
    statusEl.title = status.tooltip;
    if (typeof statusEl.setAttribute === 'function') statusEl.setAttribute('aria-label', `${status.label}：${status.tooltip}`);
    else statusEl.ariaLabel = `${status.label}：${status.tooltip}`;
    const label = statusEl.querySelector('.data-status-label');
    if (label) label.textContent = status.label;
}

function renderSectorTrendSnapshot(section = 'all') {
    loadSectorTrendCache();
    const workspace = document.getElementById('externalWorkspace');
    if (workspace) {
        const uiState = isSectorTrendUnavailable()
            ? 'error'
            : (hasSectorTrendSnapshot() && sectorTrendState.status === 'loading'
                ? 'partial'
                : (!hasSectorTrendSnapshot() && (sectorTrendState.status === 'idle' || sectorTrendState.status === 'loading') ? 'loading' : sectorTrendState.status || 'idle'));
        workspace.dataset.uiState = uiState;
    }
    if (section === 'all' || section === 'industry') {
        closeSectorHistoryPreview();
        renderExternalLeadStrip();
        renderSectorTrendOverview();
        renderSectorConceptHighlights();
        renderSectorTrendCards('sectorTrendLeaders', sectorTrendState.groups.uptrend, '可判定的行业中，暂无符合上涨趋势条件的板块。', 'uptrend');
        renderSectorTrendCards('sectorTrendTurning', sectorTrendState.groups.turning, '可判定的行业中，暂无转强观察板块。', 'turning');
        renderSectorTrendCards('sectorTrendMomentum', sectorTrendState.groups.momentum, '当前没有需要单独提醒的单日异动。', 'momentum');
    } else if (section === 'concepts') {
        renderSectorConceptHighlights();
    } else if (section === 'candidates') {
        const boards = new Map(sectorTrendState.boards.map(board => [board.key, board]));
        document.querySelectorAll('[data-sector-candidates]').forEach(el => {
            const board = boards.get(el.dataset.sectorCandidates);
            if (board) el.innerHTML = renderSectorTrendCandidates(board);
        });
    }
    const comparisonEl = document.getElementById('sectorTrendComparison');
    if (comparisonEl) comparisonEl.textContent = sectorTrendState.status === 'cached' ? '当前是缓存快照，暂不判断进出。' : sectorTrendState.comparison?.note || '';
    renderSectorTrendWorkspaceStatus();
    const metaEl = document.getElementById('sectorTrendMeta');
    if (metaEl) {
        const prefix = sectorTrendState.status === 'cached' ? '缓存于' : (sectorTrendState.phase === 'industry' ? '正在更新 · 上次扫描' : '本轮扫描');
        const timestamp = sectorTrendState.fetchedAt ? formatSectorTrendTime(sectorTrendState.fetchedAt, true) : '--';
        metaEl.textContent = hasSectorTrendSnapshot()
            ? `${prefix} ${timestamp}`
            : (sectorTrendState.status === 'loading'
                ? '正在扫描板块趋势'
                : (sectorTrendState.status === 'error' ? '扫描失败 · 暂无可用快照' : '等待首次扫描'));
        metaEl.title = [sectorTrendState.source, sectorTrendState.error].filter(Boolean).join(' · ') || metaEl.textContent;
    }
    updateExternalRefreshButton();
}

let externalReturnSelection = null;

function syncPrimaryNavigationState(tab) {
    document.querySelectorAll('#mainTabs .nav-btn').forEach(btn => {
        const active = btn.dataset.tab === tab;
        btn.classList.toggle('active', active);
        if (active) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });
}

function setPrimaryWorkspace(tab) {
    const marketWorkspace = document.getElementById('marketWorkspace');
    const externalWorkspace = document.getElementById('externalWorkspace');
    const isExternal = tab === 'external';
    if (marketWorkspace) marketWorkspace.hidden = isExternal;
    if (externalWorkspace) externalWorkspace.hidden = !isExternal;
    syncPrimaryNavigationState(tab);
    if (!isExternal) {
        requestAnimationFrame(() => {
            ['main', 'vol', 'macd', 'kdj'].forEach(key => state.charts[key]?.resize?.());
        });
    }
}

function openExternalWorkspace() {
    if (isCompactMobileLayout()) return;
    invalidatePendingSelection();
    if (typeof cancelWorkspaceHydration === 'function') cancelWorkspaceHydration();
    if (typeof releaseChartInteractionBlock === 'function') releaseChartInteractionBlock();
    if (state.tab === 'index' || state.tab === 'stock') {
        externalReturnSelection = { tab: state.tab, mode: state.mode, id: state.id, stockId: state.stockId };
    }
    state.tab = 'external';
    state.mode = 'external';
    state.isFrozen = false;
    setPrimaryWorkspace('external');
    refreshSectorWorkspace();
}

function toggleSectorSupplement(open) {
    if (state.tab !== 'external') return;
    if (!open) { cancelExternalObservationTasks('supplement-closed',true); return; }
    renderSectorTrendSnapshot();
    return Promise.all([refreshSectorTrendSnapshot({reason:'supplement'}),refreshExternalLeadStripSnapshot({reason:'supplement'})]);
}
function refreshSectorWorkspace() {
    const close=refreshSectorClose();
    if (document.getElementById('sectorSupplement')?.open) return Promise.all([close,toggleSectorSupplement(true)]);
    return close;
}

function openMarketWorkspace(tab) {
    const returnSelection = externalReturnSelection;
    if (state.tab === state.mode) {
        if (state.mode === 'index') lastWorkspaceSelection.index = state.id;
        if (state.mode === 'stock') lastWorkspaceSelection.stock = state.stockId;
    }
    if (state.tab === 'external' && typeof cancelExternalObservationTasks === 'function') {
        cancelExternalObservationTasks('workspace-leave');
    }
    if (isCompactMobileLayout() && tab !== state.tab) mobileNavAutoScrollKey = '';
    state.tab = tab;
    setPrimaryWorkspace(tab);
    if (tab === 'index') {
        const id = returnSelection?.tab === 'index' ? returnSelection.id : (getIndexConfig(lastWorkspaceSelection.index) ? lastWorkspaceSelection.index : 'sh');
        document.getElementById('indexNavList').style.display = 'flex';
        document.getElementById('stockNavList').style.display = 'none';
        selectIndex(id || 'sh');
    } else {
        document.getElementById('indexNavList').style.display = 'none';
        document.getElementById('stockNavList').style.display = 'flex';
        renderWatchlist();
        const rememberedCode = returnSelection?.tab === 'stock' ? returnSelection.stockId : lastWorkspaceSelection.stock;
        const savedTarget = state.watchlist.find(item => item.code === rememberedCode && isSupportedWatchlistSecurity(item));
        const nextTarget = savedTarget || getSupportedWatchlistFallback();
        if (nextTarget) selectStock(nextTarget.code, nextTarget.name, nextTarget.secid, nextTarget.type, nextTarget.tencentSymbol);
        else showEmptyWatchlistView();
    }
    externalReturnSelection = null;
}

function switchPrimaryTab(tab) {
    if (!['external', 'index', 'stock'].includes(tab) || tab === state.tab) return;
    if (tab === 'external') openExternalWorkspace();
    else openMarketWorkspace(tab);
}

async function handleExternalRefresh() {
    loadSectorTrendCache();
    if(!canRequestMarketData())claimMarketRefreshLeadership({force:true});
    if(!canRequestMarketData())return sectorTrendState;
    const taskToken=createDataTaskToken(true);
    const remaining = getSectorTrendCooldownRemaining();
    if (remaining > 0) {
        showToast(`为保护行情接口，请 ${Math.ceil(remaining / 1000)} 秒后再更新。`, 'info', 2200);
        return sectorTrendState;
    }

    const [result] = await Promise.all([
        refreshSectorTrendSnapshot({ reason: 'manual' }),
        refreshExternalLeadStripSnapshot({ reason: 'manual' })
    ]);
    if(!isDataTaskCurrent(taskToken))return sectorTrendState;
    if (result.status === 'ready') showToast('板块趋势扫描已完成。', 'success', 1800);
    else if (result.status === 'partial') showToast('本轮扫描部分完成，缺失数据已标注。', 'warn', 2600);
    else if (result.status === 'cached') showToast('本轮扫描失败，显示上次扫描结果。', 'warn', 2600);
    else if (result.status === 'error') showToast('本轮扫描失败，暂无可用快照。', 'warn', 2600);
    return result;
}

function applyCompactMobileDefaults() {
    if (!isCompactMobileLayout()) return false;
    if (state.period !== 'daily') applyPeriodState('daily');
    state.compactChartRange ??= 90;
    return true;
}

function bindResponsiveLayoutChange() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(COMPACT_MOBILE_MEDIA_QUERY);
    let compact = media.matches;
    const handleChange = event => {
        const nextCompact = Boolean(event.matches);
        if (nextCompact === compact) return;
        compact = nextCompact;
        if (typeof isChartInteractionActive === 'function' && isChartInteractionActive()) cancelChartInteraction('layout-change');
        requestAnimationFrame(() => {
            if (nextCompact) {
                const previousPeriod = state.period;
                applyCompactMobileDefaults();
                if (previousPeriod !== state.period) {
                    const daily = getActiveData();
                    // 窄屏按既有规则回到最新日线；选中日期和视口须一起切换。
                    applyHistoryNavigationState({ lockIdx: daily.length - 1, isFrozen: false });
                    resetViewportToLatest(daily);
                    resetIndicatorState();
                }
                document.querySelectorAll('#periodTabs .seg-btn, #rangeTabs .seg-btn').forEach(button => {
                    const active = button.dataset.period ? button.dataset.period === state.period : Number(button.dataset.range) === state.range;
                    button.classList.toggle('active', active);
                    button.setAttribute('aria-pressed', String(active));
                });
                renderMASelector();
                if (state.tab === 'external') openMarketWorkspace('index');
            }
            if (typeof drawViewport === 'function' && getActiveData()?.length) {
                if (state.compactChartRange && state.isFrozen) {
                    const range = getVisibleRange();
                    if (state.lockIdx < range.start || state.lockIdx > range.end) anchorViewportAt(state.lockIdx);
                }
                drawViewport();
                // 折叠默认值与分析区布局随断点重建，不保留桌面的隐藏控件状态。
                renderCache.clear();
                safeUpdateSidebar();
            }
            ['main', 'vol', 'macd', 'kdj'].forEach(key => state.charts[key]?.resize?.());
            updateCrosshairOverlay();
            updateFreezeBadge();
        });
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', handleChange);
    else if (typeof media.addListener === 'function') media.addListener(handleChange);
}

async function init() {
    bindResponsiveLayoutChange();
    const compactMobile = applyCompactMobileDefaults();
    const startupPath = compactMobile ? 'initial-mobile-load' : 'initial-load';
    const startupPerf = PERF.start('startup', { path: startupPath });
    initMarketRefreshLeadership();
    showLoading(); 
    const startupStorage = await openDB();
    await initializeDataGeneration();
    PERF.mark(startupPerf, 'open-db');
    await loadWatchlist();
    initWatchlistCrossPageSync();
    PERF.mark(startupPerf, 'load-watchlist');
    if (typeof hydrateLiveOverlayCacheState === 'function') hydrateLiveOverlayCacheState();

    let resizeRAF = 0;
    window.addEventListener('resize', () => { 
        if (resizeRAF) return;
        resizeRAF = requestAnimationFrame(() => {
            resizeRAF = 0;
            ['main', 'vol', 'macd', 'kdj'].forEach(k => { 
                if(state.charts[k]) state.charts[k].resize(); 
            }); 
        });
    });

    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', (event) => {
            switchPrimaryTab(event.currentTarget.dataset.tab);
        });
    });

    document.querySelectorAll('#periodTabs .seg-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const p = e.target.dataset.period; 
            if(p === state.period) return;
            
            document.querySelectorAll('#periodTabs .seg-btn').forEach(b => {
                const active = b === e.target;
                b.classList.toggle('active', active);
                b.setAttribute('aria-pressed', String(active));
            });
            cancelCurrentCalculation('period-switch');
            switchChartPeriod(p);
            markIndicatorsDirty(); 
            clearStaleTooltips(); 
            draw(); 
            safeUpdateSidebar();
        });
    });
    
    document.querySelectorAll('#rangeTabs .seg-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const r = parseInt(e.target.dataset.range); 
            if(r === state.range) return;
            
            document.querySelectorAll('#rangeTabs .seg-btn').forEach(b => {
                const active = b === e.target;
                b.classList.toggle('active', active);
                b.setAttribute('aria-pressed', String(active));
            });
            state.range = r; 
            redrawCurrentViewport();
        });
    });
    
    renderMASelector();
    renderIndexList();
    PERF.mark(startupPerf, 'prepare-ui');

    // 同步 range 按钮 active 状态到当前 state.range
    document.querySelectorAll('#rangeTabs .seg-btn').forEach(btn => {
        const active = parseInt(btn.dataset.range) === state.range;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });

    startRefreshSchedulers();

    const initialSelection = _selectIndexImpl('sh');  // 页面选择即时生效，不等待历史再启动可见缓存水合
    scheduleStartupBackgroundHydration(initialSelection);
    await initialSelection;
    PERF.mark(startupPerf, 'initial-selection');
    PERF.end(startupPerf, { path: compactMobile ? 'initial-mobile-index-ready' : 'initial-index-ready' });

    if (startupStorage?.status && startupStorage.status !== 'available') {
        showToast('本地缓存不可用，本次仅在当前页面保留数据。', 'warn', 6000);
    }
}
