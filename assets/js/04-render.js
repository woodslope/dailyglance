/* DailyGlance [4] - split from dailyglance.html. Keep classic script order. */
// ==========================================
// [4] 渲染与 UI 层 (Render & UI)
// ==========================================

const CHART_CANVAS_IDS = ['mainChart', 'volumeChart', 'macdChart', 'kdjChart'];
const SECONDARY_CHART_TARGETS = [
    ['vol', 'volumeChart'],
    ['macd', 'macdChart'],
    ['kdj', 'kdjChart']
];

function shouldRenderCompactMainChartOnly() {
    return typeof isCompactMobileLayout === 'function' && isCompactMobileLayout();
}

function updateCompactChartMeta(labels = []) {
    const dates = document.getElementById('compactChartDates');
    const count = document.getElementById('compactChartCount');
    const title = labels.length ? `日K · ${labels[0]} 至 ${labels[labels.length - 1]}` : '日K';
    const days = labels.length ? `${labels.length} 个交易日 · ` : '';
    if (dates && dates.textContent !== title) dates.textContent = title;
    if (count && count.textContent !== days) count.textContent = days;
}

function clearSecondaryChartInstances() {
    SECONDARY_CHART_TARGETS.forEach(([key, id]) => {
        const chart = Chart.getChart(id);
        if (chart) chart.destroy();
        delete state.charts[key];
    });
}

// 图旁、报价卡及局部刷新只比较同一序列的相邻 K 线，不用开盘价代替前收。
function formatChartPriceChange(item, previous, precision) {
    const base = previous?.close;
    if (!Number.isFinite(item.close) || !Number.isFinite(base) || base <= 0) {
        return { percent: '--', detail: '--', tone: 'text-dim' };
    }
    const change = item.close - base;
    const sign = change >= 0 ? '+' : '';
    const percent = `${sign}${(change / base * 100).toFixed(2)}%`;
    return { percent, detail: `${sign}${change.toFixed(precision)} (${percent})`, tone: change >= 0 ? 'up' : 'down' };
}

function updateCompactChartReadout(data, idx) {
    const row = document.getElementById('compactChartReadout');
    if (!row) return;
    const item = data?.[idx];
    row.hidden = !item;
    if (!item) return;
    const precision = getSecurityPricePrecision(getActiveSecurityTarget() || state.id);
    const price = Number.isFinite(item.close) ? item.close.toFixed(precision) : '--';
    const { percent } = formatChartPriceChange(item, data[idx - 1], precision);
    const text = `${item.date} · ${item._isLive ? '参考价' : '收盘'} ${price} · ${percent}`;
    const quote = document.getElementById('compactChartQuote');
    if (quote && quote.textContent !== text) quote.textContent = text;
    const latest = document.getElementById('compactChartLatest');
    if (latest) latest.hidden = !isHistoricalVisualState(data, idx);
}

function clearCharts(reason = 'empty'){
    if (shouldRenderCompactMainChartOnly()) { updateCompactChartMeta(); updateCompactChartReadout(null); }
    const positionLegend = document.getElementById('chartPositionLegend');
    if (positionLegend) positionLegend.hidden = true;
    cancelChartInteraction('clear-charts');
    const badge = document.getElementById('freezeBadge');
    if (badge?.style) badge.style.display = 'none';
    // 与 updateCrosshairOverlay 共用 active 开关，重绘后才能重新显示选中线。
    document.querySelectorAll('#crosshairOverlay, #crosshairHLine').forEach(el => el.classList.remove('active'));
    CHART_CANVAS_IDS.forEach(id => { const c = Chart.getChart(id); if(c) c.destroy(); });
    state.charts = {};
    document.querySelectorAll('.empty-hint').forEach(el => el.remove());
    const placeholderIds = shouldRenderCompactMainChartOnly() ? ['mainChart'] : CHART_CANVAS_IDS;
    placeholderIds.forEach(id => {
        const el = document.getElementById(id); if(!el) return; 
        const p = el.parentElement; p.classList.add('chart-placeholder-host');
        let ph = p.querySelector('.empty-hint'); 
        if(!ph) { ph = document.createElement('div'); ph.className = 'empty-hint text-dim mono'; p.appendChild(ph); }
        const chartName = {'mainChart': 'K 线图', 'volumeChart': '成交量', 'macdChart': 'MACD', 'kdjChart': 'KDJ'}[id];
        if (reason === 'loading') {
            ph.innerHTML = `${chartName} — <span role="status" data-history-loading="${escapeHTML(state.id)}">正在加载确认历史…</span>`;
        } else {
            const hint = { error: '加载失败', calculating: '正在准备图表', insufficient: '历史样本不足' };
            ph.innerText = chartName + ' — ' + (hint[reason] || '暂无数据');
        }
    });
}

function clearStaleTooltips() {
    Object.values(state.charts).forEach(c => { if (c && c.tooltip) c.tooltip.setActiveElements([], {x: 0, y: 0}); });
}

function refreshChartsIfNeeded() {
    Object.values(state.charts).forEach(c => { if (c) { if (typeof c.draw === 'function') c.draw(); else c.update('none'); } });
}

function clearChartDragPreview() {
    const boxes = document.querySelectorAll('.main-chart-box, .volume-chart-box, .macd-chart-box, .kdj-chart-box, #crosshairOverlay');
    if (!boxes.length) return;
    boxes.forEach(el => { el.style.transform = 'translateX(0px)'; });
}

function isHistoricalVisualState(data = getActiveData(), idx = data ? getSafeIndex(data) : -1) {
    return !!(data && data.length && idx >= 0 && idx < data.length - 1);
}

function updateFreezeBadge() {
    var badge = document.getElementById('freezeBadge');
    if (!badge) return;
    var rd = getActiveData();
    var safeIdx = rd ? getSafeIndex(rd) : -1;
    if (shouldRenderCompactMainChartOnly()) updateCompactChartReadout(state.charts.main ? rd : null, safeIdx);
    if (isHistoricalVisualState(rd, safeIdx)) {
        var date = rd && safeIdx >= 0 && safeIdx < rd.length ? rd[safeIdx].date : '';
        var dateEl = badge.querySelector('.freeze-badge-date');
        if (dateEl) dateEl.textContent = date ? ' \u00b7 ' + date : '';
        badge.style.display = 'flex';
    } else {
        badge.style.display = 'none';
    }
}

const freezePlugin = {
    id: 'freezePlugin',
    beforeEvent: () => true
};

// 手机只折叠补充信息；状态、仓位、原因与失效条件始终可见。
const compactDisclosureState = Object.create(null);

function rememberCompactDisclosure(element) {
    if (isCompactMobileLayout() && element.dataset.compactLayout === 'mobile') {
        compactDisclosureState[element.dataset.compactDisclosure] = element.open;
    }
}

function renderCompactDisclosure(key, title, content, className = '') {
    const compact = isCompactMobileLayout();
    const open = !compact || compactDisclosureState[key] === true;
    return `<details class="compact-disclosure ${className}" data-compact-disclosure="${key}" data-compact-layout="${compact ? 'mobile' : 'desktop'}" ${open ? 'open' : ''} ontoggle="rememberCompactDisclosure(this)">
        <summary><span>${title}</span><span class="compact-disclosure-hint" aria-hidden="true"></span></summary>
        <div class="compact-disclosure-body">${content}</div>
    </details>`;
}

function renderCompactConclusionContext(idx, full) {
    const item = full?.[idx];
    if (!item) return '';
    const historical = isHistoricalVisualState(full, idx);
    const target = typeof getActiveSecurityTarget === 'function' ? getActiveSecurityTarget() : null;
    const name = state.mode === 'index' && typeof getIndexConfig === 'function' ? getIndexConfig(state.id)?.name : target?.name;
    return `<div class="compact-conclusion-context${historical ? ' is-history' : ''}">
        <div><strong>${escapeHTML(name || state.stockId || state.id)}</strong><span class="mono">${historical ? '历史结论' : '当前结论'} · ${escapeHTML(item.date)}</span></div>
        ${historical ? '<button type="button" class="compact-latest-button" onclick="resetLatest()">回到最新</button>' : ''}
    </div>`;
}

function renderWaveEnvironmentLabel(decision) {
    if (state.strategy !== '波段抄底型' || state.mode !== 'stock' || state.period !== 'daily'
        || !decision?.waveContext?.inScope) return '';
    return `<div class="conclusion-environment text-dim">个股趋势：<span class="text-main">${escapeHTML(decision.waveContext.regimeLabel || '未知')}</span></div>`;
}

function renderPositionResult(text, actionText, colorClass) {
    const start = actionText ? text.indexOf(actionText) : -1;
    if (start < 0 || text.indexOf(actionText, start + actionText.length) !== -1) return escapeHTML(text);
    return escapeHTML(text.slice(0, start)) + `<span class="${colorClass}">${escapeHTML(actionText)}</span>`
        + escapeHTML(text.slice(start + actionText.length));
}

function getConclusionTitleHTML(isIndexMode) {
    const titleText = isIndexMode ? '大盘每日结论' : '个股每日结论';
    return `${titleText}<span class="conclusion-strategy-label">（波段）</span>`;
}

// 成交量柱 plugin：用 canvas 手绘，像素级对齐 K 线蜡烛
const volumeBarPlugin = {
    id: 'volumeBarPlugin',
    afterDatasetsDraw: c => {
        const dss = c.data.datasets.find(d => d.isVolData === true && d.volData);
        if (!dss || !dss.volData) return;
        const { ctx, chartArea } = c;
        if (!chartArea) return;
        const { bottom, top } = chartArea;
        const x = c.scales.x, y = c.scales.y;
        if (!x || !y) return;
        const colorUpHex = getCssVar('--up-color') || '#f6465d';
        const colorDownHex = getCssVar('--down-color') || '#0ecb81';
        const barW = Math.min((x.width / c.data.labels.length) * 0.8, 20);
        dss.volData.forEach((d, i) => {
            if (!d || d.vol == null) return;
            const px = x.getPixelForValue(i);
            const vy = y.getPixelForValue(d.vol);
            if (isNaN(px) || isNaN(vy)) return;
            const vyClamped = Math.max(top, Math.min(bottom, vy));
            ctx.fillStyle = d.isUp ? colorUpHex + '80' : colorDownHex + '80';
            ctx.fillRect(px - barW / 2, vyClamped, barW, Math.max(bottom - vyClamped, 0.5));
        });
    }
};

// MACD 柱 plugin：跟 volume 一样用 canvas 手绘，正负值从中线向上下延伸
const macdBarPlugin = {
    id: 'macdBarPlugin',
    afterDatasetsDraw: c => {
        const dss = c.data.datasets.find(d => d.isMacdBar === true && d.macdBarData);
        if (!dss || !dss.macdBarData) return;
        const { ctx, chartArea } = c;
        if (!chartArea) return;
        const { bottom, top } = chartArea;
        const x = c.scales.x, y = c.scales.y;
        if (!x || !y) return;
        const colorUpHex = getCssVar('--up-color') || '#f6465d';
        const colorDownHex = getCssVar('--down-color') || '#0ecb81';
        const barW = Math.min((x.width / c.data.labels.length) * 0.8, 20);
        const zeroY = Math.min(bottom, Math.max(top, y.getPixelForValue(0)));
        dss.macdBarData.forEach((v, i) => {
            if (v == null) return;
            const px = x.getPixelForValue(i);
            const vy = y.getPixelForValue(v);
            if (isNaN(px) || isNaN(vy)) return;
            const vyClamped = Math.min(bottom, Math.max(top, vy));
            const barY = Math.min(zeroY, vyClamped);
            ctx.fillStyle = v >= 0 ? colorUpHex + '80' : colorDownHex + '80';
            ctx.fillRect(px - barW / 2, barY, barW, Math.max(Math.abs(zeroY - vyClamped), 0.5));
        });
    }
};

const localAlignPlugin = {
    id: 'localAlignPlugin',
    afterDatasetsDraw: c => {
        const { ctx, chartArea } = c;
        if (!chartArea) return;
        const { top, bottom, left, right } = chartArea;
        const x = c.scales.x, y = c.scales.y;
        if (!x || !y) return;
        const dss = c.data.datasets.find(d => d.isCandle === true && d.candleData);
        const colorUpHex = getCssVar('--up-color') || '#f6465d', colorDownHex = getCssVar('--down-color') || '#0ecb81';
        
        if (dss && dss.candleData) {
            const w = Math.min((x.width / c.data.labels.length) * 0.8, 20);
            dss.candleData.forEach((d, i) => {
                if (!d) return;
                const px = x.getPixelForValue(i);
                const ho = y.getPixelForValue(d.h), lo = y.getPixelForValue(d.l);
                const co = y.getPixelForValue(d.c), oo = y.getPixelForValue(d.o);
                if (isNaN(px) || isNaN(ho) || isNaN(lo) || isNaN(co) || isNaN(oo)) return;
                const cl = d.c >= d.o ? colorUpHex : colorDownHex;
                ctx.strokeStyle = cl; ctx.beginPath(); ctx.moveTo(px, ho); ctx.lineTo(px, lo); ctx.stroke();
                ctx.fillStyle = cl; ctx.fillRect(px - w / 2, Math.min(oo, co), w, Math.max(Math.abs(oo - co), 1.5));
            });
        }
    }
};

