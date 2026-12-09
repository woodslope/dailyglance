/* DailyGlance [6] - settings surface. Loaded after the main lifecycle script. */

function renderSettings() {
    const panel = document.getElementById('settingsPanel');
    if (!panel) return;

    panel.innerHTML = `
        <div class="sg-header">
            <h2 id="settingsDialogTitle">策略说明</h2>
            <button type="button" class="sg-close" onclick="toggleSettings()" title="关闭策略说明" aria-label="关闭策略说明">×</button>
        </div>
        <div class="sg-body">
            <div class="strategy-page-launch">
                <div>
                    <div class="text-dim">当前策略</div>
                    <strong class="settings-strategy-name">${ACTIVE_STRATEGY_NAME}</strong>
                    <div class="text-dim">${STRATEGIES[ACTIVE_STRATEGY_NAME].desc}。</div>
                </div>
                <a class="strategy-page-link" href="strategy-inspector.html" target="_blank" rel="noopener" title="只读查看策略配置">查看配置参考 ↗</a>
            </div>
        </div>
    `;
}

function toggleSettings() {
    toggleDialogOverlay(document.getElementById('settingsOverlay'), {
        beforeOpen: renderSettings,
        fallbackFocus: document.getElementById('btnSettings')
    });
}
