// =========================================================
// STRATEJİ DÜZELTMESİ + CANLI KRİPTO / HİSSE EKLEME MODÜLÜ
// =========================================================
(function () {
  const CUSTOM_ASSETS_KEY = "strateji_custom_assets_v1";

  // ---------------------------------------------------------
  // 1. GELİŞTİRİLMİŞ STRATEJİ MOTORU (Veto Kurallı)
  // ---------------------------------------------------------
  window.analyzeAsset = function (config, rawCandles, sourceLabel) {
    const displayCurrency = getDisplayCurrency(config);
    const fxMultiplier = config.type === "commodity" ? (fxRates[commodityCurrency] || 1) : 1;
    const candles = scaleCandles(rawCandles, fxMultiplier);

    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2] || last;
    const price = last.close;
    const change = prev.close ? +(((price - prev.close) / prev.close) * 100).toFixed(2) : 0;

    const ema20Series = calcEMA(candles, 20);
    const ema50Series = calcEMA(candles, 50);
    const rsiSeries = calcRSI(candles, 14);

    const ema20 = ema20Series.length ? ema20Series[ema20Series.length - 1].value : null;
    const ema50 = ema50Series.length ? ema50Series[ema50Series.length - 1].value : null;
    const rsi = rsiSeries.length ? +rsiSeries[rsiSeries.length - 1].value.toFixed(1) : null;

    const { support, resistance } = calcSupportResistance(candles);
    const distSupportPct = support > 0 ? ((price - support) / support) * 100 : 99;
    const distResistPct = price > 0 ? ((resistance - price) / price) * 100 : 99;

    const bandWidth = resistance - support;
    const rangePos = bandWidth > 0 ? (price - support) / bandWidth : 0.5;

    let buyScore = 0;
    let sellScore = 0;
    const rules = [];

    // 1) RSI Değerlendirmesi
    if (rsi === null) {
      rules.push({ ok: false, text: `RSI (14) için yeterli geçmiş mum yok (${candles.length} mum)` });
    } else if (rsi <= 35) {
      buyScore += 2;
      rules.push({ ok: true, text: `RSI aşırı satımda (${rsi}) — güçlü dip bölgesi` });
    } else if (rsi <= 45) {
      buyScore += 1;
      rules.push({ ok: true, text: `RSI soğumuş (${rsi}) — kademeli alıma uygun` });
    } else if (rsi >= 68) {
      sellScore += 2;
      rules.push({ ok: true, text: `RSI aşırı alımda (${rsi}) — kâr alma bölgesi` });
    } else if (rsi >= 62) {
      sellScore += 1;
      rules.push({ ok: true, text: `RSI yüksek bölgede (${rsi}) — ısınma işareti` });
    } else {
      rules.push({ ok: false, text: `RSI nötr aralıkta (${rsi})` });
    }

    // 2) Kanal İçi Konum + Destek/Direnç (Dar bant hatasını önler)
    if (distSupportPct <= 4.0 && rangePos <= 0.35) {
      buyScore += 2;
      rules.push({ ok: true, text: `Fiyat ana desteğe yakın (%${Math.max(0, distSupportPct).toFixed(1)}) ve alt bantta` });
    } else if (distResistPct <= 4.0 && rangePos >= 0.65) {
      sellScore += 2;
      rules.push({ ok: true, text: `Fiyat ana dirençte (%${Math.max(0, distResistPct).toFixed(1)} mesafe) — üst bant` });
    } else {
      rules.push({
        ok: false,
        text: `Destekten +%${Math.max(0, distSupportPct).toFixed(1)} yukarıda, dirence %${Math.max(0, distResistPct).toFixed(1)} var`
      });
    }

    // 3) EMA Trend Teyidi
    if (ema20 !== null && ema50 !== null) {
      if (price > ema20 && ema20 > ema50) {
        buyScore += 1;
        rules.push({ ok: true, text: "Ana trend pozitif (Fiyat > EMA 20 > EMA 50)" });
      } else if (price < ema20 && ema20 < ema50) {
        rules.push({ ok: false, text: "Düşüş trendi baskın (Fiyat EMA 20/50 altında)" });
      } else {
        rules.push({ ok: false, text: "EMA 20 ve EMA 50 yatay / geçiş aşamasında" });
      }
      if (price > ema20 * 1.08) {
        sellScore += 1;
        rules.push({ ok: true, text: "Fiyat EMA 20 ortalamasından %8+ uzaklaştı" });
      }
    }

    // 4) Kesin Güvenlik Veto Kuralları
    const buyVetoRsi = rsi !== null && rsi > 48;
    const buyVetoResist = distResistPct < 3.0;
    const sellVetoRsi = rsi !== null && rsi < 55;
    const sellVetoSupport = distSupportPct < 2.5;

    if (buyVetoResist && buyScore > 0) {
      rules.push({ ok: false, text: "Alım vetosu: Dirence %3'ten az alan kaldı (düşük kâr marjı)" });
    }
    if (buyVetoRsi && distSupportPct <= 4.0) {
      rules.push({ ok: false, text: `Alım vetosu: RSI (${rsi}) 48 üzerinde, gerçek dip değil` });
    }

    let signal = "neutral";
    let signalLabel = "BEKLE";
    let trendNote = "Net dip veya tepe teyidi yok; sabırla uygun bölge bekleniyor.";

    if (buyScore >= 3 && buyScore > sellScore && !buyVetoRsi && !buyVetoResist) {
      signal = "buy";
      signalLabel = "GÜVENLİ ALIM";
      trendNote = "Düşük RSI + destek yakınlığı + yeterli yükseliş alanı bir arada.";
    } else if (sellScore >= 3 && sellScore > buyScore && !sellVetoRsi && !sellVetoSupport) {
      signal = "sell";
      signalLabel = "SATIM BÖLGESİ";
      trendNote = "Yüksek RSI ve/veya direnç teması: kâr realizasyonu için dikkat bölgesi.";
    } else if (distResistPct < 2.0) {
      trendNote = "Fiyat direnç sınırında; yeni alım riskli, kırılım veya geri çekilme beklenmeli.";
    }

    const finalSource = config.type === "commodity" && commodityCurrency !== "USD"
      ? `${sourceLabel} · ${commodityCurrency} (${fxSource})`
      : sourceLabel;

    return {
      ...config,
      displayCurrency,
      price,
      change,
      rsi,
      ema20,
      ema50,
      support,
      resistance,
      distSupportPct,
      distResistPct,
      signal,
      signalLabel,
      trendNote,
      rules,
      candles,
      ema20Series,
      ema50Series,
      rsiSeries,
      sourceLabel: finalSource
    };
  };

  // ---------------------------------------------------------
  // 2. SONRADAN EKLENEN HİSSELER İÇİN CANLI YAHOO VERİSİ
  // ---------------------------------------------------------
  async function fetchYahooViaProxy(yahooSymbol, tf) {
    const map = {
      "1m":  { range: "5d",  interval: "1m",  resample4h: false },
      "15m": { range: "1mo", interval: "15m", resample4h: false },
      "1h":  { range: "3mo", interval: "1h",  resample4h: false },
      "4h":  { range: "6mo", interval: "1h",  resample4h: true  },
      "1d":  { range: "1y",  interval: "1d",  resample4h: false },
      "1M":  { range: "5y",  interval: "1mo", resample4h: false }
    };
    const tfCfg = map[tf] || map["1d"];
    const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=${tfCfg.range}&interval=${tfCfg.interval}`;

    const proxies = [
      `https://corsproxy.io/?url=${encodeURIComponent(targetUrl)}`,
      `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`
    ];

    let json = null;
    for (const proxyUrl of proxies) {
      try {
        const res = await fetch(proxyUrl);
        if (!res.ok) continue;
        const parsed = await res.json();
        if (parsed && parsed.chart && parsed.chart.result && parsed.chart.result[0]) {
          json = parsed;
          break;
        }
      } catch (_) {}
    }

    if (!json) throw new Error("Hisse verisi alınamadı");

    const result = json.chart.result[0];
    const meta = result.meta || {};
    const timestamps = result.timestamp || [];
    const quote = result.indicators && result.indicators.quote && result.indicators.quote[0];
    if (!quote || timestamps.length < 2) throw new Error("Yetersiz mum verisi");

    let candles = [];
    const seen = new Set();
    for (let i = 0; i < timestamps.length; i++) {
      const t = timestamps[i];
      const o = quote.open[i], h = quote.high[i], l = quote.low[i], c = quote.close[i];
      if (o == null || h == null || l == null || c == null || seen.has(t)) continue;
      seen.add(t);
      candles.push({
        time: t,
        open: +o.toFixed(4),
        high: +Math.max(h, o, c).toFixed(4),
        low: +Math.min(l, o, c).toFixed(4),
        close: +c.toFixed(4)
      });
    }

    if (tfCfg.resample4h) {
      const buckets = new Map();
      for (const c of candles) {
        const bt = Math.floor(c.time / 14400) * 14400;
        if (!buckets.has(bt)) {
          buckets.set(bt, { time: bt, open: c.open, high: c.high, low: c.low, close: c.close });
        } else {
          const b = buckets.get(bt);
          b.high = Math.max(b.high, c.high);
          b.low = Math.min(b.low, c.low);
          b.close = c.close;
        }
      }
      candles = Array.from(buckets.values());
    }

    candles.sort((a, b) => a.time - b.time);
    return {
      candles: candles.slice(-120),
      shortName: meta.shortName || meta.longName || yahooSymbol
    };
  }

  // Orijinal loadRawCandles fonksiyonunu sar (yeni eklenen hisseleri de canlı çeksin)
  const origLoadRawCandles = window.loadRawCandles;
  window.loadRawCandles = async function (config, tf, forceRefresh = false) {
    const key = `${config.id}_${tf}`;
    if (!forceRefresh && rawCandleCache[key]) return rawCandleCache[key];

    if (config.isCustom && config.yahoo) {
      try {
        const { candles } = await fetchYahooViaProxy(config.yahoo, tf);
        const result = { candles, source: "Canlı Hisse (Yahoo)" };
        rawCandleCache[key] = result;
        return result;
      } catch (err) {
        console.warn("Özel hisse çekilemedi:", config.symbol, err);
      }
    }

    return origLoadRawCandles(config, tf, forceRefresh);
  };

  // ---------------------------------------------------------
  // 3. KAYITLI ÖZEL VARLIKLARI YÜKLE & SİLME BUTONU EKLE
  // ---------------------------------------------------------
  function getSavedCustomAssets() {
    try {
      return JSON.parse(localStorage.getItem(CUSTOM_ASSETS_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }

  function saveCustomAssets(list) {
    localStorage.setItem(CUSTOM_ASSETS_KEY, JSON.stringify(list));
  }

  function hydrateCustomAssets() {
    const saved = getSavedCustomAssets();
    saved.forEach(item => {
      if (!WATCHLIST_CONFIG.some(c => c.id === item.id)) {
        WATCHLIST_CONFIG.push({ ...item, isCustom: true });
      }
    });
  }

  function syncBacktestDropdown() {
    const selectEl = document.getElementById("bt-asset");
    if (!selectEl) return;
    const prevVal = selectEl.value;
    selectEl.innerHTML = "";
    WATCHLIST_CONFIG.forEach(cfg => {
      const opt = document.createElement("option");
      opt.value = cfg.id;
      opt.textContent = `${cfg.symbol} — ${cfg.name} (${TYPE_LABELS[cfg.type]})`;
      selectEl.appendChild(opt);
    });
    if (WATCHLIST_CONFIG.some(c => c.id === prevVal)) selectEl.value = prevVal;
  }

  function removeCustomAsset(assetId) {
    const idx = WATCHLIST_CONFIG.findIndex(c => c.id === assetId && c.isCustom);
    if (idx === -1) return;
    WATCHLIST_CONFIG.splice(idx, 1);

    const saved = getSavedCustomAssets().filter(a => a.id !== assetId);
    saveCustomAssets(saved);

    delete stateMap[assetId];
    Object.keys(rawCandleCache).forEach(k => {
      if (k.startsWith(assetId + "_")) delete rawCandleCache[k];
    });

    syncBacktestDropdown();

    if (selectedId === assetId) {
      selectAsset(WATCHLIST_CONFIG[0].id);
    } else {
      renderWatchlist();
    }
  }

  // Orijinal renderWatchlist'i sar: özel eklenen varlıklara "×" silme ikonu koy
  const origRenderWatchlist = window.renderWatchlist;
  window.renderWatchlist = function () {
    origRenderWatchlist();
    const cards = document.querySelectorAll("#watchlist .asset-card");
    cards.forEach(card => {
      const symEl = card.querySelector(".asset-symbol");
      if (!symEl) return;
      const cfg = WATCHLIST_CONFIG.find(c => c.symbol === symEl.textContent && c.isCustom);
      if (!cfg) return;

      const topRow = card.querySelector(".asset-row");
      if (!topRow || topRow.querySelector(".btn-del-asset")) return;

      const delBtn = document.createElement("button");
      delBtn.className = "btn-del-asset";
      delBtn.textContent = "×";
      delBtn.title = "Listeden kaldır";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeCustomAsset(cfg.id);
      });

      const rightWrap = document.createElement("div");
      rightWrap.style.cssText = "display:flex; align-items:center; gap:6px;";
      const priceEl = topRow.querySelector(".asset-price");
      if (priceEl) {
        topRow.removeChild(priceEl);
        rightWrap.appendChild(priceEl);
      }
      rightWrap.appendChild(delBtn);
      topRow.appendChild(rightWrap);
    });
  };

  // ---------------------------------------------------------
  // 4. SOL PANELDE "+ VARLIK EKLE" ARAYÜZÜ
  // ---------------------------------------------------------
  const style = document.createElement("style");
  style.textContent = `
    .add-asset-toggle {
      width: 100%;
      background: rgba(88, 166, 255, 0.12);
      border: 1px dashed var(--accent);
      color: var(--accent);
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s;
    }
    .add-asset-toggle:hover { background: rgba(88, 166, 255, 0.22); }

    .add-asset-box {
      display: none;
      flex-direction: column;
      gap: 7px;
      background: var(--bg-main);
      border: 1px solid var(--border);
      padding: 9px;
      border-radius: 7px;
    }
    .add-asset-box.open { display: flex; }

    .add-asset-row {
      display: flex;
      gap: 6px;
    }

    .add-asset-box select,
    .add-asset-box input {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      color: var(--text-main);
      padding: 6px 8px;
      border-radius: 5px;
      font-size: 12px;
      outline: none;
    }
    .add-asset-box select { width: 92px; flex-shrink: 0; }
    .add-asset-box input { flex: 1; min-width: 0; text-transform: uppercase; }
    .add-asset-box input:focus,
    .add-asset-box select:focus { border-color: var(--accent); }

    .add-asset-submit {
      background: var(--buy);
      color: #0d1117;
      border: none;
      padding: 6px 10px;
      border-radius: 5px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .add-asset-submit:disabled { opacity: 0.5; cursor: wait; }

    .add-asset-msg {
      font-size: 11px;
      line-height: 1.35;
      color: var(--text-muted);
      min-height: 14px;
    }
    .add-asset-msg.err { color: var(--sell); }
    .add-asset-msg.ok { color: var(--buy); }

    .btn-del-asset {
      background: transparent;
      border: 1px solid var(--border);
      color: var(--text-muted);
      width: 20px;
      height: 20px;
      border-radius: 4px;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .btn-del-asset:hover { color: var(--sell); border-color: var(--sell); }
  `;
  document.head.appendChild(style);

  function mountAddAssetUI() {
    const header = document.querySelector(".sidebar-header");
    if (!header || document.getElementById("add-asset-toggle")) return;

    const toggleBtn = document.createElement("button");
    toggleBtn.id = "add-asset-toggle";
    toggleBtn.className = "add-asset-toggle";
    toggleBtn.textContent = "+ Yeni Kripto veya Hisse Ekle";

    const box = document.createElement("div");
    box.className = "add-asset-box";
    box.id = "add-asset-box";
    box.innerHTML = `
      <div class="add-asset-row">
        <select id="add-asset-type">
          <option value="crypto">Kripto</option>
          <option value="bist">BIST</option>
          <option value="us">ABD</option>
        </select>
        <input type="text" id="add-asset-input" placeholder="Örn: SOL, TAO, RENDER" />
      </div>
      <button class="add-asset-submit" id="add-asset-submit">Ara ve Listeye Ekle</button>
      <div class="add-asset-msg" id="add-asset-msg">Sadece kısa kodu yaz (ör. SOL, GARAN, TSLA).</div>
    `;

    header.appendChild(toggleBtn);
    header.appendChild(box);

    const typeSel = document.getElementById("add-asset-type");
    const inputEl = document.getElementById("add-asset-input");
    const submitBtn = document.getElementById("add-asset-submit");
    const msgEl = document.getElementById("add-asset-msg");

    const placeholders = {
      crypto: "Örn: SOL, TAO, RENDER, AVAX",
      bist: "Örn: GARAN, SISE, EREGL, BIMAS",
      us: "Örn: TSLA, MSFT, AMZN, META"
    };

    typeSel.addEventListener("change", () => {
      inputEl.placeholder = placeholders[typeSel.value];
    });

    toggleBtn.addEventListener("click", () => {
      const isOpen = box.classList.toggle("open");
      toggleBtn.textContent = isOpen ? "− Ekleme Panelini Kapat" : "+ Yeni Kripto veya Hisse Ekle";
      if (isOpen) inputEl.focus();
    });

    async function handleAdd() {
      const raw = inputEl.value.trim().toUpperCase();
      const type = typeSel.value;
      if (!raw) return;

      msgEl.className = "add-asset-msg";
      msgEl.textContent = "Doğrulanıyor ve canlı veri kontrol ediliyor...";
      submitBtn.disabled = true;

      try {
        let newAsset = null;

        if (type === "crypto") {
          const base = raw.replace(/\/?USDT$/i, "").replace(/[^A-Z0-9]/g, "");
          if (!base) throw new Error("Geçerli bir coin kodu yaz.");

          const id = "c_" + base.toLowerCase();
          const existing = WATCHLIST_CONFIG.find(c => c.id === id || c.id === base.toLowerCase() || c.binance === base + "USDT");
          if (existing) {
            msgEl.className = "add-asset-msg ok";
            msgEl.textContent = `${existing.symbol} zaten listende, açılıyor...`;
            selectAsset(existing.id);
            submitBtn.disabled = false;
            return;
          }

          // 1) Binance Public üzerinde doğrula
          let binancePair = base + "USDT";
          let foundOnBinance = false;
          try {
            const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${binancePair}&interval=1d&limit=5`);
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data) && data.length >= 2) foundOnBinance = true;
            }
          } catch (_) {}

          if (foundOnBinance) {
            newAsset = {
              id,
              symbol: `${base}/USDT`,
              name: base,
              type: "crypto",
              currency: "$",
              binance: binancePair,
              isCustom: true
            };
          } else {
            // 2) Yedek: CoinGecko üzerinde ara
            const cgRes = await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(base)}`);
            if (!cgRes.ok) throw new Error(`${base} Binance'te bulunamadı.`);
            const cgJson = await cgRes.json();
            const match = (cgJson.coins || []).find(c => c.symbol.toUpperCase() === base) || (cgJson.coins || [])[0];
            if (!match) throw new Error(`"${base}" için kripto bulunamadı.`);

            newAsset = {
              id,
              symbol: `${match.symbol.toUpperCase()}/USDT`,
              name: match.name,
              type: "crypto",
              currency: "$",
              coingecko: match.id,
              isCustom: true
            };
          }
        } else {
          // BIST veya ABD hissesi
          const clean = raw.replace(/\.IS$/i, "").replace(/[^A-Z0-9.-]/g, "");
          if (!clean) throw new Error("Geçerli bir hisse kodu yaz.");

          const yahooSym = type === "bist" ? `${clean}.IS` : clean;
          const id = `${type}_${clean.toLowerCase()}`;
          const existing = WATCHLIST_CONFIG.find(c => c.id === id || c.id === clean.toLowerCase() || c.yahoo === yahooSym);
          if (existing) {
            msgEl.className = "add-asset-msg ok";
            msgEl.textContent = `${existing.symbol} zaten listende, açılıyor...`;
            selectAsset(existing.id);
            submitBtn.disabled = false;
            return;
          }

          const { candles, shortName } = await fetchYahooViaProxy(yahooSym, "1d");
          newAsset = {
            id,
            symbol: clean,
            name: shortName,
            type,
            currency: type === "bist" ? "₺" : "$",
            yahoo: yahooSym,
            mockPrice: candles[candles.length - 1].close,
            mockSeed: 700 + Math.floor(Math.random() * 200),
            isCustom: true
          };
          rawCandleCache[`${id}_1d`] = { candles, source: "Canlı Hisse (Yahoo)" };
        }

        // Listeye ve tarayıcı hafızasına kaydet
        WATCHLIST_CONFIG.push(newAsset);
        const saved = getSavedCustomAssets();
        saved.push(newAsset);
        saveCustomAssets(saved);
        syncBacktestDropdown();

        inputEl.value = "";
        msgEl.className = "add-asset-msg ok";
        msgEl.textContent = `✓ ${newAsset.symbol} (${newAsset.name}) eklendi!`;

        await selectAsset(newAsset.id);
      } catch (err) {
        msgEl.className = "add-asset-msg err";
        msgEl.textContent = `Hata: ${err.message || "Sembol bulunamadı."}`;
      } finally {
        submitBtn.disabled = false;
      }
    }

    submitBtn.addEventListener("click", handleAdd);
    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter") handleAdd();
    });
  }

  // Başlat
  hydrateCustomAssets();
  mountAddAssetUI();

  // Eğer ilk tarama bizden önce bittiyse tüm varlıkları yeni kurallarla hemen tekrar hesapla
  if (Object.keys(stateMap).length > 0) {
    scanAllAssets(false);
  }
})();
// =========================================================
// WEB ARAYÜZÜ CANLI HABER AKIŞI & RİSK PANELİ
// =========================================================
(function () {
  let cachedBotNews = null;
  const liveNewsCache = {};
  let activeNewsAssetId = null;

  const NEG_WORDS = [
    "hack", "exploit", "lawsuit", "sec ", "bankrupt", "crash", "plunge", "dump",
    "delist", "scam", "fraud", "fined", "ban", "tariff", "war ", "recession",
    "downgrade", "slump", "tumbles", "sell-off", "iflas", "zarar", "ceza",
    "soruşturma", "dava", "çöküş", "sert düşüş", "bedelli", "kriz", "savaş", "düştü"
  ];
  const POS_WORDS = [
    "etf", "approved", "approval", "partnership", "record", "surge", "rally",
    "upgrade", "beats", "bullish", "adoption", "buyback", "dividend", "rekor",
    "temettü", "anlaşma", "ortaklık", "ihale", "yükseldi", "artış", "büyüme", "onay"
  ];

  const style = document.createElement("style");
  style.textContent = `
    #news-panel-box {
      background: var(--bg-panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .news-panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .news-panel-head h3 {
      font-size: 13px;
      color: var(--text-main);
      margin: 0;
    }
    .news-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 999px;
    }
    .news-badge.pos { background: rgba(38, 166, 154, 0.16); color: #26a69a; }
    .news-badge.risk { background: rgba(239, 83, 80, 0.16); color: #ef5350; }
    .news-badge.neu { background: rgba(139, 148, 158, 0.16); color: var(--text-muted); }

    .news-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .news-item {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 12px;
      padding: 8px 10px;
      background: var(--bg-main);
      border: 1px solid var(--border);
      border-radius: 7px;
      text-decoration: none;
      color: var(--text-main);
      font-size: 12.5px;
      line-height: 1.4;
      transition: border-color 0.15s;
    }
    .news-item:hover { border-color: var(--accent); color: var(--accent); }
    .news-item-date {
      font-size: 11px;
      color: var(--text-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .news-empty {
      font-size: 12px;
      color: var(--text-muted);
    }
  `;
  document.head.appendChild(style);

  function ensureNewsContainer() {
    let box = document.getElementById("news-panel-box");
    if (box) return box;

    const workspace = document.querySelector(".workspace");
    const detailPanel = workspace && workspace.children[1];
    if (!detailPanel) return null;

    box = document.createElement("div");
    box.id = "news-panel-box";
    box.innerHTML = `
      <div class="news-panel-head">
        <h3 id="news-panel-title">📰 Güncel Haberler</h3>
        <span id="news-panel-badge" class="news-badge neu">Yükleniyor...</span>
      </div>
      <div id="news-panel-list" class="news-list">
        <div class="news-empty">Haber akışı getiriliyor...</div>
      </div>
    `;
    detailPanel.appendChild(box);
    return box;
  }

  async function loadBotNews() {
    if (cachedBotNews) return cachedBotNews;
    const urls = [
      `./data.json?t=${Date.now()}`,
      `https://raw.githubusercontent.com/Ampolir0s/SG9/main/data.json?t=${Date.now()}`
    ];
    for (const u of urls) {
      try {
        const res = await fetch(u);
        if (!res.ok) continue;
        const json = await res.json();
        if (json && json.news && Object.keys(json.news).length > 0) {
          cachedBotNews = json.news;
          return cachedBotNews;
        }
      } catch (_) {}
    }
    cachedBotNews = {};
    return cachedBotNews;
  }

  async function fetchLiveNewsFallback(cfg) {
    if (liveNewsCache[cfg.id]) return liveNewsCache[cfg.id];
    const isTr = cfg.type === "bist";
    const baseSym = cfg.symbol.replace("/USDT", "").replace(/\s*\(.*\)/, "");
    const qText = isTr
      ? `${baseSym} hisse when:5d`
      : cfg.type === "crypto"
        ? `${baseSym} crypto when:5d`
        : `${baseSym} stock when:5d`;

    const rssUrl = isTr
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(qText)}&hl=tr&gl=TR&ceid=TR:tr`
      : `https://news.google.com/rss/search?q=${encodeURIComponent(qText)}&hl=en-US&gl=US&ceid=US:en`;

    const proxies = [
      `https://corsproxy.io/?url=${encodeURIComponent(rssUrl)}`,
      `https://api.allorigins.win/raw?url=${encodeURIComponent(rssUrl)}`
    ];

    for (const p of proxies) {
      try {
        const res = await fetch(p);
        if (!res.ok) continue;
        const xmlText = await res.text();
        const doc = new DOMParser().parseFromString(xmlText, "text/xml");
        const items = Array.from(doc.querySelectorAll("item")).slice(0, 4).map(el => ({
          title: (el.querySelector("title")?.textContent || "").trim(),
          link: (el.querySelector("link")?.textContent || "").trim(),
          pub: (el.querySelector("pubDate")?.textContent || "").trim()
        })).filter(x => x.title);

        if (items.length > 0) {
          liveNewsCache[cfg.id] = items;
          return items;
        }
      } catch (_) {}
    }
    return [];
  }

  function getSentiment(items) {
    let neg = 0, pos = 0;
    items.forEach(it => {
      const low = it.title.toLowerCase();
      NEG_WORDS.forEach(w => { if (low.includes(w)) neg++; });
      POS_WORDS.forEach(w => { if (low.includes(w)) pos++; });
    });
    if (neg > pos) return { cls: "risk", text: "⚠️ Olumsuz Haber Riski" };
    if (pos > neg) return { cls: "pos", text: "📈 Olumlu Haber Akışı" };
    return { cls: "neu", text: "● Nötr Haber Akışı" };
  }

  function formatNewsDate(pubStr) {
    if (!pubStr) return "";
    const d = new Date(pubStr);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("tr-TR", { day: "2-digit", month: "short" }) +
      " " + d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  }

  async function renderNewsForAsset(assetId) {
    const box = ensureNewsContainer();
    if (!box) return;

    const cfg = WATCHLIST_CONFIG.find(c => c.id === assetId);
    if (!cfg) return;

    activeNewsAssetId = assetId;
    const titleEl = document.getElementById("news-panel-title");
    const badgeEl = document.getElementById("news-panel-badge");
    const listEl = document.getElementById("news-panel-list");

    titleEl.textContent = `📰 Güncel Haberler — ${cfg.symbol}`;
    badgeEl.className = "news-badge neu";
    badgeEl.textContent = "Taranıyor...";
    listEl.innerHTML = `<div class="news-empty">Haberler yükleniyor...</div>`;

    const botNews = await loadBotNews();
    const lookupKey = assetId === "gau" ? "xau" : assetId;
    let items = botNews[lookupKey] || [];

    if (items.length === 0) {
      items = await fetchLiveNewsFallback(cfg);
    }

    if (activeNewsAssetId !== assetId) return;

    listEl.innerHTML = "";
    if (!items.length) {
      badgeEl.className = "news-badge neu";
      badgeEl.textContent = "Haber Yok";
      listEl.innerHTML = `<div class="news-empty">Son birkaç günde bu varlık için öne çıkan haber bulunamadı.</div>`;
      return;
    }

    const sent = getSentiment(items);
    badgeEl.className = `news-badge ${sent.cls}`;
    badgeEl.textContent = sent.text;

    items.slice(0, 4).forEach(item => {
      const a = document.createElement("a");
      a.className = "news-item";
      a.href = /^https?:\/\//i.test(item.link) ? item.link : "#";
      a.target = "_blank";
      a.rel = "noopener noreferrer";

      const spanTitle = document.createElement("span");
      spanTitle.textContent = item.title;

      const spanDate = document.createElement("span");
      spanDate.className = "news-item-date";
      spanDate.textContent = formatNewsDate(item.pub);

      a.appendChild(spanTitle);
      a.appendChild(spanDate);
      listEl.appendChild(a);
    });
  }

  // Varlık değiştikçe haber kutusunu otomatik güncelle
  const origRenderDetail = window.renderSelectedDetail;
  if (typeof origRenderDetail === "function") {
    window.renderSelectedDetail = function (state) {
      origRenderDetail(state);
      if (state && state.id) renderNewsForAsset(state.id);
    };
  }

  if (typeof selectedId !== "undefined" && selectedId) {
    renderNewsForAsset(selectedId);
  }
})();