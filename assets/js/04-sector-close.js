/* DailyGlance [4B] — 将行情事实与行业指数模型的风险动作分开。 */
function updateSectorCloseButton() {
    const btn = document.getElementById('sectorCloseRefresh');
    if (!btn) return;
    const r = sectorCloseState, left = r.target === getExpectedConfirmedDate() ? Math.ceil((r.lastAttempt+60000-Date.now())/1000) : 0;
    btn.disabled = !!r.inFlight || left > 0;
    btn.textContent = r.inFlight ? '核对中…' : left > 0 ? `重新核对（${left}s）` : '重新核对';
}
function sectorIndexChange(closes, days) {
    const last = closes.at(-1);
    if (closes.length <= days) return null;
    let expected = last.date;
    for (let i=1; i<=days; i++) {
        expected = sectorPreviousDate(expected);
        if (closes.at(-1-i).date !== expected) return null;
    }
    return (last.close/closes.at(-1-days).close-1)*100;
}
function sectorIndexQuote(record) {
    const rows = record.closes || [], last = rows.at(-1);
    if (!last) return '<p>暂无确认收盘价</p>';
    const pct = days => {
        const value = sectorIndexChange(rows,days);
        return Number.isFinite(value) ? `<b class="mono ${value>0?'up':value<0?'down':''}">${formatSectorTrendSigned(value,2,'%')}</b>` : '—';
    };
    return `<p>${record.cached?'本机记录 · ':''}${escapeHTML(last.date)} 收盘</p>
        <div class="sector-close-price"><strong class="mono">${last.close.toFixed(2)}</strong> 点</div>
        <p>当日 ${pct(1)}　近 5 日 ${pct(5)}</p>`;
}
function sectorIndexDecision(record, date) {
    const m = record.model;
    if (!m || m.date !== date) return `<p><strong>模型待确认</strong></p><p>${escapeHTML(m ? `等待 ${date} 收盘数据。` : record.reason || '本轮尚未核对指数与宽基日线。')}</p>`;
    const s = m.lastSignal;
    const last = s ? `${s.date} · ${s.mark} ${s.mark==='B'?'首次提高风险':'风险归零'}（${s.before}% → ${s.after}%）` : `自 ${m.from} 起未出现 B/S`;
    const position = m.before === m.position ? `维持 ${m.position}%` : `${m.before}% → ${m.position}%`;
    return `<h4>${escapeHTML(m.state)}</h4><p>${escapeHTML(m.action)} · 风险仓位 <b class="mono">${position}</b></p>
        <p class="sector-close-event"><span>最近一次 B/S</span><br>${escapeHTML(last)}</p>
        <p class="sector-close-next"><strong>接下来关注</strong><br>${escapeHTML(m.next)}</p>`;
}
function renderSectorCloseWorkspace() {
    const grid = document.getElementById('sectorCloseGrid');
    if (!grid || state.tab !== 'external') return;
    const r = sectorCloseState, snap = r.draft || r.snapshot, date = getExpectedConfirmedDate();
    const panels = SECTOR_CLOSE_PANELS, records = panels.map(p => snap?.records[p.secid] || {});
    const ready = records.filter(v => v.model?.date === date).length;
    const changed = panels.flatMap((p,i) => {
        const m = records[i].model;
        if (m?.date !== date || m.position === m.before) return [];
        return `${p.name} ${m.before}% → ${m.position}%`;
    });
    const title = changed.length ? `模型风险仓位调整：${changed.join('，')}` : ready === panels.length ? '三个指数的模型风险仓位均未变'
        : ready ? '已确认的指数风险仓位未变' : r.inFlight ? '正在核对板块指数' : '指数模型暂待确认';
    document.getElementById('sectorCloseHeadline').textContent = title;
    document.getElementById('sectorCloseDate').textContent = `收盘观察日 · ${date}`;
    document.getElementById('sectorCloseCoverage').textContent = `${ready} / ${panels.length} 个指数已确认模型状态`;
    document.getElementById('sectorCloseStatus').textContent = getMarketRefreshOwnershipNotice() || (records.some(v=>v.cached) ? '本机记录只显示带日期的走势，不沿用旧信号。' : '');
    // 保留卡壳与 details，进度更新不打断展开状态和键盘焦点。
    if (!grid.dataset.built) {
        grid.innerHTML = panels.map(p=>`<article class="sector-close-card" aria-labelledby="sector-${p.secid.slice(2)}">
            <header><h3 id="sector-${p.secid.slice(2)}">${escapeHTML(p.name)}</h3><p>${escapeHTML(p.indexName)} · <span class="mono">${resolveTickFlowSymbol(p)}</span></p></header>
            <div data-close-quote></div><section class="sector-close-model"><div class="external-section-kicker">指数模型</div><div data-close-model></div></section>
            <details class="sector-details"><summary>查看收盘走势与判断依据</summary><div data-close-detail></div></details></article>`).join('');
        grid.dataset.built = '1';
    }
    records.forEach((record,i) => {
        const card = grid.children?.[i]; if (!card) return;
        card.querySelector('[data-close-quote]').innerHTML = sectorIndexQuote(record);
        card.querySelector('[data-close-model]').innerHTML = sectorIndexDecision(record,date);
        const rows = record.closes || [], m = record.model;
        const chart = rows.length >= 2 ? sectorHistoryChart(rows) : '至少需要两个确认收盘点才能画出走势。';
        card.querySelector('[data-close-detail]').innerHTML = `<div class="sector-history-body">${chart}</div>
            ${rows.length ? `<p>行情来源：${escapeHTML(record.source)} · 指数日线，不复权</p>` : ''}
            ${m?.date === date ? `<p><strong>判断依据</strong>　${escapeHTML(m.why)}</p>` : ''}`;
    });
    updateSectorCloseButton();
}
