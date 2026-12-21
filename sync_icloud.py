# -*- coding: utf-8 -*-
"""iCloud 공개 캘린더(.ics)를 읽어 PIN 기반 SHA-256 XOR 암호화 JSON으로 저장하는 동기화 스크립트."""
import base64
import datetime
import hashlib
import json
import os
import re
import urllib.request

DEFAULT_ICS_URL = (
    "https://p180-caldav.icloud.com/published/2/"
    "MTY2MTk1OTg3OTYxNjYxOW6hHVMJTXjbftKpCpP5nhSq6rITIMkQqwapJoz5unYB"
)
KST = datetime.timezone(datetime.timedelta(hours=9))


def unescape_ics_text(val: str) -> str:
    """ICS 문자열 이스케이프를 복원한다."""
    return (
        val.replace("\\n", "\n")
        .replace("\\N", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
        .strip()
    )


def parse_ics_dt(raw_val: str):
    """DTSTART/DTEND 값을 KST 기준 (datetime, all_day)로 변환한다."""
    v = raw_val.strip()
    if re.fullmatch(r"\d{8}", v):
        dt = datetime.datetime.strptime(v, "%Y%m%d").replace(tzinfo=KST)
        return dt, True
    if re.fullmatch(r"\d{8}T\d{6}Z", v):
        dt_utc = datetime.datetime.strptime(v, "%Y%m%dT%H%M%SZ").replace(
            tzinfo=datetime.timezone.utc
        )
        return dt_utc.astimezone(KST), False
    m = re.match(r"^(\d{8}T\d{6})", v)
    if m:
        dt = datetime.datetime.strptime(m.group(1), "%Y%m%dT%H%M%S").replace(tzinfo=KST)
        return dt, False
    return None, False


def fetch_and_parse_events(ics_url: str, min_date: datetime.date, max_date: datetime.date):
    """iCloud ICS를 내려받아 지정 기간 내 VEVENT 목록을 파싱한다."""
    url = ics_url.replace("webcal://", "https://", 1)
    req = urllib.request.Request(url, headers={"User-Agent": "AmiBeautyCRM/2.1"})
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw = resp.read().decode("utf-8", errors="replace")

    unfolded = re.sub(r"\r?\n[ \t]", "", raw)
    lines = unfolded.splitlines()

    events = []
    cur = None
    for line in lines:
        if line == "BEGIN:VEVENT":
            cur = {}
        elif line == "END:VEVENT":
            if cur and "DTSTART" in cur and "SUMMARY" in cur:
                dt_start, all_day = parse_ics_dt(cur["DTSTART"])
                if dt_start and min_date <= dt_start.date() <= max_date:
                    dt_end, _ = parse_ics_dt(cur.get("DTEND", "")) if "DTEND" in cur else (None, all_day)
                    if dt_end and not all_day:
                        dur_min = max(30, int((dt_end - dt_start).total_seconds() // 60))
                        end_time = dt_end.strftime("%H:%M")
                    elif all_day:
                        dur_min = 1440
                        end_time = "23:59"
                    else:
                        dur_min = 60
                        end_time = (dt_start + datetime.timedelta(hours=1)).strftime("%H:%M")

                    events.append(
                        {
                            "id": cur.get("UID", f"ev-{len(events)}"),
                            "date": dt_start.strftime("%Y-%m-%d"),
                            "startTime": "00:00" if all_day else dt_start.strftime("%H:%M"),
                            "endTime": end_time,
                            "hour": 0 if all_day else dt_start.hour,
                            "minute": 0 if all_day else dt_start.minute,
                            "durationMin": dur_min,
                            "allDay": all_day,
                            "title": unescape_ics_text(cur["SUMMARY"]),
                            "desc": unescape_ics_text(cur.get("DESCRIPTION", "")),
                            "source": "icloud",
                        }
                    )
            cur = None
        elif cur is not None and ":" in line:
            key_part, val = line.split(":", 1)
            key_name = key_part.split(";", 1)[0].strip().upper()
            if key_name in ("DTSTART", "DTEND", "SUMMARY", "DESCRIPTION", "UID"):
                cur[key_name] = val

    events.sort(key=lambda e: (e["date"], e["startTime"], e["title"]))
    return events


def xor_encrypt_sha256(plain_bytes: bytes, pin: str) -> str:
    """PIN 기반 SHA-256 카운터 키스트림으로 XOR 암호화 후 Base64 반환."""
    key_blocks = []
    needed = len(plain_bytes)
    idx = 0
    while idx * 32 < needed:
        digest = hashlib.sha256(f"{pin}:{idx}".encode("utf-8")).digest()
        key_blocks.append(digest)
        idx += 1
    keystream = b"".join(key_blocks)[:needed]
    cipher_bytes = bytes(a ^ b for a, b in zip(plain_bytes, keystream))
    return base64.b64encode(cipher_bytes).decode("ascii")


def main():
    ics_url = os.environ.get("ICLOUD_ICS_URL", "").strip() or DEFAULT_ICS_URL
    pin = os.environ.get("CRM_PIN", "").strip() or "7972"

    now_kst = datetime.datetime.now(KST)
    today = now_kst.date()
    min_date = today - datetime.timedelta(days=90)
    max_date = today + datetime.timedelta(days=180)

    events = fetch_and_parse_events(ics_url, min_date, max_date)
    plain = json.dumps(events, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    payload = xor_encrypt_sha256(plain, pin)

    out_obj = {
        "updatedAt": now_kst.strftime("%Y-%m-%d %H:%M:%S KST"),
        "count": len(events),
        "cipher": "sha256-xor-v1",
        "payload": payload,
    }

    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icloud-events.enc.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out_obj, f, ensure_ascii=False, indent=2)

    print(f"동기화 완료: {len(events)}건 -> {out_path}")


if __name__ == "__main__":
    main()
