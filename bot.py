import json
import os
import urllib.request
from datetime import datetime, timezone
import pandas as pd
import yfinance as yf

# 1) Yahoo Finance uzerinden cekilip data.json'a yazilacak varliklar
YAHOO_ASSETS = {
    "xag":   {"yahoo": "SI=F",     "label": "XAG (Ons Gumus)", "currency": "$"},
    "brent": {"yahoo": "BZ=F",     "label": "BRENT Petrol",    "currency": "$"},
    "thyao": {"yahoo": "THYAO.IS", "label": "THYAO (BIST)",    "currency": "₺"},
    "asels": {"yahoo": "ASELS.IS", "label": "ASELS (BIST)",    "currency": "₺"},
    "tuprs": {"yahoo": "TUPRS.IS", "label": "TUPRS (BIST)",    "currency": "₺"},
    "kchol": {"yahoo": "KCHOL.IS", "label": "KCHOL (BIST)",    "currency": "₺"},
    "nvda":  {"yahoo": "NVDA",     "label": "NVDA (ABD)",      "currency": "$"},
    "aapl":  {"yahoo": "AAPL",     "label": "AAPL (ABD)",      "currency": "$"},
}

# 2) Telegram sinyal taramasi icin kripto ve altin listesi
CRYPTO_ALERT_ASSETS = {
    "inj":    {"binance": "INJUSDT",    "yahoo": "INJ-USD",    "label": "INJ/USDT",        "currency": "$"},
    "pendle": {"binance": "PENDLEUSDT", "yahoo": "PENDLE-USD", "label": "PENDLE/USDT",     "currency": "$"},
    "near":   {"binance": "NEARUSDT",   "yahoo": "NEAR-USD",   "label": "NEAR/USDT",       "currency": "$"},
    "night":  {"binance": "NIGHTUSDT",  "yahoo": None,         "label": "NIGHT/USDT",      "currency": "$"},
    "btc":    {"binance": "BTCUSDT",    "yahoo": "BTC-USD",    "label": "BTC/USDT",        "currency": "$"},
    "eth":    {"binance": "ETHUSDT",    "yahoo": "ETH-USD",    "label": "ETH/USDT",        "currency": "$"},
    "xau":    {"binance": "PAXGUSDT",   "yahoo": "GC=F",       "label": "XAU (Ons Altin)", "currency": "$"},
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


def load_existing_data():
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"updated_at": "", "assets": {}, "last_signals": {}}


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
# TEKNIK ANALIZ & SINYAL MOTORU (Arayuzle ayni mantik)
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

    buy_score, sell_score = 0, 0
    if rsi is not None:
        if rsi <= 35:
            buy_score += 2
        elif rsi >= 68:
            sell_score += 2

    if dist_sup <= 4.5:
        buy_score += 2
    elif dist_res <= 4.5:
        sell_score += 2

    if ema20 is not None and ema50 is not None and price > ema20 and ema20 > ema50:
        buy_score += 1

    signal = "neutral"
    if buy_score >= 3 and buy_score > sell_score:
        signal = "buy"
    elif sell_score >= 3 and sell_score > buy_score:
        signal = "sell"

    return {
        "signal": signal,
        "price": price,
        "rsi": rsi,
        "support": support,
        "resistance": resistance,
    }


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
    data = load_existing_data()
    data.setdefault("assets", {})
    prev_signals = data.get("last_signals", {})
    is_first_telegram_run = len(prev_signals) == 0
    new_signals = dict(prev_signals)
    alert_lines = []

    # 1) Yahoo Finance varliklarini guncelle ve analiz et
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

        # Sinyal kontrolu (4h yoksa 1d)
        candles_check = data["assets"][asset_id].get("4h") or data["assets"][asset_id].get("1d")
        res = evaluate_signal(candles_check)
        if res:
            sig = res["signal"]
            if sig in ("buy", "sell") and prev_signals.get(asset_id) != sig:
                icon = "🟢 <b>GÜVENLİ ALIM</b>" if sig == "buy" else "🔴 <b>SATIM BÖLGESİ</b>"
                alert_lines.append(
                    f"{icon} — <b>{meta['label']}</b>\n"
                    f"Fiyat: {fmt_price(res['price'], meta['currency'])} | RSI: {res['rsi']}\n"
                    f"Destek: {fmt_price(res['support'], meta['currency'])} · Direnç: {fmt_price(res['resistance'], meta['currency'])}"
                )
            new_signals[asset_id] = sig

    # 2) Kripto ve Altin sinyal kontrolu (4h)
    for asset_id, meta in CRYPTO_ALERT_ASSETS.items():
        print(f"Sinyal taramasi (Kripto/Altin): {meta['label']}")
        candles = None
        try:
            candles = fetch_binance_candles(meta["binance"], "4h", 100)
        except Exception as e:
            print(f"  - Binance hatasi ({meta['binance']}): {e}")
            if meta.get("yahoo"):
                try:
                    df = yf.Ticker(meta["yahoo"]).history(period="6mo", interval="1h", auto_adjust=False)
                    if df is not None and not df.empty:
                        df = df.resample("4h").agg({"Open": "first", "High": "max", "Low": "min", "Close": "last"}).dropna()
                        candles = df_to_candles(df, 100)
                except Exception:
                    pass

        res = evaluate_signal(candles)
        if res:
            sig = res["signal"]
            if sig in ("buy", "sell") and prev_signals.get(asset_id) != sig:
                icon = "🟢 <b>GÜVENLİ ALIM</b>" if sig == "buy" else "🔴 <b>SATIM BÖLGESİ</b>"
                alert_lines.append(
                    f"{icon} — <b>{meta['label']}</b>\n"
                    f"Fiyat: {fmt_price(res['price'], meta['currency'])} | RSI: {res['rsi']}\n"
                    f"Destek: {fmt_price(res['support'], meta['currency'])} · Direnç: {fmt_price(res['resistance'], meta['currency'])}"
                )
            new_signals[asset_id] = sig

    data["last_signals"] = new_signals
    data["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))

    # Telegram bildirimini gonder
    if alert_lines:
        header = "📊 <b>YENİ STRATEJİ SİNYALİ (4S)</b>\n\n"
        footer = "\n\n🔗 https://ampolir0s.github.io/SG9/"
        send_telegram(header + "\n\n".join(alert_lines) + footer)
    elif is_first_telegram_run:
        send_telegram(
            "🤖 <b>Piyasa Sinyal Botu Aktif!</b>\n\n"
            "Tüm kripto, emtia, BIST ve ABD varlıkları tarandı. Şu an yeni bir alım/satım bölgesi sinyali yok.\n"
            "İlk sinyal oluştuğunda anında buraya bildirim gelecek.\n\n"
            "🔗 https://ampolir0s.github.io/SG9/"
        )

    print(f"Tamamlandi! {DATA_FILE} guncellendi ({data['updated_at']}).")


if __name__ == "__main__":
    fetch_all()