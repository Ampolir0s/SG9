import html
import json
import os
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
import pandas as pd
import yfinance as yf

# 1) Saatlik taranacak Yahoo Finance varliklari (data.json + Telegram)
YAHOO_ASSETS = {
    "xag":   {"yahoo": "SI=F",     "label": "XAG (Ons Gumus)", "currency": "$", "shock_pct": 2.5, "lang": "en", "news_q": "silver price market"},
    "brent": {"yahoo": "BZ=F",     "label": "BRENT Petrol",    "currency": "$", "shock_pct": 2.5, "lang": "en", "news_q": "Brent crude oil price"},
    "thyao": {"yahoo": "THYAO.IS", "label": "THYAO (BIST)",    "currency": "₺", "shock_pct": 4.0, "lang": "tr", "news_q": "THYAO OR Türk Hava Yolları hisse"},
    "asels": {"yahoo": "ASELS.IS", "label": "ASELS (BIST)",    "currency": "₺", "shock_pct": 4.0, "lang": "tr", "news_q": "ASELS OR Aselsan hisse"},
    "tuprs": {"yahoo": "TUPRS.IS", "label": "TUPRS (BIST)",    "currency": "₺", "shock_pct": 4.0, "lang": "tr", "news_q": "TUPRS OR Tüpraş hisse"},
    "kchol": {"yahoo": "KCHOL.IS", "label": "KCHOL (BIST)",    "currency": "₺", "shock_pct": 4.0, "lang": "tr", "news_q": "KCHOL OR Koç Holding hisse"},
    "nvda":  {"yahoo": "NVDA",     "label": "NVDA (ABD)",      "currency": "$", "shock_pct": 4.0, "lang": "en", "news_q": "NVDA OR Nvidia stock"},
    "aapl":  {"yahoo": "AAPL",     "label": "AAPL (ABD)",      "currency": "$", "shock_pct": 4.0, "lang": "en", "news_q": "AAPL OR Apple stock"},
}

# 2) Her 15 dakikada taranacak Kripto & Altin listesi (Telegram + Acil Alarm)
CRYPTO_ALERT_ASSETS = {
    "inj":    {"binance": "INJUSDT",    "yahoo": "INJ-USD",    "label": "INJ/USDT",        "currency": "$", "shock_pct": 5.0, "lang": "en", "news_q": "Injective INJ crypto"},
    "pendle": {"binance": "PENDLEUSDT", "yahoo": "PENDLE-USD", "label": "PENDLE/USDT",     "currency": "$", "shock_pct": 5.0, "lang": "en", "news_q": "Pendle crypto"},
    "near":   {"binance": "NEARUSDT",   "yahoo": "NEAR-USD",   "label": "NEAR/USDT",       "currency": "$", "shock_pct": 5.0, "lang": "en", "news_q": "NEAR Protocol crypto"},
    "night":  {"binance": "NIGHTUSDT",  "yahoo": None,         "label": "NIGHT/USDT",      "currency": "$", "shock_pct": 5.0, "lang": "en", "news_q": "Midnight NIGHT crypto token"},
    "btc":    {"binance": "BTCUSDT",    "yahoo": "BTC-USD",    "label": "BTC/USDT",        "currency": "$", "shock_pct": 4.0, "lang": "en", "news_q": "Bitcoin BTC price"},
    "eth":    {"binance": "ETHUSDT",    "yahoo": "ETH-USD",    "label": "ETH/USDT",        "currency": "$", "shock_pct": 4.5, "lang": "en", "news_q": "Ethereum ETH price"},
    "xau":    {"binance": "PAXGUSDT",   "yahoo": "GC=F",       "label": "XAU (Ons Altin)", "currency": "$", "shock_pct": 2.5, "lang": "en", "news_q": "gold price market"},
}

TIMEFRAMES = {
    "1m":  ("5d",  "1m",  False, 120),
    "15m": ("1mo", "15m", False, 120),
    "1h":  ("3mo", "1h",  False, 120),
    "4h":  ("6mo", "1h",  True,  120),
    "1d":  ("1y",  "1d",  False, 120),
    "1M":  ("5y",  "1mo", False, 60),
}

DATA_FILE = "data.json"
SHOCK_COOLDOWN_SEC = 3 * 3600  # Ayni varlik icin 3 saatte en fazla 1 ani hareket alarmi
HOURLY_INTERVAL_SEC = 55 * 60  # Yahoo Finance taramasi yaklasik saatte bir