function updateCrosshairOverlay() {
    const overlay = document.getElementById('crosshairOverlay');
    const line = document.getElementById('crosshairLine');
    const hLine = document.getElementById('crosshairHLine');
    if (!overlay || !line) return;
    const mainChart = state.charts.main;
    if (!mainChart) return;
    const actData = getActiveData();
    if (!actData || !actData.length) { overlay.classList.remove('active'); if (hLine) hLine.classList.remove('active'); return; }
    const safeIdx = getSafeIndex(actData);
    if (safeIdx < 0 || safeIdx >= actData.length) { overlay.classList.remove('active'); if (hLine) hLine.classList.remove('active'); return; }
    const li = mainChart.data.labels.indexOf(actData[safeIdx].date);
    if (li < 0) { overlay.classList.remove('active'); if (hLine) hLine.classList.remove('active'); return; }
    const xScale = mainChart.scales.x;
    const yScale = mainChart.scales.y;
    const px = xScale.getPixelForValue(li) + (chartDragPan?.previewOffset || 0);
    if (px < xScale.left || px > xScale.right) { overlay.classList.remove('active'); if (hLine) hLine.classList.remove('active'); return; }
    const isHistorical = isHistoricalVisualState(actData, safeIdx);

    // 十字线只覆盖绘图区，留出底部日期与右侧价格刻度。
    const bottomChart = state.charts.kdj || state.charts.macd || state.charts.vol;
    const axisHeight = bottomChart?.chartArea && bottomChart.scales.x.options.display ? bottomChart.height - bottomChart.chartArea.bottom : 0;
    line.style.bottom = `${axisHeight}px`;
    line.style.transform = 'translateX(' + px + 'px)';
    overlay.classList.add('active');
    if (state.isFrozen) overlay.classList.add('frozen');
    else overlay.classList.remove('frozen');
    if (isHistorical) overlay.classList.add('historical');
    else overlay.classList.remove('historical');

    // 横线（只在主图）
    if (hLine && yScale) {
        var py = yScale.getPixelForValue(actData[safeIdx].close);
        if (py >= yScale.top && py <= yScale.bottom) {
            if (mainChart.chartArea) {
                hLine.style.left = `${mainChart.chartArea.left}px`;
                hLine.style.right = `${mainChart.width - mainChart.chartArea.right}px`;
            }
            hLine.style.transform = 'translateY(' + py + 'px)';
            hLine.classList.add('active');
        } else {
            hLine.classList.remove('active');
        }
        // 主图 frozen 状态切换
        var mainBox = document.querySelector('.main-chart-box');
        if (mainBox) {
            if (state.isFrozen) mainBox.classList.add('frozen');
            else mainBox.classList.remove('frozen');
            if (isHistorical) mainBox.classList.add('historical');
            else mainBox.classList.remove('historical');
        }
    }
}

// 只翻译已有决策，不从价格、技术信号或可见区间的第一根K线推断调仓。
function getPositionAdjustment(item) {
    const decision = item?._decision;
    if (!decision || decision.bsMark === 'B' || decision.bsMark === 'S') return null;
    const from = decision.prevAdv, to = decision.position;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= 0
        || from > 100 || to > 100 || from === to) return null;
    return { from, to, increase: to > from, label: to > from ? '+' : '−', temporary: !!item._isLive };
}

function isProfitTakeExitItem(item) {
    const decision = item?._decision;
    if (!decision || decision.bsMark !== 'S') return false;
    if (decision.waveHighProfitBlowoffExit?.applied === true) return true;
    const protection = decision.waveRejectionProtection;
    if (protection?.eventType !== 'mature_profit_rejection' || protection?.status !== 'triggered') return false;
    return !protection.triggerDate || !item?.date || protection.triggerDate === item.date;
}

function resolveChartMarkerY(px, baseY, placed, side, top, bottom, minGapX = 14, minGapY = 11) {
    const minY = top + 8;
    const maxY = bottom - 8;
    if (maxY <= minY) return baseY;
    const y = Math.min(maxY, Math.max(minY, baseY));
    const nearby = placed.filter(item => Math.abs(px - item.x) < minGapX);
    if (!nearby.some(item => Math.abs(y - item.y) < minGapY)) {
        placed.push({ x: px, y });
        return y;
    }
    const primaryDir = side === 'bottom' ? 1 : -1;
    for (const dir of [primaryDir, -primaryDir]) {
        const anchorY = dir > 0
            ? Math.max(...nearby.map(item => item.y))
            : Math.min(...nearby.map(item => item.y));
        const candidate = anchorY + dir * minGapY;
        if (candidate >= minY && candidate <= maxY
            && !nearby.some(item => Math.abs(candidate - item.y) < minGapY)) {
            placed.push({ x: px, y: candidate });
            return candidate;
        }
    }
    placed.push({ x: px, y });
    return y;
}

