/* DailyGlance [2B] — 行业指数自身的确认日线；不加入大盘名单或自选股。 */
const SECTOR_CLOSE_PANELS = [
    { name:'银行', indexName:'中证银行指数', secid:'0.399986' },
    { name:'证券', indexName:'中证全指证券公司指数', secid:'0.399975' },
    { name:'半导体芯片', indexName:'国证芯片', secid:'0.980017' }
];
const SECTOR_CLOSE_KEY = 'dg_sector_index_closes_v1';
const SECTOR_CHART_BARS = 60;
const SECTOR_MODEL_WARMUP = 60; // 正式宽基趋势从索引 60 起可判读。
const sectorCloseState = {snapshot:null, draft:null, controller:null, inFlight:null, lastAttempt:0, target:''};
const sectorCloseMemo = new Map(); // 每个指数只留一条摘要，不保留千根决策。
const sectorPreviousDate = date => getPreviousTradingDate(new Date(`${date}T12:00:00`));

function sectorConfirmedRows(rows, id, date) {
    // 归一化会丢弃标记，所以要先排除临时行；它返回不带历史决策的独立副本。
    const eligible = (rows || []).filter(r => r && !r._isLive && !r._isCachedLive && r.date <= date && isTradingDay(r.date));
    return normalizeConfirmedHistoryData(eligible,id);
}
async function readSectorIndexHistory(panel, date, signal) {
    // 传显式市场身份，不能由 980017 的首位猜交易所。两源不拼接；备用源只展示收盘走势。
    const options = {unadjusted:true};
    const primary = sectorConfirmedRows(await fetchTickFlowKline(panel,signal,options),panel.secid,date);
    throwIfObservationAborted(signal);
    if (primary.at(-1)?.date !== date) {
        const backup = sectorConfirmedRows(await jsonpFetchTencentKline(panel,signal,options),panel.secid,date);
        throwIfObservationAborted(signal);
        if (backup.length && backup.at(-1).date > (primary.at(-1)?.date || '')) return {rows:backup,source:'腾讯'};
    }
    return {rows:primary,source:'TickFlow'};
}
async function readSectorCoreHistory(id, date, signal, manual) {
    const local = sectorConfirmedRows(state.rawData[id],id,date);
    if (!manual && local.length >= 1000 && local.at(-1).date === date) return local;
    const fresh = sectorConfirmedRows(await fetchTickFlowKline(id,signal,{unadjusted:true}),id,date);
    throwIfObservationAborted(signal);
    return fresh.at(-1)?.date === date ? fresh : local;
}
function sectorModelUnavailable(rows, source, core, date) {
    if (!rows.length) return '未取得已确认的指数日线。';
    if (rows.at(-1).date !== date) return `缺少 ${date} 的指数收盘数据。`;
    if (source !== 'TickFlow') return '备用行情仅供看走势，指数模型所需的主源日线未确认。';
    if (rows.length <= SECTOR_MODEL_WARMUP) return `确认历史不足 ${SECTOR_MODEL_WARMUP + 1} 根。`;
    if (rows.at(-2).date !== sectorPreviousDate(date)) return '缺少上一交易日的指数收盘数据。';
    if (rows.some(r => !(r.vol > 0))) return '指数历史成交量不完整。';
    if (rows.some((r,i) => i && getTradingCalendarInfo(r.date).covered && getTradingCalendarInfo(rows[i-1].date).covered
        && sectorPreviousDate(r.date) !== rows[i-1].date)) return '指数历史缺少交易日。';
    // 宽基趋势查询会就近向前找日期。本页不能把上一日或残缺的环境当作当日确认。
    for (const id of CORE_MARKET_INDEX_IDS) {
        const market = core[id] || [], offset = market.length - rows.length;
        if (offset < 0 || rows.some((r,i) => r.date !== market[offset+i]?.date)) {
            return `核心宽基${getIndexConfig(id).name}的收盘历史未与指数对齐。`;
        }
    }
    return '';
}

// rows 和 core 都是本次读取并截至同一天的确认副本。复用主图的逐日指数决策，
// 不调用会取消主图计算的 updateAllIndicatorsAsync；每次让出线程前恢复上下文。
async function computeSectorIndexModel(panel, rows, core, current = () => true) {
    const id = panel.secid;
    const task = {id, mode:'index', tab:'index', period:'daily', strategy:state.strategy, stockId:null,
        rawData:{...core,[id]:rows}, liveBars:{}, indicators:{ma:{}}, indicatorKey:'', pendingIndicatorMutation:{mode:'full',startIdx:0},
        isolatedIndexCaches:{dates:new Map(),marketIndicators:{},marketKey:{}}};
    const facts = {full:rows,cache:new Map()};
    function inContext(fn) {
        const owner = state, prior = activeCalculationFacts;
        state = task; activeCalculationFacts = facts;
        try { return fn(); } finally { state = owner; activeCalculationFacts = prior; }
    }
    if (!current()) return null;
    const key = inContext(() => buildIndicatorKeyForData(id,'daily',task.strategy,rows));
    const cached = sectorCloseMemo.get(id);
    if (cached?.key === key) return cached.model;
    const steps = updateIndicatorSteps(-1,8,null,key);
    try {
        while (current()) {
            if (inContext(() => steps.next()).done) {
                const model = inContext(() => {
                    const i = rows.length-1, bar = rows[i], d = bar._decision;
                    const summary = getNoviceDecisionSummary(getSignalMeta(i,rows,task.indicators),d,'index',bar);
                    const last = rows.findLastIndex((r,n) => n >= SECTOR_MODEL_WARMUP && ['B','S'].includes(r._decision?.bsMark));
                    return {date:bar.date, state:summary.state, action:summary.action, before:rows[i-1]._decision.position,
                        position:d.position, why:summary.why, next:summary.nextFocus, from:rows[SECTOR_MODEL_WARMUP].date,
                        lastSignal:last < 0 ? null : {date:rows[last].date,mark:rows[last]._decision.bsMark,
                            before:rows[last-1]._decision.position,after:rows[last]._decision.position}};
                });
                sectorCloseMemo.set(id,{key,model});
                return model;
            }
            await yieldCalculationTurn();
        }
        return null;
    } finally { inContext(() => steps.return()); }
}

