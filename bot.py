import json
import os
from datetime import datetime, timezone
import pandas as pd
import yfinance as yf

# Yahoo Finance uzerinden cekilecek varliklar (index.html id'leri ile birebir ayni)
ASSETS = {
    "xag":   "SI=F",      # Ons Gumus (USD)
    "brent": "BZ=F",      # Brent Petrol (USD)
    "thyao": "THYAO.IS",  # Turk Hava Yollari (TRY)
    "asels": "ASELS.IS",  # ASELSAN (TRY)
    "tuprs": "TUPRS.IS",  # Tupras (TRY)
    "kchol": "KCHOL.IS",  # Koc Holding (TRY)
    "nvda":  "NVDA",      # NVIDIA (USD)
    "aapl":  "AAPL",      # Apple (USD)
}

# Zaman dilimi ayarlari: (yfinance_period, yfinance_interval, resample_4h, max_mum)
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
    """Hafta sonu gibi borsa kapaliyken eski mumlarin silinmemesi icin mevcut veriyi korur."""
    if os.path.exists(DATA_FILE):
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"updated_at": "", "assets": {}}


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
        # Veri tutarliligi kontrolu
        h = max(h, o, c)
        l = min(l, o, c)
        candles_by_time[t] = {"time": t, "open": o, "high": h, "low": l, "close": c}

    return [candles_by_time[k] for k in sorted(candles_by_time.keys())]


def fetch_all():
    data = load_existing_data()
    if "assets" not in data:
        data["assets"] = {}

    for asset_id, symbol in ASSETS.items():
        print(f"Taranıyor: {asset_id.upper()} ({symbol})")
        if asset_id not in data["assets"]:
            data["assets"][asset_id] = {}

        ticker = yf.Ticker(symbol)

        for tf, (period, interval, resample_4h, limit) in TIMEFRAMES.items():
            try:
                df = ticker.history(period=period, interval=interval, auto_adjust=False)
                if df is None or df.empty:
                    print(f"  - {tf}: bos veri, eski veri korunuyor.")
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
                    print(f"  - {tf}: {len(candles)} mum guncellendi (Son: {candles[-1]['close']})")
            except Exception as e:
                print(f"  - {tf} hatasi: {e}")

    data["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    with open(DATA_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, separators=(",", ":"))

    print(f"Tamamlandi! {DATA_FILE} guncellendi ({data['updated_at']}).")


if __name__ == "__main__":
    fetch_all()