NEGATIVE_KEYWORDS = [
    "hack", "hacked", "exploit", "lawsuit", "sec ", "sues", "sued", "bankrupt",
    "bankruptcy", "crash", "plunge", "plunges", "dump", "delist", "scam", "fraud",
    "investigation", "fined", "ban ", "banned", "tariff", "war ", "recession",
    "layoff", "downgrade", "slump", "tumbles", "sell-off", "selloff",
    "iflas", "zarar", "ceza", "soruşturma", "dava", "çöküş", "sert düşüş",
    "bedelli", "kriz", "savaş", "yaptırım", "yasak", "geriledi", "düştü"
]

POSITIVE_KEYWORDS = [
    "etf", "approved", "approval", "partnership", "record", "surge", "surges",
    "rally", "rallies", "upgrade", "beats", "bullish", "adoption", "buyback",
    "dividend", "rekor", "temettü", "anlaşma", "ortaklık", "ihale", "yükseldi",
    "artış", "büyüme", "onay", "kâr açıkladı", "hedef fiyat"
]


def load_existing_data():
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"updated_at": "", "last_yahoo_ts": 0, "assets": {}, "last_signals": {}, "last_shocks": {}, "news": {}}


def df_to_candles(df, limit):
    if df is None or df.empty:
        return []
    df = df.dropna(subset=["Open", "High", "Low", "Close"]).tail(limit)
    candles_by_time = {}
    for ts, row in df.iterrows():
        t = int(ts.timestamp())
        o = round(float(row["Open"]), 4)
        h = round(float(row["High"]), 4)
        l = round(float(row["Low"]), 4)
        c = round(float(row["Close"]), 4)
        h = max(h, o, c)
        l = min(l, o, c)
        candles_by_time[t] = {"time": t, "open": o, "high": h, "low": l, "close": c}
    return [candles_by_time[k] for k in sorted(candles_by_time.keys())]


def fetch_binance_candles(symbol, interval="4h", limit=100):
    url = f"https://data-api.binance.vision/api/v3/klines?symbol={symbol}&interval={interval}&limit={limit}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    return [
        {
            "time": int(k[0] // 1000),
            "open": float(k[1]),
            "high": float(k[2]),
            "low": float(k[3]),
            "close": float(k[4]),
        }
        for k in raw
    ]


# =========================================================
# UCRETSIZ HABER AKISI (Google News RSS) + RISK ANALIZI
# =========================================================
def fetch_news(query, lang="en", limit=3):
    if not query:
        return []
    try:
        q = urllib.parse.quote(f"{query} when:3d")
        if lang == "tr":
            url = f"https://news.google.com/rss/search?q={q}&hl=tr&gl=TR&ceid=TR:tr"
        else:
            url = f"https://news.google.com/rss/search?q={q}&hl=en-US&gl=US&ceid=US:en"

        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            xml_bytes = resp.read()

        root = ET.fromstring(xml_bytes)
        items = []
        for item in root.findall(".//item")[:limit]:
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            pub = (item.findtext("pubDate") or "").strip()
            if title:
                items.append({"title": title, "link": link, "pub": pub})
        return items
    except Exception as e:
        print(f"  - Haber cekilemedi ({query}): {e}")
        return []


def analyze_news_sentiment(news_items):
    if not news_items:
        return "neutral"
    neg_hits, pos_hits = 0, 0
    for item in news_items:
        low = item["title"].lower()
        for kw in NEGATIVE_KEYWORDS:
            if kw in low:
                neg_hits += 1
        for kw in POSITIVE_KEYWORDS:
            if kw in low:
                pos_hits += 1
    if neg_hits > pos_hits:
        return "risk"
    if pos_hits > neg_hits:
        return "positive"
    return "neutral"


def format_news_for_telegram(news_items):
    if not news_items:
        return ""
    sentiment = analyze_news_sentiment(news_items)
    if sentiment == "risk":
        header = "⚠️ <i>Haber Uyarısı (Olumsuz başlık tespit edildi):</i>"
    elif sentiment == "positive":
        header = "📈 <i>Haber Akışı (Olumlu):</i>"
    else:
        header = "📰 <i>Son Haberler:</i>"

    lines = [header]
    for item in news_items[:2]:
        t = item["title"]
        if len(t) > 95:
            t = t[:92] + "..."
        lines.append(f"• {html.escape(t)}")
    return "\n" + "\n".join(lines)