// 落盘只留可画图的收盘价，永不从离线快照恢复策略结论。
function readSectorCloseCache(date) {
    try {
        const saved = JSON.parse(localStorage.getItem(SECTOR_CLOSE_KEY));
        if (saved?.generation !== dataTaskRuntime.generation) return null;
        const records = {};
        for (const {secid} of SECTOR_CLOSE_PANELS) {
            const item = saved.records?.[secid], closes = item?.closes;
            if (!['TickFlow','腾讯'].includes(item?.source) || !Array.isArray(closes) || !closes.length || closes.length > SECTOR_CHART_BARS) continue;
            if (!closes.every((r,i) => isTradingDay(r?.date) && r.date <= date && (!i || r.date > closes[i-1].date) && Number.isFinite(r.close) && r.close > 0)) continue;
            records[secid] = {closes,source:item.source,cached:true};
        }
        return Object.keys(records).length ? {records} : null;
    } catch (_) { return null; }
}
function storeSectorCloses(records) {
    const saved = {};
    for (const [id,r] of Object.entries(records)) if (r.closes?.length) saved[id] = {closes:r.closes,source:r.source};
    try { if (Object.keys(saved).length) localStorage.setItem(SECTOR_CLOSE_KEY,JSON.stringify({generation:dataTaskRuntime.generation,records:saved})); }
    catch (_) { /* 存储不可用不影响本次计算。 */ }
}
function sectorCloseNotify() {
    if (state.tab === 'external' && typeof renderSectorCloseWorkspace === 'function') renderSectorCloseWorkspace();
}
function cancelSectorClose(reason) {
    const r = sectorCloseState;
    if (r.controller) {
        r.controller.abort();
        Object.assign(r,{controller:null,inFlight:null,draft:null,lastAttempt:0,target:''});
    }
    if (reason?.includes('reset')) {
        sectorCloseMemo.clear(); Object.assign(r,{snapshot:null,lastAttempt:0,target:''});
    }
    sectorCloseNotify();
}
function refreshSectorClose({manual=false} = {}) {
    const r = sectorCloseState;
    if (state.tab !== 'external' || document.hidden || isCompactMobileLayout()) return;
    const date = getExpectedConfirmedDate();
    if (!r.snapshot) r.snapshot = readSectorCloseCache(date);
    if (manual && !canRequestMarketData()) claimMarketRefreshLeadership({force:true});
    if (!canRequestMarketData()) { sectorCloseNotify(); return; }
    if (r.inFlight) return r.inFlight;
    if (r.target === date && Date.now()-r.lastAttempt < 60000) { sectorCloseNotify(); return; }
    const controller = new AbortController(), {signal} = controller, token = createDataTaskToken(true);
    const current = () => r.controller === controller && !signal.aborted && state.tab === 'external' && !document.hidden && isDataTaskCurrent(token);
    const draft = {date,records:{}};
    for (const {secid} of SECTOR_CLOSE_PANELS) {
        const old = r.snapshot?.records?.[secid];
        draft.records[secid] = {closes:old?.closes || [],source:old?.source || '',cached:!!old?.closes?.length,reason:'正在读取指数收盘行情…'};
    }
    Object.assign(r,{controller,draft,target:date,lastAttempt:Date.now()});
    const task = (async () => {
        const inputs = {}, core = {};
        // 指数先取，宽基慢或不可用时，卡片也能先显示走势。总并发不超过两路。
        await pLimit([...SECTOR_CLOSE_PANELS,...CORE_MARKET_INDEX_IDS],2,async item => {
            if (!current()) return;
            if (typeof item === 'string') { core[item] = await readSectorCoreHistory(item,date,signal,manual); return; }
            const input = await readSectorIndexHistory(item,date,signal);
            if (!current()) return;
            inputs[item.secid] = input;
            const record = draft.records[item.secid], last = input.rows.at(-1);
            if (last && last.date >= (record.closes.at(-1)?.date || '')) {
                Object.assign(record,{closes:input.rows.slice(-SECTOR_CHART_BARS).map(({date,close})=>({date,close})),source:input.source,cached:false});
            }
            record.reason = '正在核对指数与三项宽基的确认日线…';
            sectorCloseNotify();
        });
        for (const panel of SECTOR_CLOSE_PANELS) {
            if (!current()) return;
            const record = draft.records[panel.secid], {rows=[],source=''} = inputs[panel.secid] || {};
            record.reason = sectorModelUnavailable(rows,source,core,date);
            if (!record.reason) {
                try { record.model = await computeSectorIndexModel(panel,rows,core,current); }
                catch (_) { record.reason = '指数决策未完成，请稍后重新核对。'; }
            }
            if (current()) sectorCloseNotify();
        }
        if (!current()) return;
        r.snapshot = draft; storeSectorCloses(draft.records);
    })().finally(() => {
        if (r.controller !== controller) return;
        Object.assign(r,{controller:null,inFlight:null,draft:null}); sectorCloseNotify();
    });
    r.inFlight = task; sectorCloseNotify(); return task;
}