const bsMarkerPlugin = {
    id: 'bsMarkerPlugin',
    afterDatasetsDraw: c => {
        const { ctx, chartArea } = c;
        if (!chartArea) return;
        const { top, bottom, left, right } = chartArea;
        const x = c.scales.x, y = c.scales.y;
        if (!x || !y) return;
        const dss = c.data.datasets.find(d => d.isCandle === true && d.candleData);
        if (!dss || state.period === 'weekly') return; 

        // 标记与已经绘制的蜡烛使用同一份切片，刷新或拖动时不会错位到别的日期。
        const slice = dss.sourceData;
        if (!Array.isArray(slice) || slice.length !== dss.candleData.length) return;
        const colorUpHex = getCssVar('--up-color') || '#f6465d';
        const colorDownHex = getCssVar('--down-color') || '#0ecb81';
        const colorYellowHex = getCssVar('--yellow') || '#f5a623';
        const placedTop = [], placedBottom = [];

        ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
        ctx.lineWidth = 4; ctx.strokeStyle = getCssVar('--dark-bg') || '#0b0e14'; ctx.lineJoin = 'round';
        slice.forEach((d, i) => {
            const px = x.getPixelForValue(i);
            if (isNaN(px) || px < left || px > right || !d._decision) return;
            if (d._decision.bsMark === 'B') { 
                const isGoldBuy = ['trial', 'strong'].includes(d._decision.bQuality);
                ctx.fillStyle = isGoldBuy ? (getCssVar('--yellow') || '#f5a623') : colorUpHex;
                const py = y.getPixelForValue(d.low);
                if (!isNaN(py)) {
                    const baseY = Math.min(py + 18, bottom - 9);
                    const markerY = resolveChartMarkerY(px, baseY, placedBottom, 'bottom', top, bottom, 14, 11);
                    const label = d._isLive ? 'B?' : 'B';
                    ctx.strokeText(label, px, markerY);
                    ctx.fillText(label, px, markerY);
                }
            } 
            else if (d._decision.bsMark === 'S') { 
                ctx.save();
                ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
                ctx.fillStyle = isProfitTakeExitItem(d) ? colorYellowHex : colorDownHex;
                const py = y.getPixelForValue(d.high);
                if (!isNaN(py)) {
                    const baseY = Math.max(py - 18, top + 9);
                    const markerY = resolveChartMarkerY(px, baseY, placedTop, 'top', top, bottom, 14, 12);
                    const label = d._isLive ? 'S?' : 'S';
                    ctx.strokeText(label, px, markerY);
                    ctx.fillText(label, px, markerY);
                }
                ctx.restore();
            } else {
                const adjustment = getPositionAdjustment(d);
                if (!adjustment || adjustment.temporary) return;
                const py = y.getPixelForValue(adjustment.increase ? d.low : d.high);
                if (!Number.isFinite(py)) return;
                const baseY = adjustment.increase ? Math.min(py + 14, bottom - 8) : Math.max(py - 14, top + 8);
                const markerY = resolveChartMarkerY(
                    px,
                    baseY,
                    adjustment.increase ? placedBottom : placedTop,
                    adjustment.increase ? 'bottom' : 'top',
                    top,
                    bottom,
                    14,
                    11
                );
                ctx.save();
                ctx.font = `${adjustment.increase ? '700 11px' : '700 12px'} ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
                ctx.lineWidth = 3;
                ctx.fillStyle = adjustment.increase ? colorUpHex : colorDownHex;
                ctx.strokeText(adjustment.label, px, markerY);
                ctx.fillText(adjustment.label, px, markerY);
                ctx.restore();
            }
        });
        ctx.restore();
    }
};

let hoverRAF = null;
let pendingHoverIdx = -1;
let hoverSidebarTimer = null;
let hoverSidebarLastAt = Number.NEGATIVE_INFINITY;
const HOVER_SIDEBAR_MIN_MS = 48;
let chartPointerResetBound = false;
let chartDragPanBound = false;
let chartDragPanRAF = 0;
let chartDragPan = null;
let chartPinch = null;
const COMPACT_MIN_BARS = 15;
let chartHoverSuppressUntil = 0;
let chartDragSidebarTimer = 0;
let chartDragSidebarLastAt = 0;
let chartDragSecondaryLastAt = 0;
let chartInteractionBlocked = false;
let chartInteractionBlockSeq = 0;
let chartInteractionIgnoreInputUntil = 0;
const CHART_DRAG_SIDEBAR_MS = 100;

// 放在主图插件列表末尾：均线、蜡烛、买卖标记一起平移，坐标轴和徽标不动。
const compactPlotPlugin = {
    id: 'compactPlot',
    beforeDatasetsDraw({ctx, chartArea}) {
        if (!chartDragPan?.previewOffset) return;
        ctx.save();
        ctx.beginPath(); ctx.rect(chartArea.left, chartArea.top, chartArea.width, chartArea.height); ctx.clip();
        ctx.translate(chartDragPan.previewOffset, 0);
    },
    afterDatasetsDraw({ctx}) { if (chartDragPan?.previewOffset) ctx.restore(); },
    afterUpdate(chart, {mode}) {
        if (mode === 'resize' && chart === state.charts.main && shouldRenderCompactMainChartOnly()) updateCrosshairOverlay();
    }
};

function cancelPendingChartHoverSelection() {
    pendingHoverIdx = -1;
    if (hoverRAF) {
        cancelAnimationFrame(hoverRAF);
        hoverRAF = null;
    }
    if (hoverSidebarTimer) {
        clearTimeout(hoverSidebarTimer);
        hoverSidebarTimer = null;
    }
}

function suppressChartHoverSelection(ms = 350) {
    cancelPendingChartHoverSelection();
    chartHoverSuppressUntil = Date.now() + ms;
}

function cancelChartDragPan(reason = '') {
    const activeDrag = chartDragPan;
    cancelChartDragPanFrame();
    cancelChartDragSidebarUpdate();
    chartDragPan = null;
    if (activeDrag?.previewOffset) { state.charts.main?.draw?.(); updateCrosshairOverlay(); }
    if (activeDrag) getChartDragMainBox(activeDrag.target)?.classList?.remove('drag-panning');
    clearChartDragPreview();
}

function cancelChartInteraction(reason = '') {
    discardCompactChartPinch();
    cancelPendingChartHoverSelection();
    cancelChartDragPan(reason);
    chartHoverSuppressUntil = Date.now() + 120;
}

function beginChartInteractionBlock() {
    chartInteractionBlockSeq += 1;
    chartInteractionBlocked = true;
    chartInteractionIgnoreInputUntil = Date.now() + 220;
    cancelChartInteraction('selection-start');
    return chartInteractionBlockSeq;
}

function releaseChartInteractionBlock(token = chartInteractionBlockSeq) {
    if (token !== chartInteractionBlockSeq) return;
    chartInteractionBlocked = false;
    chartInteractionIgnoreInputUntil = Date.now() + 140;
}

function releaseChartInteractionAfterPaint(token) {
    const schedule = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (callback => setTimeout(callback, 0));
    schedule(() => releaseChartInteractionBlock(token));
}

function isChartInteractionBlocked() {
    return chartInteractionBlocked;
}

function isChartInteractionActive() {
    return chartInteractionBlocked || !!chartDragPan || !!chartPinch;
}

function shouldIgnoreChartInteractionEvent(event) {
    if (chartInteractionBlocked) return true;
    if (Date.now() >= chartInteractionIgnoreInputUntil) return false;
    if (/^(pointer|mouse)(up|cancel)$/.test(event?.type || '')) chartInteractionIgnoreInputUntil = 0;
    return true;
}

function runHoverSidebarUpdate() {
    hoverRAF = null;
    hoverSidebarTimer = null;
    hoverSidebarLastAt = Date.now();
    safeUpdateSidebar({ interactive: true });
}

function scheduleHoverSidebarUpdate() {
    if (hoverRAF || hoverSidebarTimer) return;
    const elapsed = Date.now() - hoverSidebarLastAt;
    const wait = Math.max(0, HOVER_SIDEBAR_MIN_MS - elapsed);
    if (wait === 0) {
        hoverRAF = requestAnimationFrame(runHoverSidebarUpdate);
    } else {
        hoverSidebarTimer = setTimeout(() => {
            hoverSidebarTimer = null;
            if (!hoverRAF) hoverRAF = requestAnimationFrame(runHoverSidebarUpdate);
        }, wait);
    }
}

function resolveVisibleDataIndex(activeData, renderedIndex) {
    if (!activeData || renderedIndex < 0) return -1;
    const visibleRange = getVisibleRange(activeData);
    const startIdx = visibleRange.start;
    const targetIdx = startIdx + renderedIndex;
    return (targetIdx >= visibleRange.start && targetIdx <= visibleRange.end && targetIdx < activeData.length) ? targetIdx : -1;
}

function refreshHoverSelection() {
    hoverRAF = null;
    if (state.isFrozen || pendingHoverIdx < 0 || pendingHoverIdx === state.lockIdx) return;
    setLockIdx(pendingHoverIdx);
    pendingHoverIdx = -1;
    safeUpdateSidebar({ interactive: true });
    updateCrosshairOverlay();
}

function resetHoverSelectionToLatest() {
    if (state.isFrozen) return;
    const activeData = getActiveData();
    if (!activeData || !activeData.length) return;
    const latestIdx = activeData.length - 1;
    pendingHoverIdx = -1;
    if (hoverRAF) {
        cancelAnimationFrame(hoverRAF);
        hoverRAF = null;
    }
    if (hoverSidebarTimer) {
        clearTimeout(hoverSidebarTimer);
        hoverSidebarTimer = null;
    }
    if (state.lockIdx === latestIdx) { updateFreezeBadge(); updateCrosshairOverlay(); return; }
    setLockIdx(latestIdx);
    resetViewportToLatest(activeData);
    safeUpdateSidebar({ interactive: true });
    updateFreezeBadge();
    updateCrosshairOverlay();
}

function getChartPanBarWidth() {
    const chart = state.charts.main;
    const labels = chart?.data?.labels || [];
    const xScale = chart?.scales?.x;
    if (!labels.length || !xScale) return 0;
    const width = xScale.width || Math.max(0, (xScale.right || 0) - (xScale.left || 0));
    const intervals = shouldRenderCompactMainChartOnly() ? Math.max(1, labels.length - 1) : labels.length;
    return width > 0 ? width / intervals : 0;
}

function snapshotCompactChartWindow(data) {
    return { lockIdx: state.lockIdx, isFrozen: state.isFrozen, viewport: { ...state.viewport }, range: state.compactChartRange,
        latest: state.lockIdx === data.length - 1 && state.viewport.mode === 'latest' };
}

function restoreCompactChartWindow(snapshot, data) {
    state.compactChartRange = snapshot.range;
    if (snapshot.latest) {
        applyHistoryNavigationState({ lockIdx: data.length - 1, isFrozen: false });
        resetViewportToLatest(data);
    } else {
        applyHistoryNavigationState(snapshot);
        state.viewport = snapshot.viewport;
    }
}

// 移窗和缩放共用同一约束：先定窗口，选中日仅在出界时贴到最近的可见边缘。
function setCompactChartWindow(data, start, length, selectedIdx) {
    const before = getVisibleRange(data);
    start = Math.max(0, Math.min(data.length - length, Math.round(start)));
    if (before.start === start && before.length === length) return false;
    const end = start + length - 1;
    const idx = Math.max(start, Math.min(end, selectedIdx));
    if (before.length !== length) state.compactChartRange = length;
    applyHistoryNavigationState({ lockIdx: idx, isFrozen: idx < data.length - 1 });
    if (state.isFrozen) state.viewport = { mode: 'pan', endIdx: end, anchorIdx: idx };
    else resetViewportToLatest(data);
    return true;
}

function compactPinchMetrics(touches, chart) {
    const a = touches[0], b = touches[1];
    const x = chart.scales.x;
    const midX = (a.clientX + b.clientX) / 2 - chart.canvas.getBoundingClientRect().left;
    return { distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
        fraction: Math.max(0, Math.min(1, (midX - x.left) / x.width)) };
}

function discardCompactChartPinch() {
    if (chartPinch?.frame) cancelAnimationFrame(chartPinch.frame);
    chartPinch = null;
}

function startCompactChartPinch(event) {
    if (chartPinch) {
        if (event.touches.length > 2) finishCompactChartPinch(true);
        return;
    }
    if (!shouldRenderCompactMainChartOnly() || event.touches.length !== 2 || shouldIgnoreChartInteractionEvent(event)) return;
    const chart = state.charts.main, data = getActiveData();
    if (!data?.length || !chart?.scales?.x?.width || event.touches[0].target !== chart.canvas || event.touches[1].target !== chart.canvas) return;
    event.preventDefault();
    if (chartDragPan?.pointerCaptured) { cancelChartDragPanFrame(); applyChartDragPan(true); }
    const initial = compactPinchMetrics(event.touches, chart);
    const range = getVisibleRange(data);
    chartPinch = { chart, initial, current: initial, length: range.length, anchor: range.start + initial.fraction * (range.length - 1),
        selectedIdx: state.lockIdx, original: chartDragPan?.original || snapshotCompactChartWindow(data),
        changed: !!chartDragPan?.didPan, frame: 0 };
    cancelChartDragPan('pinch'); // 双指接管后，余下一指抬起不能被当成轻点。
    suppressChartHoverSelection();
}

function applyCompactChartPinch() {
    const pinch = chartPinch;
    if (!pinch) return;
    pinch.frame = 0;
    const data = getActiveData();
    if (!data?.length || state.charts.main !== pinch.chart || !shouldRenderCompactMainChartOnly()) return;
    const bars = 1 + (pinch.length - 1) * pinch.initial.distance / pinch.current.distance;
    const length = Math.min(data.length, Math.max(COMPACT_MIN_BARS, Math.round(bars)));
    if (setCompactChartWindow(data, pinch.anchor - pinch.current.fraction * (length - 1), length, pinch.selectedIdx)) {
        pinch.changed = true;
        drawViewport({ interaction: true });
    }
}

function moveCompactChartPinch(event) {
    if (!chartPinch || event.touches.length !== 2) return;
    event.preventDefault();
    chartPinch.current = compactPinchMetrics(event.touches, chartPinch.chart);
    if (!chartPinch.frame) chartPinch.frame = requestAnimationFrame(applyCompactChartPinch);
}

function finishCompactChartPinch(cancelled) {
    const pinch = chartPinch;
    if (!pinch) return;
    if (pinch.frame) {
        cancelAnimationFrame(pinch.frame);
        if (!cancelled) applyCompactChartPinch();
    }
    chartPinch = null;
    if (pinch.changed) {
        if (cancelled) {
            restoreCompactChartWindow(pinch.original, getActiveData());
            drawViewport({ interaction: true });
        }
        safeUpdateSidebar();
    }
}

function cancelChartDragPanFrame() {
    if (chartDragPanRAF) {
        cancelAnimationFrame(chartDragPanRAF);
        chartDragPanRAF = 0;
    }
}

function scheduleChartDragPanFrame() {
    if (!chartDragPan || chartDragPanRAF) return;
    chartDragPanRAF = requestAnimationFrame(() => applyChartDragPan(false));
}

function cancelChartDragSidebarUpdate() {
    if (chartDragSidebarTimer) {
        clearTimeout(chartDragSidebarTimer);
        chartDragSidebarTimer = 0;
    }
}

function scheduleChartDragSidebarUpdate() {
    if (!chartDragPan || shouldRenderCompactMainChartOnly() || chartDragSidebarTimer) return;
    const elapsed = Date.now() - chartDragSidebarLastAt;
    const wait = Math.max(0, CHART_DRAG_SIDEBAR_MS - elapsed);
    chartDragSidebarTimer = setTimeout(() => {
        chartDragSidebarTimer = 0;
        if (!chartDragPan) return;
        chartDragSidebarLastAt = Date.now();
        safeUpdateSidebar({ interactive: true });
    }, wait);
}

function isMismatchedChartDragEvent(event) {
    if (!chartDragPan || !event) return false;
    if (chartDragPan.inputKind === 'pointer' && event.type === 'mousemove') return true;
    if (chartDragPan.pointerId != null && event.pointerId != null && chartDragPan.pointerId !== event.pointerId) return true;
    if (chartDragPan.inputKind === 'mouse' && event.pointerId != null) return true;
    return false;
}

function applyChartDragPan(force = false) {
    chartDragPanRAF = 0;
    if (!chartDragPan) return;
    const barWidth = chartDragPan.barWidth;
    if (!barWidth) return;
    const rawDelta = chartDragPan.currentX - chartDragPan.lastAppliedX;
    if (chartDragPan.original) {
        const data = getActiveData();
        if (!data?.length) return;
        const range = getVisibleRange(data);
        // 以最近的整根 K 线为窗口，剩余不足半根的距离只平移绘图区。
        const steps = Math.sign(rawDelta) * Math.round(Math.abs(rawDelta) / barWidth);
        const lastStart = data.length - range.length;
        const start = Math.max(0, Math.min(lastStart, range.start - steps));
        chartDragPan.lastAppliedX += (range.start - start) * barWidth;
        let remainder = chartDragPan.currentX - chartDragPan.lastAppliedX;
        if ((start === 0 && remainder > 0) || (start === lastStart && remainder < 0)) {
            chartDragPan.lastAppliedX = chartDragPan.currentX;
            remainder = 0;
        }
        const previous = chartDragPan.previewOffset;
        chartDragPan.previewOffset = force ? 0 : remainder;
        if (setCompactChartWindow(data, start, range.length, chartDragPan.original.lockIdx)) {
            chartDragPan.didPan = true;
            drawViewport({ interaction: true });
        } else if (previous !== chartDragPan.previewOffset) {
            state.charts.main?.draw?.();
            updateCrosshairOverlay();
        }
        return;
    }
    const deltaBars = Math.trunc(rawDelta / barWidth);
    if (!force && deltaBars === 0) return;
    if (deltaBars === 0) {
        const secondaryReady = state.charts.vol && state.charts.macd && state.charts.kdj;
        if (force && chartDragPan.didPan && secondaryReady) {
            drawViewport({ interaction: true, updateSecondary: true });
            chartDragSecondaryLastAt = Date.now();
        }
        return;
    }

    const activeData = getActiveData();
    if (!activeData || !activeData.length) return;
    if (panViewportByBars(deltaBars, activeData)) {
        chartDragPan.lastAppliedX += deltaBars * barWidth;
        chartDragPan.didPan = true;
        const frameNow = Date.now();
        clearStaleTooltips();
        const updateSecondary = force || (frameNow - chartDragSecondaryLastAt >= 64);
        drawViewport({ interaction: true, updateSecondary });
        if (updateSecondary) chartDragSecondaryLastAt = frameNow;
        scheduleChartDragSidebarUpdate();
    }
}

function startChartDragPan(event) {
    if (chartPinch || shouldIgnoreChartInteractionEvent(event)) return;
    if (event?.button != null && event.button !== 0) return;
    const inputKind = event?.pointerId != null ? 'pointer' : 'mouse';
    const compact = shouldRenderCompactMainChartOnly();
    const sourceCanvas = state.charts.main?.canvas;
    if (compact && (inputKind === 'mouse' || event?.isPrimary === false || event?.target !== sourceCanvas)) return;
    if (chartDragPan && chartDragPan.inputKind === 'pointer' && inputKind === 'mouse') return;
    if (chartDragPan && chartDragPan.inputKind === inputKind) return;
    const activeData = getActiveData();
    if (!activeData?.length || (!compact && activeData.length <= getViewportLength())) return;
    const barWidth = getChartPanBarWidth();
    if (!barWidth) return;

    cancelPendingChartHoverSelection();
    chartDragPan = {
        startX: event.clientX,
        startY: event.clientY,
        currentX: event.clientX,
        lastAppliedX: event.clientX,
        previewOffset: 0,
        barWidth,
        didMove: false,
        didPan: false,
        target: event.currentTarget || null,
        pointerId: event.pointerId,
        pointerCaptured: false,
        sourceCanvas,
        canPan: activeData.length > getViewportLength(),
        original: compact ? snapshotCompactChartWindow(activeData) : null,
        inputKind
    };
}

function moveChartDragPan(event) {
    if (shouldIgnoreChartInteractionEvent(event) || !chartDragPan || isMismatchedChartDragEvent(event)) return;
    chartDragPan.currentX = event.clientX;
    const deltaX = chartDragPan.currentX - chartDragPan.startX;
    const deltaY = event.clientY - chartDragPan.startY;
    const threshold = Math.max(8, chartDragPan.barWidth / 3);
    if (!chartDragPan.pointerCaptured && Math.abs(deltaY) >= 8 && Math.abs(deltaY) > Math.abs(deltaX)) {
        cancelChartDragPan('vertical-scroll');
        if (shouldRenderCompactMainChartOnly()) suppressChartHoverSelection();
        return;
    }
    if (!chartDragPan.pointerCaptured && Math.abs(deltaX) >= threshold) {
        if (shouldRenderCompactMainChartOnly() && Math.abs(deltaX) <= Math.abs(deltaY) * 1.5) return;
        if (!chartDragPan.canPan) { chartDragPan.didMove = true; return; }
        chartDragPan.didMove = true;
        chartDragPan.pointerCaptured = true;
        if (chartDragPan.target?.setPointerCapture && chartDragPan.pointerId != null) {
            chartDragPan.target.setPointerCapture(chartDragPan.pointerId);
        }
        getChartDragMainBox(chartDragPan.target)?.classList?.add('drag-panning');
    }
    if (!chartDragPan.pointerCaptured) return;
    scheduleChartDragPanFrame();
    event?.preventDefault?.();
}

function finishChartDragPan(event) {
    if (shouldIgnoreChartInteractionEvent(event) || !chartDragPan || isMismatchedChartDragEvent(event)) return;
    const drag = chartDragPan;
    const target = drag.target || event?.currentTarget;
    const compact = shouldRenderCompactMainChartOnly();
    // 触摸有隐式canvas捕获；转交给拖拽容器产生的lost并不是手势取消。
    if (compact && event?.type === 'lostpointercapture' && drag.pointerCaptured
        && event.target !== target && target?.hasPointerCapture?.(drag.pointerId)) return;
    const cancelled = /^(pointercancel|lostpointercapture)$/.test(event?.type || '');
    cancelChartDragPanFrame();
    cancelChartDragSidebarUpdate();
    chartDragSecondaryLastAt = 0;
    // 手机页面滚动会取消pointer；未判定为横拖的抖动不能被force结算。
    if (compact && drag.pointerCaptured && event.type === 'pointerup' && Number.isFinite(event.clientX)) drag.currentX = event.clientX;
    if (!compact || (drag.pointerCaptured && !cancelled)) applyChartDragPan(true);
    if (compact && cancelled && (drag.didPan || drag.previewOffset)) {
        drag.previewOffset = 0;
        restoreCompactChartWindow(drag.original, getActiveData());
        drawViewport({interaction:true,updateSecondary:true});
    }
    chartDragPan = null;
    if (drag.pointerCaptured && target?.releasePointerCapture && event?.pointerId != null) {
        try { target.releasePointerCapture(event.pointerId); } catch(e) {}
    }
    getChartDragMainBox(target)?.classList?.remove('drag-panning');
    clearChartDragPreview();
    if (drag.didPan) {
        suppressChartHoverSelection();
        chartDragSidebarLastAt = Date.now();
        safeUpdateSidebar();
        updateFreezeBadge();
        updateCrosshairOverlay();
    } else if (compact && !cancelled && !drag.didMove && event?.type === 'pointerup') {
        suppressChartHoverSelection();
        const rect = drag.sourceCanvas?.getBoundingClientRect?.();
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
        if (rect && distance < 8 && event.clientX >= rect.left && event.clientX <= rect.right
            && event.clientY >= rect.top && event.clientY <= rect.bottom) {
            const chart = state.charts.main;
            const elements = chart?.getElementsAtEventForMode?.(event,'index',{intersect:false},false) || [];
            selectChartElements(elements, true);
        }
    } else if (drag.didMove || (compact && cancelled)) {
        suppressChartHoverSelection();
    }
}

function getChartDragMainBox(target) {
    return target?.closest?.('.main-chart-box') || document.querySelector('.main-chart-box');
}

function handleChartWheelPan(event) {
    if (shouldIgnoreChartInteractionEvent(event)) return;
    const deltaX = Number(event?.deltaX) || 0;
    if (Math.abs(deltaX) < 1 || Math.abs(deltaX) < Math.abs(Number(event?.deltaY) || 0)) return;
    event?.preventDefault?.();

    const activeData = getActiveData();
    if (!activeData || activeData.length <= getViewportLength()) return;
    const barWidth = getChartPanBarWidth();
    if (!barWidth) return;
    const deltaBars = Math.trunc(deltaX / barWidth);
    if (deltaBars === 0) return;

    cancelPendingChartHoverSelection();
    if (panViewportByBars(deltaBars, activeData)) {
        suppressChartHoverSelection();
        clearStaleTooltips();
        drawViewport({ interaction: true, updateSecondary: true });
        safeUpdateSidebar({ interactive: true });
        updateFreezeBadge();
        updateCrosshairOverlay();
    } else {
        suppressChartHoverSelection();
    }
}

function bindChartDragPan() {
    if (chartDragPanBound) return;
    const target = document.querySelector('.integrated-container');
    if (!target) return;
    target.addEventListener('pointerdown', startChartDragPan);
    target.addEventListener('pointermove', moveChartDragPan);
    target.addEventListener('pointerup', finishChartDragPan);
    target.addEventListener('pointercancel', finishChartDragPan);
    target.addEventListener('lostpointercapture', finishChartDragPan);
    // 只拦截始于主图的两指手势，单指纵滑继续交给浏览器。
    target.addEventListener('touchstart', startCompactChartPinch, { passive: false });
    target.addEventListener('touchmove', moveCompactChartPinch, { passive: false });
    target.addEventListener('touchend', () => finishCompactChartPinch(false));
    target.addEventListener('touchcancel', () => finishCompactChartPinch(true));
    target.addEventListener('mousedown', startChartDragPan);
    target.addEventListener('wheel', handleChartWheelPan, { passive: false });
    document.addEventListener('mousemove', moveChartDragPan);
    document.addEventListener('mouseup', finishChartDragPan);
    chartDragPanBound = true;
}

function bindChartPointerReset() {
    if (chartPointerResetBound) return;
    const container = document.querySelector('.integrated-container');
    if (!container) return;
    container.addEventListener('mouseleave', () => {
        if (!shouldRenderCompactMainChartOnly()) resetHoverSelectionToLatest();
    });
    chartPointerResetBound = true;
}

function handleChartHover(e, els) {
    // 窄屏不把touchmove、兼容鼠标事件或Chart更新重放当作日期选择。
    if (shouldRenderCompactMainChartOnly() || chartInteractionBlocked || chartDragPan) return;
    if (Date.now() < chartHoverSuppressUntil) return;
    selectChartElements(els);
}

function selectChartElements(els, pinDate = false) {
    if (!pinDate && state.isFrozen && state.viewport?.mode !== 'pan') return;
    if (els && els.length) {
        const activeData = getActiveData(); if (!activeData) return;
        const ti = resolveVisibleDataIndex(activeData, els[0].index);
        if (ti >= 0 && (state.lockIdx !== ti || pinDate)) {
            if (pinDate) {
                const end = getVisibleRange(activeData).end;
                applyHistoryNavigationState({ lockIdx: ti, isFrozen: ti < activeData.length - 1 });
                // 轻点只选日期，不移动手指下的蜡烛；刷新时保留同一可见窗口。
                if (state.isFrozen) state.viewport = { mode: 'pan', endIdx: end, anchorIdx: ti };
                else resetViewportToLatest(activeData);
            } else setLockIdx(ti);
            // 十字线同步更新，零延迟跟随鼠标
            updateCrosshairOverlay();
            updateFreezeBadge();
            // 侧边栏 DOM 更新节流，避免鼠标滑过多根 K 线时每帧重排。
            scheduleHoverSidebarUpdate();
        }
    }
}

let currentRenderSequence = 0;
async function requestCurrentCalculationRender(options = {}) {
    const sequence=++currentRenderSequence;
    const id=state.id,mode=state.mode,period=state.period,strategy=state.strategy,selection=globalSelectionSeq;
    const token=createDataTaskToken();
    const isCurrent=()=>sequence===currentRenderSequence && isDataTaskCurrent(token) && id===state.id && mode===state.mode
        && period===state.period && strategy===state.strategy && selection===globalSelectionSeq
        && (!options.isCurrent || options.isCurrent());
    const initial=getActiveData();updateDataStatusRefreshBadge(initial?.[getSafeIndex(initial)] || null,id,initial);
    // Let loading/preparation state paint before entering the first calculation slice.
    await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
    for (let attempt=0;attempt<3 && isCurrent();attempt++) {
        if (!await ensureCurrentCalculation({isCurrent})) continue;
        if (!isCurrent()) return false;
        if (options.beforeRender) options.beforeRender();
        const trace=PERF.start('ready-render',{id,period,strategy});
        if (options.interactive) {
            if (Object.values(state.charts || {}).some(Boolean)) drawViewport(options.viewportOptions || {});
            updateSidebarPriceOnly();
        } else draw();
        PERF.end(trace,{status:'ready'});
        safeUpdateSidebar({interactive:!!options.interactive});
        const visible=getActiveData();updateDataStatusRefreshBadge(visible?.[getSafeIndex(visible)] || null,id,visible);
        // 当前标的首次绘制可能被同标的的报价/背景重绘接替。实际画布与面板就绪后也要认领，
        // 否则再次点选会当成换股，清空已读结论并把历史日期重置。
        if (isCurrent() && state.charts.main?.canvas?.dataset?.scope === `${id}_${period}` && !document.getElementById('selectionPricePreview')) {
            state.renderedSelectionId = id;
        }
        if (options.afterRender) options.afterRender();
        return true;
    }
    return false;
}

function draw() {
    const perfTrace = PERF.start('draw', { id: state.id, mode: state.mode, period: state.period, range: state.range });
    bindChartPointerReset();
    bindChartDragPan();
    document.querySelectorAll('.empty-hint').forEach(e => e.remove());
    const currentFd = getActiveData(); 
    if(!currentFd || !currentFd.length) { clearCharts(); updateFreezeBadge(); PERF.end(perfTrace, { status: 'empty' }); return; }
    
    if (!isCurrentCalculationReady()) {
        void requestCurrentCalculationRender();PERF.end(perfTrace,{status:'calculation-pending'});return;
    }
    renderChartViewport(perfTrace);
}

function drawViewport(options = {}) {
    const perfTrace = PERF.start('drawViewport', { id: state.id, mode: state.mode, period: state.period, range: state.range });
    bindChartPointerReset();
    bindChartDragPan();
    document.querySelectorAll('.empty-hint').forEach(e => e.remove());
    const currentFd = getActiveData();
    if(!currentFd || !currentFd.length) { clearCharts(); updateFreezeBadge(); PERF.end(perfTrace, { status: 'empty' }); return; }
    if (!isCurrentCalculationReady(false)) {
        void requestCurrentCalculationRender({viewportOptions:options});PERF.end(perfTrace,{status:'calculation-pending'});return;
    }
    renderChartViewport(perfTrace, options);
}

function renderChartViewport(perfTrace, options = {}) {
    const positionLegend = document.getElementById('chartPositionLegend');
    if (positionLegend) positionLegend.hidden = state.period !== 'daily';
    const currentFd = getActiveData(); 
    if(!currentFd || !currentFd.length) { clearCharts(); updateFreezeBadge(); PERF.end(perfTrace, { status: 'empty' }); return; }
    const visibleRange = getVisibleRange(currentFd);
    const slice = currentFd.slice(visibleRange.start, visibleRange.end + 1);
    const labels = slice.map(d => d.date);
    
    const colorDim = getCssVar('--text-dim') || '#8b9eb7';
    const colorUpHex = getCssVar('--up-color') || '#f6465d';
    const colorDownHex = getCssVar('--down-color') || '#0ecb81';
    const colorBlueHex = getCssVar('--blue') || '#3765ed';
    
    const precision = getSecurityPricePrecision(getActiveSecurityTarget() || state.id);
    const axisFont = { family: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace', size: 10 };
    const getYScale = (kind = 'price') => ({
        position: 'right', 
        beginAtZero: kind === 'volume',
        grid: { color: 'rgba(255,255,255,0.04)', drawTicks: false },
        ticks: { 
            color: colorDim, font: axisFont, padding: 12,
            callback(v) {
                if (kind === 'volume') return v >= 1e8 ? (v / 1e8).toFixed(1) + '亿' : v >= 1e4 ? Math.round(v / 1e4) + '万' : Math.round(v);
                return kind === 'price' ? v.toFixed(precision) : Number(v.toFixed(kind === 'macd' ? precision : 1));
            }
        }, 
        // 边缘蜡烛半宽最多 10px，四图使用同一侧边距以保留数字和十字线对齐。
        afterFit: (scale) => { scale.width = 72; }
    });

    const getXScale = (showDates = false) => ({
        type: 'category', display: showDates, offset: false, bounds: 'ticks', grid: { display: false, drawTicks: false },
        ...(showDates ? {
            border: { display: false },
            afterBuildTicks(scale) {
                const last = labels.length - 1;
                scale.ticks = [...new Set([0, Math.floor(last / 2), last])].map(value => ({ value }));
            },
            ticks: { autoSkip: false, align: 'inner', maxRotation: 0, color: colorDim, font: axisFont, padding: 2, callback: value => labels[value] }
        } : {})
    });
    const getBaseOptions = (secondary = false) => ({
        responsive: true, 
        maintainAspectRatio: false, 
        animation: false, 
        normalized: true,
        layout: { autoPadding: false, padding: { left: 8, right: 8, top: secondary ? 19 : 10, bottom: 0 } },
        interaction: { mode: 'index', intersect: false },
        ...(shouldRenderCompactMainChartOnly() ? {events:[]} : {}),
        onHover: handleChartHover
    });
    
    const currentScope = `${state.id}_${state.period}`;
    const uc = (k, id, cfg) => {
        const el = document.getElementById(id); 
        if(!el) return;
        
        let existingChart = Chart.getChart(id);
        // 图表类型变更或 scope 变更时必须销毁重建，否则 scale 配置不会正确初始化
        if (existingChart && (existingChart.canvas.dataset.scope !== currentScope || existingChart.config.type !== cfg.type)) {
            existingChart.destroy();
            existingChart = null;
        }
        
        if (existingChart) {
            // 保留 Chart.js 的 dataset 实例，只替换本次可见窗口的数据引用，
            // 减少拖动时反复创建和解析 dataset 对象的成本。
            existingChart.data.labels = cfg.data.labels;
            const nextDatasets = cfg.data.datasets || [];
            existingChart.data.datasets.length = nextDatasets.length;
            nextDatasets.forEach((nextDataset, index) => {
                if (!existingChart.data.datasets[index]) existingChart.data.datasets[index] = {};
                Object.assign(existingChart.data.datasets[index], nextDataset);
            });
            existingChart.options = cfg.options; 
            existingChart.update('none'); 
            state.charts[k] = existingChart; 
        } else { 
            state.charts[k] = new Chart(el, cfg); 
            el.dataset.scope = currentScope;
        }
    };

    const activeMAs = shouldRenderCompactMainChartOnly() ? DEFAULT_CHART_MAS : state.activeMAs;
    const ds = activeMAs.map(n => ({
        label: `MA${n}`, data: state.indicators.ma?.[n]?.slice(visibleRange.start, visibleRange.end + 1) || [], 
        borderColor: MA_COLORS[n], borderWidth: 1.2, pointRadius: 0, order: 1, 
        isCandle: false, candleData: null, sourceData: null, tension: 0.1
    }));
    
    ds.push({ 
        label: 'KLine', isCandle: true,
        sourceData: slice,
        candleData: slice.map(d => ({o: d.open, h: d.high, l: d.low, c: d.close})), 
        data: slice.map(d => d.close), 
        borderColor: 'transparent', pointRadius: 0, order: 0
    });

    const mainOpts = getBaseOptions();
    mainOpts.plugins = { legend: { display: false }, tooltip: { enabled: false } };
    mainOpts.scales = { x: getXScale(), y: getYScale() };
    const visiblePriceValues = slice.flatMap(d => [d.low, d.high]).filter(Number.isFinite);
    activeMAs.forEach(n => {
        const values = state.indicators.ma?.[n]?.slice(visibleRange.start, visibleRange.end + 1) || [];
        visiblePriceValues.push(...values.filter(Number.isFinite));
    });
    if (visiblePriceValues.length) {
        const priceMin = Math.min(...visiblePriceValues);
        const priceMax = Math.max(...visiblePriceValues);
        const priceSpread = Math.max(priceMax - priceMin, Math.abs(priceMax) * 0.01, 0.01);
        const pricePad = priceSpread * 0.1;
        mainOpts.scales.y.min = priceMin - pricePad;
        mainOpts.scales.y.max = priceMax + pricePad;
    }
    uc('main', 'mainChart', { type: 'line', data: { labels, datasets: ds }, options: mainOpts, plugins: [localAlignPlugin, bsMarkerPlugin, freezePlugin, compactPlotPlugin] });

    if (shouldRenderCompactMainChartOnly()) {
        updateCompactChartMeta(labels);
        clearSecondaryChartInstances();
        PERF.end(perfTrace, { points: slice.length, charts: 'main-only' });
        updateFreezeBadge();
        updateCrosshairOverlay();
        return;
    }

    // 拖动历史窗口时主图必须每帧跟手；次级指标保留同步更新，但允许短暂合帧，
    // 避免四个 Chart.js 实例在同一帧反复计算布局。释放拖动时会强制全量追平。
    const secondaryReady = state.charts.vol && state.charts.macd && state.charts.kdj;
    if (options.interaction && options.updateSecondary === false && secondaryReady) {
        PERF.end(perfTrace, { points: slice.length, charts: 'main-only-interaction' });
        updateFreezeBadge();
        updateCrosshairOverlay();
        return;
    }

    // 首次首屏先让主图可交互，次级图表在下一帧补齐，避免四个 Chart.js 实例阻塞输入响应。
    if (!options.interaction && options.deferSecondary !== false && !secondaryReady && !shouldRenderCompactMainChartOnly()) {
        const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (callback => setTimeout(callback, 0));
        schedule(() => {
            if (state.charts.main && getActiveData()?.length) drawViewport({ deferSecondary: false });
        });
        PERF.end(perfTrace, { points: slice.length, charts: 'main-deferred-secondary' });
        updateFreezeBadge();
        updateCrosshairOverlay();
        return;
    }
    
    const volOpts = getBaseOptions(true);
    volOpts.plugins = { legend: { display: false }, tooltip: { enabled: false } };
    volOpts.scales = { x: getXScale(!state.indicators.macd && !state.indicators.kdj), y: getYScale('volume') };
    // 成交量柱子用 plugin 手绘，data 全是 null，Chart.js 看不到实际 vol 值，需手动设 y 轴范围
    const volMax = Math.max(...slice.map(d => d.vol));
    volOpts.scales.y.min = 0;
    if (volMax > 0) volOpts.scales.y.max = Math.ceil(volMax * 1.1);
    uc('vol', 'volumeChart', { type: 'line', data: { labels, datasets: [{ isVolData: true, volData: slice.map(d => ({ vol: d.vol, isUp: d.close >= d.open })), data: slice.map(() => null), borderColor: 'transparent', pointRadius: 0 }] }, options: volOpts, plugins: [volumeBarPlugin, freezePlugin] });
    
    if(state.indicators.macd) {
        const md = state.indicators.macd;
        const macdOpts = getBaseOptions(true);
        macdOpts.plugins = { legend: { display: false }, tooltip: { enabled: false } };
        macdOpts.scales = { x: getXScale(!state.indicators.kdj), y: getYScale('macd') };
        // 让 y 轴范围同时覆盖 diff/dea 线和 bar 柱子，否则柱子被压缩成1-2像素
        const macdBarArr = md.bar.slice(visibleRange.start, visibleRange.end + 1).filter(v => v != null);
        if (macdBarArr.length) {
            const allY = [...md.diff.slice(visibleRange.start, visibleRange.end + 1), ...md.dea.slice(visibleRange.start, visibleRange.end + 1), ...macdBarArr];
            const yMin = Math.min(...allY.filter(v => v != null));
            const yMax = Math.max(...allY.filter(v => v != null));
            const spread = Math.abs(yMax - yMin);
            const pad = Math.max(spread * 0.1, Math.max(Math.abs(yMin), Math.abs(yMax)) * 0.06, 0.02);
            macdOpts.scales.y.min = yMin - pad;
            macdOpts.scales.y.max = yMax + pad;
        }
        uc('macd', 'macdChart', { 
            type: 'line', 
            data: { labels, datasets: [ { data: md.diff.slice(visibleRange.start, visibleRange.end + 1), borderColor: colorBlueHex, borderWidth: 1, pointRadius: 0, tension: 0.1 }, { data: md.dea.slice(visibleRange.start, visibleRange.end + 1), borderColor: '#f5a623', borderWidth: 1, pointRadius: 0, tension: 0.1 }, { isMacdBar: true, macdBarData: md.bar.slice(visibleRange.start, visibleRange.end + 1), data: md.bar.slice(visibleRange.start, visibleRange.end + 1).map(() => null), borderColor: 'transparent', pointRadius: 0 } ] }, 
            options: macdOpts, plugins: [macdBarPlugin, freezePlugin] 
        });
    }
    
    if(state.indicators.kdj) {
        const kd = state.indicators.kdj;
        const kdjOpts = getBaseOptions(true);
        kdjOpts.plugins = { legend: { display: false }, tooltip: { enabled: false } };
        kdjOpts.scales = { x: getXScale(true), y: getYScale('kdj') };
        uc('kdj', 'kdjChart', { 
            type: 'line', 
            data: { labels, datasets: [ { label: 'K', data: kd.k.slice(visibleRange.start, visibleRange.end + 1), borderColor: '#f8fafc', borderWidth: 1, pointRadius: 0, tension: 0.1 }, { label: 'D', data: kd.d.slice(visibleRange.start, visibleRange.end + 1), borderColor: '#f5a623', borderWidth: 1, pointRadius: 0, tension: 0.1 }, { label: 'J', data: kd.j.slice(visibleRange.start, visibleRange.end + 1), borderColor: '#8b5cf6', borderWidth: 1, pointRadius: 0, tension: 0.1 } ] }, 
            options: kdjOpts, plugins: [freezePlugin]
        });
    }
    PERF.end(perfTrace, { points: slice.length });
    updateFreezeBadge();
    updateCrosshairOverlay();
}

function getEffectiveDisplayModeForItem(item, id = state.id) {
    const display = state.displayStatus?.[id] || {};
    const mode = display.mode || 'unknown';
    if (item?._isLive) {
        if (mode === 'post-close-pending' && item._isCachedLive) return 'post-close-pending';
        if (mode === 'cached-live-overlay' && item._isCachedLive) return 'cached-live-overlay';
        if (mode === 'live-overlay' || mode === 'cached-live-overlay' || mode === 'post-close-pending') return mode;
        return item._isCachedLive ? 'cached-live-overlay' : 'live-overlay';
    }
    if (mode === 'live-overlay' || mode === 'cached-live-overlay' || mode === 'post-close-pending') {
        const lastConfirmedDate = state.rawData?.[id]?.[state.rawData[id].length - 1]?.date || state.confirmedStatus?.[id]?.lastDate || '';
        if (item?.date && (!lastConfirmedDate || item.date <= lastConfirmedDate)) return 'confirmed';
    }
    return mode;
}

function renderStatusSmokeAttrs(item, id = state.id, source = '') {
    const display = state.displayStatus?.[id] || {};
    const confirmed = state.confirmedStatus?.[id] || {};
    const effectiveMode = getEffectiveDisplayModeForItem(item, id);
    const lastConfirmedDate = state.rawData?.[id]?.[state.rawData[id].length - 1]?.date || confirmed.lastDate || '';
    const attrs = {
        'data-dg-source': source,
        'data-dg-display-mode': effectiveMode || 'unknown',
        'data-dg-display-reason': effectiveMode === display.mode ? (display.reason || '') : '',
        'data-dg-confirmed-status': confirmed.status || 'unknown',
        'data-dg-confirmed-date': lastConfirmedDate,
        'data-dg-item-date': item?.date || '',
        'data-dg-item-live': item?._isLive ? 'true' : 'false',
        'data-dg-live-cached': item?._isCachedLive ? 'true' : 'false',
        'data-dg-live-cache-age-ms': Number.isFinite(Number(display.cacheAgeMs)) ? String(Math.max(0, Math.round(Number(display.cacheAgeMs)))) : ''
    };
    return Object.entries(attrs)
        .map(([key, value]) => `${key}="${escapeHTML(value)}"`)
        .join(' ');
}

function renderStatusTooltipAttrs(detail = '') {
    const safeDetail = escapeHTML(detail);
    return `title="${safeDetail}" data-tooltip="${safeDetail}" aria-label="${safeDetail}" tabindex="0"`;
}

// 只从已确认的最终增仓取执行依据；加仓没有通用的首次建仓距离上限。
function getConfirmedOpenPlan(idx, full) {
    const bar = full?.[idx], d = bar?._decision, wave = d?.waveContext;
    if (!wave?.inScope || bar._isLive || bar._isCachedLive || !bar.date || !Number.isFinite(bar.close) || bar.close <= 0
        || !Number.isFinite(d.prevAdv) || !Number.isFinite(d.position) || d.prevAdv < 0 || d.position > 100 || d.position <= d.prevAdv) return null;
    const entry = d.prevAdv === 0;
    const holding = getDecisionDefenseDisplay(d);
    const level = entry ? wave.entryDefense : holding?.level;
    if (!Number.isFinite(level) || level <= 0) return null;
    return { date:bar.date, close:bar.close, action:entry ? '建仓' : '加仓', level, holding,
        label:entry ? (wave.entryDefenseSource === 'local-signal' ? '局部防守位' : '结构防守位') : holding.label,
        limit:entry ? getWaveEntryDistanceLimit(idx, full, wave) : null };
}

function getNextOpenRiskNote(idx, full) {
    if (state.mode !== 'stock' || state.period !== 'daily' || state.strategy !== '波段抄底型') return '';
    const bar = full?.[idx];
    if (!bar) return '';
    const notes = [], prior = getConfirmedOpenPlan(idx - 1, full), open = bar.open;
    if (prior && bar.date > prior.date) {
        const source = bar._isCachedLive ? '缓存暂报开盘' : bar._isLive ? '盘中暂报开盘' : '开盘';
        const anchor = `${prior.label}${formatPriceLevel(prior.level)}`;
        const prefix = `${prior.date.slice(5)}未执行的${prior.action}建议：`;
        if (!Number.isFinite(open) || open <= 0) notes.push(`${prefix}缺少有效开盘价，不能核算执行风险。`);
        else {
            const at = `${source}${formatPriceLevel(open)}`, gap = (open - prior.level) / open;
            const broken = prior.holding && open < prior.holding.level ? `${prior.holding.label}${formatPriceLevel(prior.holding.level)}`
                : open < prior.level ? anchor : '';
            if (broken) notes.push(`${prefix}${at}已低于${broken}，不要照原计划${prior.action}。`);
            else if (open === prior.level || open === prior.holding?.level) notes.push(`${prefix}${at}正好在防守位上，没有价格缓冲，执行前需复核。`);
            else if (prior.limit !== null && gap > prior.limit) {
                const distance = formatRatioPercent(gap, 2), limit = formatRatioPercent(prior.limit, 2);
                notes.push(`${prefix}${at}距${anchor}${distance === limit ? '已略超' : `为${distance}，超过`}原上限${limit}，不宜按原计划追价。`);
            } else if (prior.limit === null && open > prior.close && prior.level <= prior.close) {
                const before = formatRatioPercent((prior.close - prior.level) / prior.close, 2), after = formatRatioPercent(gap, 2);
                if (before !== after) notes.push(`${prefix}${at}，距${anchor}由${before}扩大到${after}，需重估新增仓位。`);
            }
        }
    }
    const today = getConfirmedOpenPlan(idx, full);
    if (today) {
        const anchor = `${today.label}${formatPriceLevel(today.level)}`;
        const higherFloor = today.holding?.level > today.level ? `${today.holding.label}${formatPriceLevel(today.holding.level)}` : '';
        notes.push(today.limit !== null ? `若尚未建仓，下个交易日先看开盘：低于${higherFloor || anchor}，或距${higherFloor ? anchor : '它'}超过${formatRatioPercent(today.limit, 2)}，不要沿用本次建议。`
            : `若尚未加仓，下个交易日先按开盘价核对${anchor}；破位不按原计划加，高开要重估新增风险。`);
    }
    return notes.join(' ');
}

function generateAnalysisHTML(idx, full, meta, openRiskNote = getNextOpenRiskNote(idx, full)) {
    const fmt = value => value > 0 ? formatPriceLevel(value) : '--';
    if (!full || !full[idx]) return '';

    const isIndexMode = state.mode === 'index';
    if(state.period === 'weekly') {
        const wk = getWeeklyDirectionContext(idx, full, state.indicators);
        const wkClass = wk.direction === '周线多头' ? 'panel-bull' : (wk.direction === '周线空头' ? 'panel-bear' : 'panel-info');
        const wkTextClass = wk.direction === '周线多头' ? 'text-bull' : (wk.direction === '周线空头' ? 'text-bear' : 'text-info');
        const wkRepairTextClass = wk.repair === '已修复' ? 'text-bull' : (wk.repair === '修复中' ? 'text-info' : 'text-dim');

        return `
            <div class="action-panel ${wkClass}">
                ${renderCompactConclusionContext(idx, full)}
                <div class="block-title weekly-filter-title">宏观趋势过滤</div>
                <div class="action-line">
                    <div class="action-name ${wkTextClass}">${wk.direction}</div>
                </div>
                <div class="action-sub">${escapeHTML(wk.directionReason)}<br/>${escapeHTML(wk.dailyImpact)}</div>
            </div>
            <div class="terminal-block">
                <div class="block-title">周线关键位</div>
                <div class="decision-evidence-list weekly-context-list">
                    <div class="decision-evidence-row">
                        <div class="decision-evidence-head">
                            <span>当前位置</span>
                            <strong class="text-main">${escapeHTML(wk.position)}</strong>
                        </div>
                    </div>
                    <div class="decision-evidence-row">
                        <div class="decision-evidence-head">
                            <span>趋势修复</span>
                            <strong class="${wkRepairTextClass}">${escapeHTML(wk.repair)}</strong>
                        </div>
                    </div>
                </div>
                <div class="level-line weekly-level-line">
                    <div class="level-pill"><span>20周线 (中期线)</span><strong class="mono">${fmt(wk.ma20)}</strong></div>
                    <div class="level-pill"><span>60周线 (长期线)</span><strong class="mono">${fmt(wk.ma60)}</strong></div>
                    <div class="level-pill"><span>周线防守区</span><strong class="mono">${fmt(wk.support)}</strong></div>
                    <div class="level-pill"><span>周线压力区</span><strong class="mono">${fmt(wk.pressure)}</strong></div>
                </div>
            </div>
            <div class="risk-note">周线级别为主力中长线风向标，不输出直接买卖积分。用于过滤日线噪音，辅助判断当前为反弹还是主升浪。</div>
        `;
    }

    const decision = full[idx]?._decision; 
    if (!decision) return ''; 
    const selectedBar = full[idx];
    const noviceSummary = getNoviceDecisionSummary(meta, decision, state.mode, selectedBar);
    const facts = noviceSummary.positionFacts;
    const tone = facts.kind === 'exit' ? 'bear' : facts.kind === 'reduce' ? 'warn'
        : facts.isIncrease ? (facts.position <= 30 ? 'info' : 'bull')
        : ({'text-bear':'bear','text-warn':'warn','text-info':'info','text-bull':'bull'})[decision.simpleColorClass] || 'neutral';
    const panelClass = `panel-${tone}`;
    const actionColorClass = tone === 'neutral' ? 'text-dim' : `text-${tone}`;
    const cooldownHtml = meta.inCooldown ? '<div class="cooldown-ribbon">防守冷静期</div>' : '';
    const titleHtml = getConclusionTitleHTML(isIndexMode);
    const positionLabel = (isIndexMode ? '当前风险仓位' : '策略参考仓位') + (selectedBar._isLive || selectedBar._isCachedLive ? '（临时）' : '');
    const previousPositionHtml = facts.showPrevious
        ? `<span class="position-change-from">${escapeHTML(`${facts.previousPosition}%`)} → </span>`
        : '';
    const positionWhyLabel = `为什么是${noviceSummary.positionText}`;
    const whyText = noviceSummary.why || noviceSummary.reason;
    const positionWhyText = noviceSummary.positionWhy || noviceSummary.positionExplanation;
    const nextFocusText = noviceSummary.nextFocus || noviceSummary.invalidCondition;
    const conclusionCopy = value => {
        const text = String(value ?? '').trim();
        return text && /[。！？；]$/.test(text) ? text : `${text}。`;
    };
    const waveGoverned = decision?.waveContext?.inScope;
    const defenseDisplay = getDecisionDefenseDisplay(decision);
    const visibleDefenseLabel = defenseDisplay?.label || '防守位';
    const visibleDefenseLevel = defenseDisplay?.level;
    const showDefensePill = !!defenseDisplay && (!waveGoverned || Number(decision.position) > 0);
    const pressureDisplay = typeof getDecisionPressureDisplay === 'function'
        ? getDecisionPressureDisplay(decision)
        : null;
    const visiblePressureLabel = pressureDisplay?.label || '压力区';
    const visiblePressureLevel = pressureDisplay?.level ?? decision.risk?.pressure;

    const actionPanelHtml = `
        <div class="action-panel ${panelClass}">
            ${renderCompactConclusionContext(idx, full)}
            ${cooldownHtml}
            <div class="conclusion-heading-row">
                <div class="conclusion-title-row">
                    <div class="block-title conclusion-block-title">${titleHtml}</div>
                </div>
                <div class="kicker conclusion-state-kicker">${escapeHTML(noviceSummary.state)}</div>
            </div>
            <div class="action-line">
                <div class="action-name ${actionColorClass}">${escapeHTML(noviceSummary.action)}</div>
                <div class="action-cap">
                    <span class="text-dim">${positionLabel}</span>
                    <strong class="mono text-main">${previousPositionHtml}${escapeHTML(noviceSummary.positionText)}</strong>
                </div>
            </div>
            ${renderWaveEnvironmentLabel(decision)}
            <div class="decision-reason-block">
                <div class="decision-reason-row">
                    <span>为什么这么做：</span>
                    <div>${escapeHTML(conclusionCopy(whyText))}</div>
                </div>
                <div class="decision-reason-row">
                    <span>${escapeHTML(positionWhyLabel)}：</span>
                    <div>${renderPositionResult(conclusionCopy(positionWhyText), noviceSummary.positionActionText, actionColorClass)}</div>
                </div>
                <div class="decision-reason-row">
                    <span>接下来关注：</span>
                    <div>${escapeHTML(conclusionCopy(nextFocusText))}${openRiskNote ? ' ' + escapeHTML(openRiskNote) : ''}</div>
                </div>
            </div>
            <div class="level-line">
                ${showDefensePill ? `<div class="level-pill">
                    <span>${visibleDefenseLabel}</span><strong class="mono">${fmt(visibleDefenseLevel)}</strong>
                </div>` : ''}
                <div class="level-pill">
                    <span>${visiblePressureLabel}</span><strong class="mono">${fmt(visiblePressureLevel)}</strong>
                </div>
            </div>
        </div>
    `;

    return `
        ${actionPanelHtml}
        <div class="risk-note">系统按 SOP 3.5.4 规则层层递推，结论仅用于辅助决策，非投资理财建议。</div>
    `;
}

function safeUpdateSidebar(options = {}) {
    if (!isCurrentCalculationReady(false)) {updateDataStatusRefreshBadge();void requestCurrentCalculationRender();return;}
    const perfTrace = PERF.start('sidebar', { id: state.id, mode: state.mode, period: state.period });
    const rd = getActiveData();
    if (rd && rd.length > 0) {
        const safeIdx = getSafeIndex(rd); 
        if (safeIdx < 0 || !rd[safeIdx]) { PERF.end(perfTrace, { status: 'invalid-index' }); return; }
        setLockIdx(safeIdx);
        
        const item = rd[safeIdx];
        let decision = item._decision || null;
        const decisionGovernanceStale = typeof isCurrentDecisionGovernanceVersion === 'function'
            && !isCurrentDecisionGovernanceVersion(decision);
        if ((!decision || item._strategy !== state.strategy || item._signalVersion !== SIGNAL_VERSION || decisionGovernanceStale)
            && typeof updateAllIndicators === 'function') {
            state.pendingIndicatorMutation={mode:'strategy-only',startIdx:0};markIndicatorsDirty();
            void requestCurrentCalculationRender();PERF.end(perfTrace,{status:'calculation-pending'});return;
        }
        const displayMode = state.displayStatus?.[state.id]?.mode || '';
        const openRiskNote = getNextOpenRiskNote(safeIdx, rd);
        const cacheKey = [
            state.id,
            item.date,
            state.strategy,
            state.period,
            isCompactMobileLayout() ? `mobile:${!!compactDisclosureState.quote}` : 'desktop',
            isHistoricalVisualState(rd, safeIdx),
            item.close,
            rd[safeIdx - 1]?.close,
            item.vol,
            openRiskNote,
            displayMode,
            !!item._isLive,
            !!item._isCachedLive,
            getDecisionSignature(decision),
            decision?.prevAdv ?? '',
            decision?.marketGate?.type || '',
            decision?.marketGate?.cap ?? '',
            decision?.marketGate?.strengthTier || '',
            SIGNAL_VERSION,
            APP_BUILD
        ].join('_');
        
        if (renderCache.has(cacheKey)) { 
            applySidebarHTML(renderCache.get(cacheKey), cacheKey, options);
            updateNavCapsuleVisuals(safeIdx, rd.length); 
            PERF.end(perfTrace, { status: 'cache-hit', date: item.date });
            return; 
        }

        const prev = safeIdx > 0 ? rd[safeIdx - 1] : null;
        const htmlBundle = generateSidebarBundle(item, prev, safeIdx, rd, openRiskNote);
        PERF.mark(perfTrace, 'bundle');
        
        if (renderCache.size >= SYS_CONFIG.RENDER_CACHE_SIZE) {
            renderCache.delete(renderCache.keys().next().value);
        }
        renderCache.set(cacheKey, htmlBundle);
        
        applySidebarHTML(htmlBundle, cacheKey, options);
        updateNavCapsuleVisuals(safeIdx, rd.length);
        PERF.end(perfTrace, { status: 'cache-miss', date: item.date });
    } else {
        applySidebarHTML({ priceHtml: '', analysisHtml: '', isHide: true });
        PERF.end(perfTrace, { status: 'empty-data' });
    }
}

function updateSidebarPriceOnly() {
    const rd = getActiveData();
    if (!rd || !rd.length) return;
    const safeIdx = getSafeIndex(rd);
    if (safeIdx < 0 || !rd[safeIdx]) return;
    const item = rd[safeIdx];
    const prev = safeIdx > 0 ? rd[safeIdx - 1] : null;
    const activeSecurity = typeof getActiveSecurityTarget === 'function' ? getActiveSecurityTarget() : null;
    const pricePrecision = typeof getSecurityPricePrecision === 'function' ? getSecurityPricePrecision(activeSecurity || state.id) : 2;
    const change = formatChartPriceChange(item, prev, pricePrecision);
    const fmt = v => !v ? '--' : (v >= 1e8 ? (v/1e8).toFixed(2)+'亿' : v >= 1e4 ? (v/1e4).toFixed(2)+'万' : v.toFixed(0));

    const cPrice = document.getElementById('cardPrice');
    if (!cPrice) return;

    // 辅助函数：只有值变了才更新文本 + pulse
    function diffUpdate(el, newVal, newCls) {
        if (!el) return;
        var oldText = el.textContent;
        var newText = String(newVal);
        if (newCls && !el.className.split(' ').includes(newCls)) {
            el.className = (el.className.split(' ').filter(c => !['up', 'down', 'text-dim'].includes(c)).join(' ') + ' ' + newCls).trim();
        }
        if (oldText === newText) return;
        el.textContent = newText;
        el.classList.add('price-pulse');
        setTimeout(function() { el.classList.remove('price-pulse'); }, 400);
    }

    diffUpdate(cPrice.querySelector('.price-main'), item.close.toFixed(pricePrecision), change.tone);
    diffUpdate(cPrice.querySelector('.price-sub'), change.detail, change.tone);

    // 今开 / 最高 / 最低 / 成交量
    var vals = cPrice.querySelectorAll('.data-box-row .val');
    if (vals.length >= 4) {
        diffUpdate(vals[0], item.open.toFixed(pricePrecision));
        diffUpdate(vals[1], item.high.toFixed(pricePrecision));
        diffUpdate(vals[2], item.low.toFixed(pricePrecision));
        diffUpdate(vals[3], fmt(item.vol) + '手');
    }

    // 成交额
    diffUpdate(cPrice.querySelector('.amt-row .val'), fmt(item.amt));

    if (typeof updateDataStatusRefreshBadge === 'function') updateDataStatusRefreshBadge(item, state.id, rd);
}

function renderAnalysisPendingHTML(message = '信号正在同步，结论生成后会自动恢复。') {
    const isIndexMode = state.mode === 'index';
    const titleHtml = getConclusionTitleHTML(isIndexMode);
    return `
        <div class="action-panel panel-neutral analysis-pending-panel">
            <div class="conclusion-title-row">
                <div class="block-title conclusion-block-title">${titleHtml}</div>
            </div>
            <div class="action-line">
                <div class="action-name text-dim">分析同步中</div>
                <div class="action-cap">
                    <span class="text-dim">${isIndexMode ? '当前风险仓位' : '策略参考仓位'}</span>
                    <strong class="mono text-main">--</strong>
                </div>
            </div>
            <div class="decision-reason-block">
                <div class="decision-reason-row">
                    <span>为什么这么做：</span>
                    <div>${escapeHTML(message)}</div>
                </div>
                <div class="decision-reason-row">
                    <span>为什么是当前仓位：</span>
                    <div>等待信号同步完成后再计算。</div>
                </div>
                <div class="decision-reason-row">
                    <span>接下来关注：</span>
                    <div>等待信号同步完成后再确认。</div>
                </div>
            </div>
        </div>
    `;
}

// 只用于结论尚不可读的价格预览；报价不进入 K 线或策略。
function getSelectionPricePreview(id) {
    const history = state.rawData[id]?.at(-1) || state.historyChecks?.[id]?.sampleLast;
    const quote = state.liveQuotes?.[id];
    const useQuote = quote && hasTrustedQuoteTime(quote) && (!history || quote.date > history.date);
    const bar = useQuote ? quote : history;
    if (!bar || !isValidPrice(bar.close, id)) return { price: '--', label: '暂无可用报价' };
    return { price: Number(bar.close).toFixed(getSecurityPricePrecision(id)),
        label: useQuote ? `${quote._isCachedLive ? '缓存' : '列表'}报价 · ${quote.quoteTime}（非策略依据）` : `确认收盘 · ${bar.date}` };
}

function updatePendingSelectionPrice(id, historyReady = false) {
    const box = document.getElementById('selectionPricePreview');
    if (id !== state.id || box?.dataset?.selectionId !== id) return;
    if (historyReady) { renderActiveSelectionStatus('calculating'); return; }
    const { price, label } = getSelectionPricePreview(id);
    box.querySelector('.price-main').textContent = price;
    box.querySelector('.price-sub').textContent = label;
}

function renderActiveSelectionStatus(status = 'loading') {
    const cfg = state.mode === 'index' && typeof getIndexConfig === 'function' ? getIndexConfig(state.id) : null;
    const target = typeof getActiveSecurityTarget === 'function' ? getActiveSecurityTarget() : null;
    const identity = cfg?.name || target?.name || state.stockId || state.id || '当前标的';
    const isError = status === 'unavailable';
    const short = status === 'insufficient';
    const computing = status === 'calculating';
    const preview = getSelectionPricePreview(state.id);
    const stateText = isError ? '数据暂不可用' : short ? '历史样本不足' : computing ? `正在计算${identity}的结论` : '数据加载中';
    const detailText = isError
        ? '没有可用的确认历史 K 线，暂时无法生成行情图和策略结论。'
        : short ? `本轮最多取得 ${state.historyChecks[state.id].sampleCount} 根确认日线，至少需要 30 根才能生成策略结论。`
        : computing ? '行情已取得，策略结论尚未就绪。' : '正在同步确认历史 K 线。';
    const isIndexMode = state.mode === 'index';
    const titleHtml = getConclusionTitleHTML(isIndexMode);
    const priceHtml = `
        <div class="terminal-block price-panel">
            <div class="header-meta-row">
                <div class="price-header-identity mono text-dim"><span class="text-main">${escapeHTML(identity)}</span></div>
            </div>
            <div class="price-hero-compact" id="selectionPricePreview" data-selection-id="${escapeHTML(state.id)}">
                <div class="price-main mono text-dim">${escapeHTML(preview.price)}</div>
                <div class="price-sub mono text-dim">${escapeHTML(preview.price === '--' ? stateText : preview.label)}</div>
            </div>
        </div>
    `;
    const analysisHtml = `
        <div class="action-panel ${isError ? 'panel-warning analysis-error-panel' : 'panel-neutral analysis-pending-panel'}" role="${isError ? 'alert' : 'status'}">
            <div class="conclusion-title-row">
                <div class="block-title conclusion-block-title">${titleHtml}</div>
            </div>
            <div class="action-line">
                <div class="action-name text-dim">${escapeHTML(stateText)}</div>
                <div class="action-cap">
                    <span class="text-dim">${isIndexMode ? '当前风险仓位' : '策略参考仓位'}</span>
                    <strong class="mono text-main">--</strong>
                </div>
            </div>
            <div class="action-sub" ${status !== 'loading' ? '' : `data-history-loading="${escapeHTML(state.id)}"`}>${detailText}</div>
            ${isError ? '<button type="button" class="state-retry-action" onclick="handleUpdateData()">重新加载当前数据</button>' : ''}
        </div>
    `;
    applySidebarHTML({ priceHtml, analysisHtml, isHide: false }, `${state.mode}_${state.id}_selection_${status}_${preview.price}_${preview.label}_${short ? state.historyChecks[state.id].sampleCount : 0}`);

    const refreshBar = document.getElementById('lastRefreshBar');
    if (refreshBar) {
        refreshBar.style.display = 'none';
        const pill = refreshBar.querySelector('.data-status-pill');
        if (pill) pill.remove();
    }
}

function getSidebarCacheContextKey(cacheKey = '') {
    return String(cacheKey || '').split('_').slice(0, 4).join('_');
}

function normalizeSidebarAnalysisHTML(analysisHtml, existingHtml = '', cacheKey = '', previousCacheKey = '') {
    const next = String(analysisHtml || '').trim();
    if (next) return next;
    const existing = String(existingHtml || '').trim();
    const nextContext = getSidebarCacheContextKey(cacheKey);
    const prevContext = getSidebarCacheContextKey(previousCacheKey);
    if (existing && nextContext && prevContext && nextContext === prevContext) return existing;
    return renderAnalysisPendingHTML();
}

function ensureAnalysisPanelVisibleForRealtimeRefresh() {
    const cAnalysis = document.getElementById('cardAnalysis');
    if (!cAnalysis) return false;
    if (!cAnalysis.innerHTML || !cAnalysis.innerHTML.trim()) {
        cAnalysis.innerHTML = renderAnalysisPendingHTML();
        cAnalysis.dataset.ah = String(hashString32(cAnalysis.innerHTML));
        cAnalysis.style.display = isCompactMobileLayout() ? 'contents' : 'flex';
        cAnalysis.style.flexDirection = 'column';
        safeUpdateSidebar();
        return true;
    }
    cAnalysis.style.display = isCompactMobileLayout() ? 'contents' : 'flex';
    cAnalysis.style.flexDirection = 'column';
    return false;
}

function updateNavCapsuleVisuals(safeIdx, totalLen) {
    const btn = document.getElementById('btnResetLatest');
    if (btn) {
        const latest = isLatestNavActive(safeIdx, totalLen);
        const label = latest ? '最新' : '回到最新';
        if (btn.textContent !== label) btn.textContent = label;
        if (latest) {
            btn.classList.add('active'); 
            btn.classList.remove('is-history'); 
        } else { 
            btn.classList.remove('active'); 
            btn.classList.add('is-history'); 
        }
    }
}

function isLatestNavActive(safeIdx, totalLen) {
    return !state.isFrozen && safeIdx === totalLen - 1;
}

function applySidebarHTML(bundle, cacheKey = '', options = {}) {
    const cPrice = document.getElementById('cardPrice');
    const cAnalysis = document.getElementById('cardAnalysis');
    if(!cPrice || !cAnalysis) return;

    if (bundle.isHide) {
        cPrice.style.display = 'none';
        cAnalysis.style.display = 'none';
        return;
    }

    if (cPrice.style.display !== 'flex') cPrice.style.display = 'flex';
    if (cPrice.style.flexDirection !== 'column') cPrice.style.flexDirection = 'column';
    cAnalysis.style.display = isCompactMobileLayout() ? 'contents' : 'flex';
    if (cAnalysis.style.flexDirection !== 'column') cAnalysis.style.flexDirection = 'column';

    if (cacheKey && cPrice.dataset.key === cacheKey) {
        updateDataStatusRefreshBadge();
        return;
    }

    var oldPriceEl = cPrice.querySelector('.price-main');
    var oldPrice = oldPriceEl ? parseFloat(oldPriceEl.textContent) : null;

    // 用 hash 比对，避免脆弱的 innerHTML.trim 字符串比较导致误刷
    var priceHtml = bundle.priceHtml || '';
    var analysisHtml = normalizeSidebarAnalysisHTML(bundle.analysisHtml, cAnalysis.innerHTML, cacheKey, cPrice.dataset.key || '');
    var priceHash = hashString32(priceHtml);
    var analysisHash = hashString32(analysisHtml);
    var prevPriceHash = parseInt(cPrice.dataset.ph || '0', 10);
    var prevAnalysisHash = parseInt(cAnalysis.dataset.ah || '0', 10);

    const interactive = options.interactive === true;

    // 交互态（hover/拖动）必须保持当前 K 线跟手，避免 opacity + offsetHeight 触发同步布局。
    if (priceHash !== prevPriceHash) {
        // 首次填充空卡片无需淡入和强制回流；强制回流只保留给已有内容的普通刷新。
        const shouldAnimate = !interactive && !!cPrice.innerHTML.trim();
        if (!shouldAnimate) {
            cPrice.innerHTML = priceHtml;
            cPrice.dataset.ph = String(priceHash);
        } else {
            cPrice.style.opacity = '0';
            cPrice.innerHTML = priceHtml;
            cPrice.dataset.ph = String(priceHash);
            // 普通刷新保留淡入过渡；仅在非交互路径强制回流。
            cPrice.offsetHeight;
            cPrice.style.opacity = '';
        }
    }

    // 分析区与价格区采用相同策略，保留右侧结论同步但不在交互帧中强制回流。
    if (analysisHash !== prevAnalysisHash) {
        const shouldAnimate = !interactive && !!cAnalysis.innerHTML.trim();
        if (!shouldAnimate) {
            cAnalysis.innerHTML = analysisHtml;
            cAnalysis.dataset.ah = String(analysisHash);
        } else {
            cAnalysis.style.opacity = '0';
            cAnalysis.innerHTML = analysisHtml;
            cAnalysis.dataset.ah = String(analysisHash);
            cAnalysis.offsetHeight;
            cAnalysis.style.opacity = '';
        }
    }

    if (cacheKey) cPrice.dataset.key = cacheKey;

    var newPriceEl = cPrice.querySelector('.price-main');
    if (newPriceEl && oldPrice !== null && !isNaN(oldPrice)) {
        var newPrice = parseFloat(newPriceEl.textContent);
        if (!isNaN(newPrice) && newPrice !== oldPrice) {
            newPriceEl.classList.add('price-pulse');
            setTimeout(function() { newPriceEl.classList.remove('price-pulse'); }, 400);
        }
    }
    updateDataStatusRefreshBadge();
}

function getDataStatusBadge(item, id = state.id, full = getActiveData()) {
    const calendar = getTradingCalendarInfo();
    if (!calendar.covered) return { tone:'warn', label:'日历待更新', detail:`${calendar.year}年休市表未维护，确认日期暂按周末推断；请核对交易所交易日。` };
    const ownershipNotice=getMarketRefreshOwnershipNotice();
    if(ownershipNotice)return {tone:'warn',label:'暂停更新',detail:ownershipNotice};
    const display = state.displayStatus?.[id] || {};
    const confirmed = state.confirmedStatus?.[id] || {};
    const effectiveMode = getEffectiveDisplayModeForItem(item, id);
    const lastConfirmedDate = state.rawData?.[id]?.[state.rawData[id].length - 1]?.date || confirmed.lastDate || '';
    const itemDate = item?.date || '';
    const isLiveOverlay = effectiveMode === 'live-overlay' || effectiveMode === 'cached-live-overlay' || effectiveMode === 'post-close-pending';
    const quoteOnly = effectiveMode === 'quote-only';
    const confirmedFresh = !!lastConfirmedDate && lastConfirmedDate >= getExpectedConfirmedDate();

    if (isLiveOverlay) {
        if (effectiveMode === 'post-close-pending') {
            return {
                tone: 'warn',
                label: '盘后待确认',
                detail: '等收盘K线确认。'
            };
        }
        return {
            tone: 'info',
            label: effectiveMode === 'cached-live-overlay' ? '缓存盘中' : '盘中参考',
            detail: effectiveMode === 'cached-live-overlay'
                ? '沿用最近盘中数据。'
                : '实时价已进入图表，尚未收盘确认。'
        };
    }
    if (quoteOnly) {
        return {
            tone: 'warn',
            label: '仅左侧报价',
            detail: '右侧仍按确认K线。'
        };
    }
    if (confirmed.status === 'failed') {
        return {
            tone: 'warn',
            label: '历史同步失败',
            detail: '正在使用本地缓存，等历史K线同步成功后再确认结论。'
        };
    }
    if (confirmed.status === 'stale' || !confirmedFresh) {
        return {
            tone: 'warn',
            label: '历史待补齐',
            detail: lastConfirmedDate ? `历史K线只确认到 ${lastConfirmedDate}，最新结论需等同步后确认。` : '历史K线还没同步完成，先不要把当前结论当最终状态。'
        };
    }
    if (itemDate && lastConfirmedDate && itemDate <= lastConfirmedDate) {
        return {
            tone: 'ok',
            label: '收盘确认',
            detail: '按确认历史计算。'
        };
    }
    return {
        tone: 'warn',
        label: '等待确认',
        detail: '历史K线状态还在确认中，先按提示谨慎查看。'
    };
}

function renderDataStatusRefreshBadge(item, id = state.id, full = getActiveData()) {
    const status = getDataStatusBadge(item, id, full);
    return `
        <span class="data-status-pill data-status-${status.tone}" ${renderStatusTooltipAttrs(status.detail)} ${renderStatusSmokeAttrs(item, id, 'refresh-bar')}>
            <span class="data-status-dot"></span>
            <span class="data-status-label">${escapeHTML(status.label)}</span>
        </span>
    `;
}

function getDataFreshnessText(id = state.id) {
    const lastDate = state.rawData?.[id]?.slice(-1)[0]?.date || state.confirmedStatus?.[id]?.lastDate || '';
    const check = state.historyChecks?.[id];
    const quote = state.liveQuotes?.[id];
    const parts = [lastDate ? `历史数据截至 ${lastDate}` : '历史尚未确认'];
    if (quote?.quoteTime) parts.push(`报价 ${quote.quoteTime}`);
    if (state.displayStatus?.[id]?.repeated) parts.push('接口重复返回相同行情，报价时间未推进');
    if (getMarketRefreshOwnershipNotice()) parts.push(getMarketRefreshOwnershipNotice());
    if (check?.status === 'checking') parts.push('正在检查历史');
    else if (check?.status === 'failed') parts.push('历史更新失败，保留可用数据');
    else if (check?.status === 'stale') parts.push(state.confirmedStatus?.[id]?.sourceLagging ? '历史来源落后于已有确认，未覆盖现有数据' : '历史尚未补齐，保留可用数据');
    else if (check?.checkedAt) parts.push(`历史检查于 ${new Date(check.checkedAt).toLocaleTimeString('en-GB', { hour12: false })}`);
    else if (!check?.checkedAt) parts.push('本地历史，尚未联网检查');
    if (state.quoteRefreshFailures?.[id]) parts.push('报价更新失败，保留最近报价');
    return parts.join('\n');
}

function getRefreshQuoteText(id = state.id) {
    const quoteTime = state.liveQuotes?.[id]?.quoteTime;
    if (!quoteTime) return '';
    const match = String(quoteTime).match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}):\d{2}$/);
    if (!match) return `报价 ${quoteTime}`;
    const today = getTodayDate();
    const date = match[1] === today ? '' : `${match[1].slice(0, 4) === today.slice(0, 4) ? match[1].slice(5) : match[1]} `;
    return `报价 ${date}${match[2]}`;
}

function getDataFreshnessNotice(id = state.id, statusLabel = '') {
    const check = state.historyChecks?.[id];
    const confirmed = state.confirmedStatus?.[id];
    const lastDate = state.rawData?.[id]?.slice(-1)[0]?.date || confirmed?.lastDate || '';
    if (confirmed?.sourceLagging && lastDate>=getExpectedConfirmedDate()) return {text:'来源历史落后，保留确认历史',warn:true};
    const failed = check?.status === 'failed' || confirmed?.status === 'failed';
    const stale = check?.status === 'stale' || confirmed?.status === 'stale' || !lastDate || lastDate < getExpectedConfirmedDate();
    const historyLabel = failed ? '历史同步失败' : stale ? '历史待补齐' : '';
    const parts = historyLabel && historyLabel !== statusLabel ? [historyLabel] : [];
    if (state.displayStatus?.[id]?.repeated) parts.push('行情时间未推进');
    if (check?.status === 'checking') parts.push('历史检查中');
    else if (!historyLabel && !check?.checkedAt) parts.push('历史未联网检查');
    if (state.quoteRefreshFailures?.[id]) parts.push('报价更新失败');
    return { text: parts.join(' · '), warn: !!(failed || stale || state.quoteRefreshFailures?.[id]) };
}

function getStrategyPreparationNotice(item, id = state.id) {
    if (typeof activeIndicatorUpdate !== 'undefined' && activeIndicatorUpdate && !activeIndicatorUpdate.cancelled
        && activeIndicatorUpdate.id === id) return '策略计算中';
    if (state.mode !== 'index' || !item?.date || typeof CORE_MARKET_INDEX_IDS === 'undefined') return '';
    const market = typeof getMarketContext === 'function' ? getMarketContext(item.date) : null;
    if (market && market.trends.length < CORE_MARKET_INDEX_IDS.length) {
        return state.indexHydrationPending ? '策略背景补齐中' : '策略背景未就绪';
    }
    if (item._decision && typeof isCurrentDecisionMarketContext === 'function'
        && !isCurrentDecisionMarketContext(item._decision)) return '策略更新中';
    return '';
}

function updateDataStatusRefreshBadge(item = null, id = state.id, full = null) {
    const bar = document.getElementById('lastRefreshBar');
    if (!bar) return;
    const data = full || getActiveData();
    const idx = item ? -1 : getSafeIndex(data);
    const currentItem = item || (idx >= 0 && data ? data[idx] : null);
    const existing = bar.querySelector('.data-status-pill');
    if (!currentItem) {
        if (existing) existing.remove();
        return;
    }
    bar.style.display = 'flex';
    const status = getDataStatusBadge(currentItem, id, data);
    const quote = document.getElementById('refreshQuoteTime');
    if (quote) {
        quote.textContent = getRefreshQuoteText(id);
        quote.hidden = !quote.textContent;
        quote.title = state.liveQuotes?.[id]?.quoteTime || '';
    }
    const freshness = document.getElementById('refreshFreshness');
    if (freshness) {
        const notice = getDataFreshnessNotice(id, status.label);
        const preparation = getStrategyPreparationNotice(currentItem, id);
        freshness.className = `refresh-freshness ${notice.warn || preparation ? 'text-warn' : 'text-dim'}`;
        freshness.textContent = [notice.text, preparation].filter(Boolean).join(' · ');
        freshness.hidden = !freshness.textContent;
    }
    const detail = document.getElementById('refreshDataDetail');
    if (detail) detail.textContent = `${status.detail}\n${getDataFreshnessText(id)}${getStrategyPreparationNotice(currentItem, id) ? '\n行情已确认不等于策略背景已就绪；结论和买卖标记仍待背景补齐后重新计算。' : ''}`;
    const html = renderDataStatusRefreshBadge(currentItem, id, data).trim();
    if (existing) {
        if (existing.outerHTML !== html) existing.outerHTML = html;
    } else if (typeof bar.insertAdjacentHTML === 'function') {
        bar.insertAdjacentHTML('afterbegin', html);
    } else {
        bar.innerHTML = html + (bar.innerHTML || '');
    }
}

function generateSidebarBundle(item, prev, safeIdx, rd, openRiskNote) {
    if (!item) return { priceHtml: '', analysisHtml: '', isHide: true };
    
    const activeSecurity = typeof getActiveSecurityTarget === 'function' ? getActiveSecurityTarget() : null;
    const pricePrecision = typeof getSecurityPricePrecision === 'function' ? getSecurityPricePrecision(activeSecurity || state.id) : 2;
    const change = formatChartPriceChange(item, prev, pricePrecision);
    const formatPrice = (value) => Number.isFinite(Number(value)) ? Number(value).toFixed(pricePrecision) : '--';
    const formatUnit = (v) => !v ? '--' : (v >= 1e8 ? `${(v/1e8).toFixed(2)}亿` : v >= 1e4 ? `${(v/1e4).toFixed(2)}万` : v.toFixed(0));
    
    const headerIdentity = (() => {
        if (activeSecurity) {
            const visible = typeof getSecurityShortName === 'function' ? getSecurityShortName(activeSecurity) : activeSecurity.name;
            const title = `${activeSecurity.name || visible} · ${activeSecurity.code}`;
            return { visible, title };
        }
        if (state.mode === 'index') {
            const cfg = typeof getIndexConfig === 'function' ? getIndexConfig(state.id) : null;
            if (cfg) return { visible: cfg.name, title: `${cfg.name} · ${(cfg.tencent || state.id || '').toUpperCase()}` };
        }
        if (state.mode === 'stock' && state.stockId) return { visible: state.stockId, title: state.stockId };
        return null;
    })();
    const headerMeta = `${item.date}${headerIdentity ? `<span class="text-dim header-meta-separator">|</span><span class="text-main" title="${escapeHTML(headerIdentity.title)}">${escapeHTML(headerIdentity.visible)}</span>` : ''}`;
    const weekly = state.period === 'weekly';
    const prevLabel = weekly ? '上一周' : '上一交易日', nextLabel = weekly ? '下一周' : '下一交易日';
    const latest = isLatestNavActive(safeIdx, rd.length);
    
    const priceHtml = `
        <div class="terminal-block price-panel">
            <div class="header-meta-row">
                <div class="price-header-identity mono text-dim">
                    ${weekly ? '<span class="quote-period">周行情</span>' : ''}${headerMeta}
                </div>
                <div class="nav-capsule">
                    <button type="button" class="btn-sm" onclick="prevDay()" title="${prevLabel} (左方向键)" aria-label="${prevLabel}">◀</button>
                    <button type="button" class="btn-sm" onclick="nextDay()" title="${nextLabel} (右方向键)" aria-label="${nextLabel}">▶</button>
                    <button class="btn-sm ${latest ? 'active' : 'is-history'}" id="btnResetLatest" onclick="resetLatest()">${latest ? '最新' : '回到最新'}</button>
                </div>
            </div>
            <div class="price-hero-compact">
                <div class="price-main mono ${change.tone}">${formatPrice(item.close)}</div>
                <div class="price-sub mono ${change.tone}">${change.detail}</div>
            </div>
            ${renderCompactDisclosure('quote', '行情明细', `<div class="data-grid-2x2">
                <div class="data-box-row"><span class="lbl">${weekly ? '周开盘' : '今开'}</span><span class="val mono">${formatPrice(item.open)}</span></div>
                <div class="data-box-row"><span class="lbl">${weekly ? '周最高' : '最高'}</span><span class="val mono">${formatPrice(item.high)}</span></div>
                <div class="data-box-row"><span class="lbl">${weekly ? '周最低' : '最低'}</span><span class="val mono">${formatPrice(item.low)}</span></div>
                <div class="data-box-row"><span class="lbl">${weekly ? '周成交量' : '成交'}</span><span class="val mono">${formatUnit(item.vol)}手</span></div>
            </div>
            <div class="amt-row">
                <span class="lbl">${weekly ? '周成交额' : '成交额'}</span><span class="val mono">${formatUnit(item.amt)}</span>
            </div>`)}
        </div>
    `;
    
    const metaOptions = state.strategy === '波段抄底型'
        && state.mode === 'stock'
        && state.period === 'daily'
        && item?._decision?.waveL10TrendHandoff?.applied
        ? { currentSignals: (item._signals || []).filter(signal => signal !== 'L10') }
        : undefined;
    const meta = getSignalMeta(safeIdx, rd, state.indicators, metaOptions);
    return { 
        priceHtml, 
        analysisHtml: generateAnalysisHTML(safeIdx, rd, meta, openRiskNote),
        isHide: false 
    };
}