# =========================================================
# TEKNIK ANALIZ & ANI HAREKET MOTORU
# =========================================================
def calc_ema(closes, period):
    if len(closes) < period:
        return None
    k = 2 / (period + 1)
    ema = sum(closes[:period]) / period
    for price in closes[period:]:
        ema = price * k + ema * (1 - k)
    return ema


def calc_rsi(closes, period=14):
    if len(closes) <= period:
        return None
    gains, losses = 0.0, 0.0
    for i in range(1, period + 1):
        diff = closes[i] - closes[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses -= diff
    avg_gain = gains / period
    avg_loss = losses / period
    for i in range(period + 1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gain = diff if diff > 0 else 0.0
        loss = -diff if diff < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return round(100 - (100 / (1 + rs)), 1)


def evaluate_signal(candles):
    if not candles or len(candles) < 25:
        return None

    closes = [c["close"] for c in candles]
    price = closes[-1]
    rsi = calc_rsi(closes, 14)
    ema20 = calc_ema(closes, 20)
    ema50 = calc_ema(closes, 50)

    lookback = candles[-60:]
    pivot_lows, pivot_highs = [], []
    for i in range(2, len(lookback) - 2):
        lo, hi = lookback[i]["low"], lookback[i]["high"]
        if lo <= lookback[i - 1]["low"] and lo <= lookback[i - 2]["low"] and lo <= lookback[i + 1]["low"] and lo <= lookback[i + 2]["low"]:
            pivot_lows.append(lo)
        if hi >= lookback[i - 1]["high"] and hi >= lookback[i - 2]["high"] and hi >= lookback[i + 1]["high"] and hi >= lookback[i + 2]["high"]:
            pivot_highs.append(hi)

    recent30 = lookback[-30:]
    min_low = min(c["low"] for c in recent30)
    max_high = max(c["high"] for c in recent30)

    below = sorted([p for p in pivot_lows if p <= price * 1.005], reverse=True)
    above = sorted([p for p in pivot_highs if p >= price * 0.995])

    support = below[0] if below else min_low
    resistance = above[0] if above else max_high

    dist_sup = ((price - support) / support) * 100 if support > 0 else 99
    dist_res = ((resistance - price) / price) * 100 if price > 0 else 99

    band_width = resistance - support
    range_pos = (price - support) / band_width if band_width > 0 else 0.5

    buy_score, sell_score = 0, 0
    if rsi is not None:
        if rsi <= 35:
            buy_score += 2
        elif rsi <= 45:
            buy_score += 1
        elif rsi >= 68:
            sell_score += 2
        elif rsi >= 62:
            sell_score += 1

    if dist_sup <= 4.0 and range_pos <= 0.35:
        buy_score += 2
    elif dist_res <= 4.0 and range_pos >= 0.65:
        sell_score += 2

    if ema20 is not None and ema50 is not None:
        if price > ema20 and ema20 > ema50:
            buy_score += 1
        if price > ema20 * 1.08:
            sell_score += 1

    buy_veto = (rsi is not None and rsi > 48) or (dist_res < 3.0)
    sell_veto = (rsi is not None and rsi < 55) or (dist_sup < 2.5)

    signal = "neutral"
    if buy_score >= 3 and buy_score > sell_score and not buy_veto:
        signal = "buy"
    elif sell_score >= 3 and sell_score > buy_score and not sell_veto:
        signal = "sell"

    return {
        "signal": signal,
        "price": price,
        "rsi": rsi,
        "support": support,
        "resistance": resistance,
    }


def check_shock_move(candles, threshold_pct, window_bars=4):
    if not candles or len(candles) < 2:
        return None
    last_close = candles[-1]["close"]
    short_open = candles[-2]["open"]
    win_open = candles[-min(len(candles), window_bars)]["open"]

    pct_short = ((last_close - short_open) / short_open) * 100 if short_open > 0 else 0.0
    pct_win = ((last_close - win_open) / win_open) * 100 if win_open > 0 else 0.0

    best = pct_short if abs(pct_short) >= abs(pct_win) else pct_win
    if abs(best) >= threshold_pct:
        return round(best, 2)
    return None


def fmt_price(val, cur="$"):
    if val < 0.01:
        return f"{cur}{val:.6f}"
    if val < 1:
        return f"{cur}{val:.4f}"
    if val < 20:
        return f"{cur}{val:.3f}"
    return f"{cur}{val:,.2f}"


def send_telegram(text):
    token = os.environ.get("TELEGRAM_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        print("Telegram Secrets tanimli degil, bildirim atlandi.")
        return

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = {"chat_id": chat_id, "text": text, "parse_mode": "HTML"}
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status == 200:
                print("Telegram bildirimi gonderildi.")
    except Exception as e:
        print(f"Telegram gonderim hatasi: {e}")


def fetch_all():
    now_ts = int(time.time())
    data = load_existing_data()
    data.setdefault("assets", {})
    data.setdefault("news", {})
    prev_signals = data.get("last_signals", {})
    last_shocks = data.get("last_shocks", {})

    is_manual = os.environ.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
    last_yahoo_ts = int(data.get("last_yahoo_ts", 0))
    run_hourly = is_manual or (now_ts - last_yahoo_ts >= HOURLY_INTERVAL_SEC) or (len(data["assets"]) == 0)

    new_signals = dict(prev_signals)
    new_shocks = dict(last_shocks)
    signal_blocks = []
    shock_blocks = []
    data_changed = False

    print(f"Calisma modu: {'SAATLIK TAM TARAMA + HABER' if run_hourly else '15 DK HIZLI KRIPTO & ALARM TARAMASI'}")

    # 1) YAHOO FINANCE (Saatte 1 veya manuel calistirmada)
    if run_hourly:
        data_changed = True
        data["last_yahoo_ts"] = now_ts

        for asset_id, meta in YAHOO_ASSETS.items():
            symbol = meta["yahoo"]
            print(f"Taraniyor (Yahoo): {asset_id.upper()} ({symbol})")
            data["assets"].setdefault(asset_id, {})
            ticker = yf.Ticker(symbol)

            for tf, (period, interval, resample_4h, limit) in TIMEFRAMES.items():
                try:
                    df = ticker.history(period=period, interval=interval, auto_adjust=False)
                    if df is None or df.empty:
                        continue
                    if resample_4h:
                        df = (
                            df.resample("4h")
                            .agg({"Open": "first", "High": "max", "Low": "min", "Close": "last"})
                            .dropna()
                        )
                    candles = df_to_candles(df, limit)
                    if len(candles) >= 2:
                        data["assets"][asset_id][tf] = candles
                except Exception as e:
                    print(f"  - {tf} hatasi: {e}")

            # Haberleri saatlik onbellege kaydet
            news_items = fetch_news(meta["news_q"], meta["lang"], limit=3)
            if news_items:
                data["news"][asset_id] = news_items

            # A) Strateji sinyali kontrolu (4h yoksa 1d)
            candles_check = data["assets"][asset_id].get("4h") or data["assets"][asset_id].get("1d")
            res = evaluate_signal(candles_check)
            if res:
                sig = res["signal"]
                if sig in ("buy", "sell") and prev_signals.get(asset_id) != sig:
                    icon = "🟢 <b>GÜVENLİ ALIM</b>" if sig == "buy" else "🔴 <b>SATIM BÖLGESİ</b>"
                    news_txt = format_news_for_telegram(data["news"].get(asset_id, []))
                    signal_blocks.append(
                        f"{icon} — <b>{meta['label']}</b>\n"
                        f"Fiyat: {fmt_price(res['price'], meta['currency'])} | RSI: {res['rsi']}\n"
                        f"Destek: {fmt_price(res['support'], meta['currency'])} · Direnç: {fmt_price(res['resistance'], meta['currency'])}"
                        f"{news_txt}"
                    )
                new_signals[asset_id] = sig

            # B) Ani hareket alarmi (1h mumlarinda)
            candles_1h = data["assets"][asset_id].get("1h")
            shock = check_shock_move(candles_1h, meta["shock_pct"], window_bars=2)
            if shock is not None and (now_ts - int(last_shocks.get(asset_id, 0)) >= SHOCK_COOLDOWN_SEC):
                arrow = "🚀 <b>ANİ YÜKSELİŞ</b>" if shock > 0 else "🚨 <b>ANİ DÜŞÜŞ</b>"
                last_p = candles_1h[-1]["close"]
                news_txt = format_news_for_telegram(data["news"].get(asset_id, []))
                shock_blocks.append(
                    f"{arrow} — <b>{meta['label']}</b> ({'+' if shock > 0 else ''}{shock}%)\n"
                    f"Güncel Fiyat: {fmt_price(last_p, meta['currency'])}"
                    f"{news_txt}"
                )
                new_shocks[asset_id] = now_ts

    # 2) KRIPTO & ALTIN (Her 15 dakikada bir calisir)
    for asset_id, meta in CRYPTO_ALERT_ASSETS.items():
        print(f"Taraniyor (15dk Kripto/Altin): {meta['label']}")
        candles_15m = None
        candles_4h = None

        try:
            candles_15m = fetch_binance_candles(meta["binance"], "15m", 10)
            candles_4h = fetch_binance_candles(meta["binance"], "4h", 100)
        except Exception as e:
            print(f"  - Binance hatasi ({meta['binance']}): {e}")

        # Saatlik modda kripto haberlerini de guncelle
        if run_hourly:
            news_items = fetch_news(meta["news_q"], meta["lang"], limit=3)
            if news_items:
                data["news"][asset_id] = news_items

        # A) Ani hareket kontrolu (15dk mumlarda son 1 saatlik pencere)
        shock = check_shock_move(candles_15m, meta["shock_pct"], window_bars=4)
        if shock is not None and (now_ts - int(last_shocks.get(asset_id, 0)) >= SHOCK_COOLDOWN_SEC):
            # Acil durumda anlik taze haber cek
            fresh_news = fetch_news(meta["news_q"], meta["lang"], limit=3) or data["news"].get(asset_id, [])
            if fresh_news:
                data["news"][asset_id] = fresh_news
            arrow = "🚀 <b>ANİ YÜKSELİŞ</b>" if shock > 0 else "🚨 <b>ANİ DÜŞÜŞ</b>"
            last_p = candles_15m[-1]["close"]
            shock_blocks.append(
                f"{arrow} — <b>{meta['label']}</b> ({'+' if shock > 0 else ''}{shock}% / son 1S)\n"
                f"Güncel Fiyat: {fmt_price(last_p, meta['currency'])}"
                f"{format_news_for_telegram(fresh_news)}"
            )
            new_shocks[asset_id] = now_ts
            data_changed = True

        # B) 4S strateji sinyali kontrolu
        res = evaluate_signal(candles_4h)
        if res:
            sig = res["signal"]
            if sig in ("buy", "sell") and prev_signals.get(asset_id) != sig:
                fresh_news = fetch_news(meta["news_q"], meta["lang"], limit=3) or data["news"].get(asset_id, [])
                if fresh_news:
                    data["news"][asset_id] = fresh_news
                icon = "🟢 <b>GÜVENLİ ALIM</b>" if sig == "buy" else "🔴 <b>SATIM BÖLGESİ</b>"
                signal_blocks.append(
                    f"{icon} — <b>{meta['label']}</b>\n"
                    f"Fiyat: {fmt_price(res['price'], meta['currency'])} | RSI: {res['rsi']}\n"
                    f"Destek: {fmt_price(res['support'], meta['currency'])} · Direnç: {fmt_price(res['resistance'], meta['currency'])}"
                    f"{format_news_for_telegram(fresh_news)}"
                )
            if prev_signals.get(asset_id) != sig:
                data_changed = True
            new_signals[asset_id] = sig

    # Sadece degisiklik varsa data.json'i guncelle (gereksiz commit spam'ini onler)
    if data_changed:
        data["last_signals"] = new_signals
        data["last_shocks"] = new_shocks
        data["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"), ensure_ascii=False)
        print(f"{DATA_FILE} guncellendi ({data['updated_at']}).")
    else:
        print("15dk kripto taramasi temiz, yeni sinyal/alarm yok — commit atlandi.")

    footer = "\n\n🔗 https://ampolir0s.github.io/SG9/"

    if shock_blocks:
        send_telegram("⚡ <b>ACİL PİYASA HAREKETİ ALARMI</b>\n\n" + "\n\n".join(shock_blocks[:6]) + footer)

    if signal_blocks:
        send_telegram("📊 <b>YENİ STRATEJİ SİNYALİ (4S)</b>\n\n" + "\n\n".join(signal_blocks[:6]) + footer)


if __name__ == "__main__":
    fetch_all()