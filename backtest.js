// =========================================================
// BACKTEST MOTORU (Ayrı Modül — index.html ile otomatik bağlanır)
// =========================================================
(function () {
  let btCandleChart = null;
  let btEquityChart = null;
  let btInitialized = false;

  // Backtest için özel stilleri enjekte et
  const style = document.createElement("style");
  style.textContent = `
    #backtest-view {
      display: none;
      flex: 1;
      flex-direction: column;
      overflow-y: auto;
      padding: 18px 22px;
      gap: 14px;
    }

    .bt-controls {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: flex-end;
    }

    .bt-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .bt-field label {
      font-size: 11px;
      color: var(--text-muted);
      font-weight: 600;
    }

    .bt-field select,
    .bt-field input {
      background: var(--bg-main);
      border: 1px solid var(--border);
      color: var(--text-main);
      padding: 7px 10px;
      border-radius: 6px;
      font-size: 13px;
      outline: none;
      min-width: 95px;
    }

    .bt-field select:focus,
    .bt-field input:focus {
      border-color: var(--accent);
    }

    .bt-run-btn {
      background: var(--buy);
      color: #0d1117;
      border: none;
      padding: 8px 18px;
      border-radius: 6px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    .bt-run-btn:hover { opacity: 0.9; }
    .bt-run-btn:disabled { opacity: 0.5; cursor: wait; }

    .bt-kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
    }

    .bt-kpi {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .bt-kpi h4 {
      font-size: 11px;
      text-transform: uppercase;
      color: var(--text-muted);
      letter-spacing: 0.4px;
    }

    .bt-kpi-val {
      font-size: 20px;
      font-weight: 700;
    }

    .bt-kpi-sub {
      font-size: 12px;
      color: var(--text-muted);
    }

    .bt-charts-box {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    #bt-candle-chart { width: 100%; height: 320px; }
    #bt-equity-chart { width: 100%; height: 135px; border-top: 1px solid var(--border); padding-top: 6px; }

    .bt-table-box {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      overflow-x: auto;
    }

    .bt-table-box h3 {
      font-size: 13px;
      margin-bottom: 10px;
      color: var(--text-main);
    }

    .bt-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }

    .bt-table th,
    .bt-table td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }

    .bt-table th {
      color: var(--text-muted);
      font-size: 11px;
      text-transform: uppercase;
    }

    .bt-status-msg {
      font-size: 12.5px;
      color: var(--text-muted);
      padding: 4px 2px;
    }
  `;
  document.head.appendChild(style);

  // Backtest ekranını DOM'a ekle
  function mountBacktestUI() {
    if (btInitialized) return;
    btInitialized = true;

    const view = document.createElement("section");
    view.id = "backtest-view";
    view.innerHTML = `
      <div class="bt-controls">
        <div class="bt-field">
          <label for="bt-asset">Varlık</label>
          <select id="bt-asset"></select>
        </div>
        <div class="bt-field">
          <label for="bt-tf">Zaman Dilimi</label>
          <select id="bt-tf">
            <option value="15m">15 Dakika (15dk)</option>
            <option value="1h">1 Saat (1S)</option>
            <option value="4h" selected>4 Saat (4S)</option>
            <option value="1d">Günlük (1G)</option>
          </select>
        </div>
        <div class="bt-field">
          <label for="bt-capital">Başlangıç Sermaye</label>
          <input type="number" id="bt-capital" value="1000" min="10" step="100" style="width:115px;" />
        </div>
        <div class="bt-field">
          <label for="bt-rsi-buy">Alım RSI (≤)</label>
          <input type="number" id="bt-rsi-buy" value="35" min="10" max="55" style="width:85px;" />
        </div>
        <div class="bt-field">
          <label for="bt-rsi-sell">Satım RSI (≥)</label>
          <input type="number" id="bt-rsi-sell" value="68" min="50" max="90" style="width:85px;" />
        </div>
        <div class="bt-field">
          <label for="bt-sl">Stop-Loss (%)</label>
          <input type="number" id="bt-sl" value="6" min="0" max="50" step="0.5" style="width:90px;" title="0 yazarsan kapanır" />
        </div>
        <div class="bt-field">
          <label for="bt-tp">Kâr Al (%)</label>
          <input type="number" id="bt-tp" value="15" min="0" max="200" step="0.5" style="width:85px;" title="0 yazarsan kapanır" />
        </div>
        <div class="bt-field">
          <label for="bt-fee">Komisyon (%)</label>
          <input type="number" id="bt-fee" value="0.1" min="0" max="2" step="0.05" style="width:85px;" />
        </div>
        <button class="bt-run-btn" id="bt-run-btn">▶ Testi Çalıştır</button>
      </div>

      <div class="bt-status-msg" id="bt-status-msg">Parametreleri seçip "Testi Çalıştır" butonuna bas.</div>

      <div class="bt-kpi-grid">
        <div class="bt-kpi">
          <h4>Strateji Getirisi</h4>
          <div class="bt-kpi-val" id="bt-kpi-return">--</div>
          <div class="bt-kpi-sub" id="bt-kpi-balance">Son Bakiye: --</div>
        </div>
        <div class="bt-kpi">
          <h4>Al &amp; Tut (Hold) Kıyas</h4>
          <div class="bt-kpi-val" id="bt-kpi-hold">--</div>
          <div class="bt-kpi-sub" id="bt-kpi-diff">Fark: --</div>
        </div>
        <div class="bt-kpi">
          <h4>Kazanma Oranı &amp; İşlem</h4>
          <div class="bt-kpi-val" id="bt-kpi-winrate">--</div>
          <div class="bt-kpi-sub" id="bt-kpi-trades">Toplam İşlem: --</div>
        </div>
        <div class="bt-kpi">
          <h4>Maksimum Düşüş (Drawdown)</h4>
          <div class="bt-kpi-val down" id="bt-kpi-dd">--</div>
          <div class="bt-kpi-sub" id="bt-kpi-period">Test Aralığı: --</div>
        </div>
      </div>

      <div class="bt-charts-box">
        <div class="chart-legend">
          <span id="bt-chart-title">Geçmiş Mumlar &amp; Al-Sat Sinyal Noktaları</span>
          <div class="legend-items">
            <span><i class="legend-dot" style="background:#26a69a;"></i>AL (▲)</span>
            <span><i class="legend-dot" style="background:#ef5350;"></i>SAT (▼)</span>
            <span><i class="legend-dot" style="background:#58a6ff;"></i>Sermaye Eğrisi</span>
          </div>
        </div>
        <div id="bt-candle-chart"></div>
        <div class="chart-legend" style="margin-top:4px;">
          <span>Sermaye Büyüme Eğrisi (Net Komisyon Dahil)</span>
          <span id="bt-equity-note">--</span>
        </div>
        <div id="bt-equity-chart"></div>
      </div>

      <div class="bt-table-box">
        <h3>Geçmiş İşlem Dökümü</h3>
        <table class="bt-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Giriş Tarihi</th>
              <th>Alış Fiyatı</th>
              <th>Çıkış Tarihi</th>
              <th>Satış Fiyatı</th>
              <th>Net Kâr/Zarar</th>
              <th>Çıkış Sebebi</th>
            </tr>
          </thead>
          <tbody id="bt-trades-body">
            <tr><td colspan="7" style="color:var(--text-muted); text-align:center;">Henüz test çalıştırılmadı.</td></tr>
          </tbody>
        </table>
      </div>
    `;

    document.body.appendChild(view);

    // Varlık listesini doldur
    const selectEl = document.getElementById("bt-asset");
    WATCHLIST_CONFIG.forEach(cfg => {
      const opt = document.createElement("option");
      opt.value = cfg.id;
      opt.textContent = `${cfg.symbol} — ${cfg.name} (${TYPE_LABELS[cfg.type]})`;
      selectEl.appendChild(opt);
    });

    document.getElementById("bt-run-btn").addEventListener("click", runBacktest);
  }

  // Üst menüdeki "Backtest" sekmesini aktif et
  function wireNavigation() {
    const tabs = document.querySelectorAll(".nav-group .btn-tab");
    if (tabs.length < 2) return;

    const liveTab = tabs[0];
    const btTab = tabs[1];
    const workspace = document.querySelector(".workspace");

    btTab.classList.remove("disabled");
    btTab.textContent = "Backtest";
    btTab.title = "Geçmiş veride strateji simülasyonu";

    liveTab.addEventListener("click", () => {
      liveTab.classList.add("active");
      btTab.classList.remove("active");
      workspace.style.display = "grid";
      const btView = document.getElementById("backtest-view");
      if (btView) btView.style.display = "none";
      window.dispatchEvent(new Event("resize"));
    });

    btTab.addEventListener("click", () => {
      mountBacktestUI();
      btTab.classList.add("active");
      liveTab.classList.remove("active");
      workspace.style.display = "none";
      const btView = document.getElementById("backtest-view");
      btView.style.display = "flex";

      // Canlı ekranda hangi varlık seçiliyse Backtest'te de onu seç
      const selectEl = document.getElementById("bt-asset");
      if (selectEl && selectedId) selectEl.value = selectedId;

      runBacktest();
    });
  }

  // Geçmiş veri çekme (Kripto/Altın için 500 mum, Hisseler için data.json)
  async function fetchBacktestCandles(cfg, tf) {
    if (cfg.binance) {
      try {
        const divisor = cfg.unitDivisor || 1;
        const url = `https://data-api.binance.vision/api/v3/klines?symbol=${cfg.binance}&interval=${tf}&limit=500`;
        const res = await fetch(url);
        if (res.ok) {
          const raw = await res.json();
          if (Array.isArray(raw) && raw.length >= 25) {
            const candles = raw.map(k => ({
              time: Math.floor(k[0] / 1000),
              open: parseFloat(k[1]) / divisor,
              high: parseFloat(k[2]) / divisor,
              low: parseFloat(k[3]) / divisor,
              close: parseFloat(k[4]) / divisor
            }));
            return { candles, source: `Binance Geçmiş Veri (${candles.length} mum)` };
          }
        }
      } catch (_) {}
    }

    const fallback = await loadRawCandles(cfg, tf, false);
    return { candles: fallback.candles, source: `${fallback.source} (${fallback.candles.length} mum)` };
  }

  function formatDateStr(unixSec, isIntraday) {
    const d = new Date(unixSec * 1000);
    const datePart = d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
    if (!isIntraday) return datePart;
    const timePart = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
    return `${datePart} ${timePart}`;
  }

  // Ana Backtest Simülasyonu (Geleceği görmeden mum mum ilerler)
  async function runBacktest() {
    const btn = document.getElementById("bt-run-btn");
    const statusEl = document.getElementById("bt-status-msg");
    btn.disabled = true;
    btn.textContent = "Hesaplanıyor...";

    const assetId = document.getElementById("bt-asset").value;
    const tf = document.getElementById("bt-tf").value;
    const initialCapital = Math.max(10, parseFloat(document.getElementById("bt-capital").value) || 1000);
    const buyRsi = parseFloat(document.getElementById("bt-rsi-buy").value) || 35;
    const sellRsi = parseFloat(document.getElementById("bt-rsi-sell").value) || 68;
    const slPct = Math.max(0, parseFloat(document.getElementById("bt-sl").value) || 0);
    const tpPct = Math.max(0, parseFloat(document.getElementById("bt-tp").value) || 0);
    const feePct = Math.max(0, parseFloat(document.getElementById("bt-fee").value) || 0) / 100;

    const cfg = WATCHLIST_CONFIG.find(c => c.id === assetId);
    if (!cfg) {
      btn.disabled = false;
      btn.textContent = "▶ Testi Çalıştır";
      return;
    }

    statusEl.textContent = `${cfg.symbol} geçmiş verisi yükleniyor...`;

    const { candles: rawCandles, source } = await fetchBacktestCandles(cfg, tf);
    const currency = getDisplayCurrency(cfg);
    const fxMultiplier = cfg.type === "commodity" ? (fxRates[commodityCurrency] || 1) : 1;
    const candles = scaleCandles(rawCandles, fxMultiplier);

    if (candles.length < 25) {
      statusEl.textContent = `${cfg.symbol} için bu zaman diliminde yeterli geçmiş mum yok (${candles.length} mum). Daha kısa bir zaman dilimi dene.`;
      btn.disabled = false;
      btn.textContent = "▶ Testi Çalıştır";
      return;
    }

    // Tüm mumlar için RSI (14) hesapla ve zamana göre eşle
    const rsiSeries = calcRSI(candles, 14);
    const rsiByTime = {};
    rsiSeries.forEach(r => { rsiByTime[r.time] = r.value; });

    let cash = initialCapital;
    let units = 0;
    let inPosition = false;
    let entryPrice = 0;
    let entryTime = 0;

    const trades = [];
    const markers = [];
    const equityCurve = [];

    let peakEquity = initialCapital;
    let maxDrawdown = 0;
    const startIdx = 20;

    for (let i = startIdx; i < candles.length; i++) {
      const c = candles[i];
      const rsi = rsiByTime[c.time];

      // Son 20 mumun yerel desteği (geleceğe bakmadan)
      let localSupport = Infinity;
      for (let j = i - 20; j < i; j++) {
        if (candles[j].low < localSupport) localSupport = candles[j].low;
      }

      if (!inPosition) {
        const distSupportPct = localSupport > 0 ? ((c.close - localSupport) / localSupport) * 100 : 99;
        const rsiDip = rsi !== undefined && rsi <= buyRsi;
        const supportBounce = rsi !== undefined && rsi <= (buyRsi + 6) && distSupportPct <= 3.5;

        if (rsiDip || supportBounce) {
          const netCash = cash * (1 - feePct);
          units = netCash / c.close;
          cash = 0;
          inPosition = true;
          entryPrice = c.close;
          entryTime = c.time;

          markers.push({
            time: c.time,
            position: "belowBar",
            color: "#26a69a",
            shape: "arrowUp",
            text: "AL"
          });
        }
      } else {
        let exitPrice = null;
        let reason = "";

        const stopPrice = slPct > 0 ? entryPrice * (1 - slPct / 100) : null;
        const targetPrice = tpPct > 0 ? entryPrice * (1 + tpPct / 100) : null;

        if (stopPrice !== null && c.low <= stopPrice) {
          exitPrice = stopPrice;
          reason = `Stop-Loss (-%${slPct})`;
        } else if (targetPrice !== null && c.high >= targetPrice) {
          exitPrice = targetPrice;
          reason = `Kâr Al (+%${tpPct})`;
        } else if (rsi !== undefined && rsi >= sellRsi) {
          exitPrice = c.close;
          reason = `RSI Satım (${rsi.toFixed(1)})`;
        }

        if (exitPrice !== null) {
          cash = units * exitPrice * (1 - feePct);
          const pnlPct = ((exitPrice * (1 - feePct)) / (entryPrice / (1 - feePct)) - 1) * 100;

          trades.push({
            entryTime,
            entryPrice,
            exitTime: c.time,
            exitPrice,
            pnlPct,
            reason,
            open: false
          });

          markers.push({
            time: c.time,
            position: "aboveBar",
            color: "#ef5350",
            shape: "arrowDown",
            text: "SAT"
          });

          units = 0;
          inPosition = false;
        }
      }

      const currentEquity = inPosition ? units * c.close : cash;
      if (currentEquity > peakEquity) peakEquity = currentEquity;
      const dd = peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;

      equityCurve.push({ time: c.time, value: +currentEquity.toFixed(2) });
    }

    // Hâlâ açık pozisyon varsa tabloda belirt
    const lastCandle = candles[candles.length - 1];
    if (inPosition) {
      const openPnl = ((lastCandle.close / entryPrice) - 1) * 100;
      trades.push({
        entryTime,
        entryPrice,
        exitTime: lastCandle.time,
        exitPrice: lastCandle.close,
        pnlPct: openPnl,
        reason: "Açık Pozisyon (Devam Ediyor)",
        open: true
      });
    }

    const finalEquity = equityCurve[equityCurve.length - 1].value;
    const totalReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;

    const firstPrice = candles[startIdx].close;
    const holdReturnPct = ((lastCandle.close - firstPrice) / firstPrice) * 100;
    const diffPct = totalReturnPct - holdReturnPct;

    const closedTrades = trades.filter(t => !t.open);
    const winningTrades = closedTrades.filter(t => t.pnlPct > 0).length;
    const winRate = closedTrades.length > 0 ? (winningTrades / closedTrades.length) * 100 : 0;

    // KPI Kartlarını Güncelle
    const retEl = document.getElementById("bt-kpi-return");
    retEl.textContent = `${totalReturnPct >= 0 ? "+" : ""}${totalReturnPct.toFixed(2)}%`;
    retEl.className = `bt-kpi-val ${totalReturnPct >= 0 ? "up" : "down"}`;
    document.getElementById("bt-kpi-balance").textContent = `Son Bakiye: ${formatPrice(finalEquity, currency)}`;

    const holdEl = document.getElementById("bt-kpi-hold");
    holdEl.textContent = `${holdReturnPct >= 0 ? "+" : ""}${holdReturnPct.toFixed(2)}%`;
    holdEl.className = `bt-kpi-val ${holdReturnPct >= 0 ? "up" : "down"}`;
    document.getElementById("bt-kpi-diff").textContent =
      diffPct >= 0 ? `Strateji Al-Tut'tan +%${diffPct.toFixed(2)} daha iyi` : `Al-Tut stratejiden +%${Math.abs(diffPct).toFixed(2)} daha iyi`;

    document.getElementById("bt-kpi-winrate").textContent = closedTrades.length ? `%${winRate.toFixed(1)}` : "İşlem Yok";
    document.getElementById("bt-kpi-trades").textContent = `${closedTrades.length} kapalı (${winningTrades} kârlı)${inPosition ? " + 1 açık" : ""}`;

    document.getElementById("bt-kpi-dd").textContent = `-%${maxDrawdown.toFixed(2)}`;
    const isIntraday = tf !== "1d";
    const periodText = `${formatDateStr(candles[startIdx].time, false)} → ${formatDateStr(lastCandle.time, false)}`;
    document.getElementById("bt-kpi-period").textContent = periodText;

    document.getElementById("bt-chart-title").textContent = `${cfg.symbol} (${tf}) — ${source}`;
    document.getElementById("bt-equity-note").textContent = `Başlangıç: ${formatPrice(initialCapital, currency)} → Bitiş: ${formatPrice(finalEquity, currency)}`;
    statusEl.textContent = `Test tamamlandı: ${candles.length} mum tarandı (${periodText}).`;

    // İşlem Tablosunu Doldur
    const tbody = document.getElementById("bt-trades-body");
    if (trades.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="color:var(--text-muted); text-align:center;">Bu kurallarla hiç işlem tetiklenmedi. Alım RSI değerini biraz yükseltip (ör. 40) tekrar deneyebilirsin.</td></tr>`;
    } else {
      tbody.innerHTML = trades.map((t, idx) => `
        <tr>
          <td>${idx + 1}</td>
          <td>${formatDateStr(t.entryTime, isIntraday)}</td>
          <td>${formatPrice(t.entryPrice, currency)}</td>
          <td>${t.open ? "—" : formatDateStr(t.exitTime, isIntraday)}</td>
          <td>${formatPrice(t.exitPrice, currency)}</td>
          <td class="${t.pnlPct >= 0 ? "up" : "down"}" style="font-weight:700;">${t.pnlPct >= 0 ? "+" : ""}${t.pnlPct.toFixed(2)}%</td>
          <td style="color:${t.open ? "var(--accent)" : "var(--text-muted)"};">${t.reason}</td>
        </tr>
      `).join("");
    }

    renderBacktestCharts(candles, markers, equityCurve, initialCapital, isIntraday, lastCandle.close);

    btn.disabled = false;
    btn.textContent = "▶ Testi Çalıştır";
  }

  function renderBacktestCharts(candles, markers, equityCurve, initialCapital, isIntraday, refPrice) {
    const cContainer = document.getElementById("bt-candle-chart");
    const eContainer = document.getElementById("bt-equity-chart");

    if (btCandleChart) btCandleChart.remove();
    if (btEquityChart) btEquityChart.remove();

    const precision = getPrecision(refPrice);
    const minMove = Number((1 / Math.pow(10, precision)).toFixed(precision));

    const common = {
      layout: { background: { color: "#161b22" }, textColor: "#8b949e" },
      grid: { vertLines: { color: "#21262d" }, horzLines: { color: "#21262d" } },
      rightPriceScale: { borderColor: "#2a323d" },
      timeScale: { borderColor: "#2a323d", timeVisible: isIntraday, secondsVisible: false }
    };

    btCandleChart = LightweightCharts.createChart(cContainer, {
      ...common,
      width: cContainer.clientWidth,
      height: 320
    });

    const candleSeries = btCandleChart.addCandlestickSeries({
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
      priceFormat: { type: "price", precision, minMove }
    });
    candleSeries.setData(candles);
    candleSeries.setMarkers(markers);
    btCandleChart.timeScale().fitContent();

    btEquityChart = LightweightCharts.createChart(eContainer, {
      ...common,
      width: eContainer.clientWidth,
      height: 135
    });

    const eqSeries = btEquityChart.addAreaSeries({
      lineColor: "#58a6ff",
      topColor: "rgba(88, 166, 255, 0.28)",
      bottomColor: "rgba(88, 166, 255, 0.02)",
      lineWidth: 2
    });
    eqSeries.setData(equityCurve);
    eqSeries.createPriceLine({
      price: initialCapital,
      color: "#8b949e",
      lineWidth: 1,
      lineStyle: LightweightCharts.LineStyle.Dotted,
      axisLabelVisible: true,
      title: "BAŞLANGIÇ"
    });
    btEquityChart.timeScale().fitContent();
  }

  window.addEventListener("resize", () => {
    const btView = document.getElementById("backtest-view");
    if (!btView || btView.style.display === "none") return;
    const cc = document.getElementById("bt-candle-chart");
    const ec = document.getElementById("bt-equity-chart");
    if (btCandleChart && cc) btCandleChart.applyOptions({ width: cc.clientWidth });
    if (btEquityChart && ec) btEquityChart.applyOptions({ width: ec.clientWidth });
  });

  wireNavigation();
})();