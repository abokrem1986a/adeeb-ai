"""Adeeb Instinct Windows GUI & Browser Automation Helpers (Safe & Audited)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path


CAPTCHA_MARKERS = [
    "recaptcha",
    "hcaptcha",
    "turnstile",
    "verify you are human",
    "cf-challenge",
    "g-recaptcha",
    "are you a robot",
]


def handle_gui(payload: dict) -> dict:
    import pyautogui
    import pygetwindow as gw

    op = str(payload.get("op", "list_windows"))
    if op == "list_windows":
        titles = [w.title for w in gw.getAllWindows() if w.title and w.title.strip()]
        return {"ok": True, "windows": titles[:30]}

    if op == "focus":
        title = str(payload.get("windowTitle", "")).strip()
        wins = gw.getWindowsWithTitle(title)
        if not wins:
            return {"ok": False, "error": f"لم يتم العثور على نافذة بعنوان: {title}"}
        wins[0].activate()
        return {"ok": True, "focused": wins[0].title}

    if op == "screenshot":
        out = str(payload.get("screenshotPath", "screen.png"))
        Path(out).parent.mkdir(parents=True, exist_ok=True)
        img = pyautogui.screenshot()
        img.save(out)
        w, h = img.size
        return {"ok": True, "screenshot": out, "width": w, "height": h}

    if op == "click":
        x = int(payload.get("x", 0))
        y = int(payload.get("y", 0))
        clicks = int(payload.get("clicks", 1))
        button = str(payload.get("button", "left"))
        pyautogui.click(x=x, y=y, clicks=clicks, button=button)
        return {"ok": True, "clicked": [x, y], "clicks": clicks}

    if op == "scroll":
        clicks = int(payload.get("clicks", -3))
        pyautogui.scroll(clicks)
        return {"ok": True, "scrolled": clicks}

    if op == "type":
        if payload.get("windowTitle"):
            wins = gw.getWindowsWithTitle(str(payload["windowTitle"]))
            if wins:
                wins[0].activate()
                time.sleep(0.3)
        import pyperclip
        pyperclip.copy(str(payload.get("text", "")))
        pyautogui.hotkey("ctrl", "v")
        if payload.get("pressEnter"):
            time.sleep(0.1)
            pyautogui.press("enter")
        return {"ok": True, "typed": True}

    if op == "press":
        key = str(payload.get("key", "enter")).strip()
        if "+" in key:
            pyautogui.hotkey(*[k.strip() for k in key.split("+") if k.strip()])
        else:
            pyautogui.press(key)
        return {"ok": True, "pressed": key}

    return {"ok": False, "error": f"عملية GUI غير معروفة: {op}"}


def handle_web(payload: dict) -> dict:
    from selenium import webdriver
    from selenium.webdriver.common.by import By

    url = str(payload.get("url", "")).strip()
    if not url.startswith(("http://", "https://")):
        return {"ok": False, "error": "رابط غير صالح"}

    driver = None
    try:
        try:
            opts = webdriver.EdgeOptions()
            opts.add_argument("--start-maximized")
            driver = webdriver.Edge(options=opts)
        except Exception:
            opts = webdriver.ChromeOptions()
            opts.add_argument("--start-maximized")
            driver = webdriver.Chrome(options=opts)

        driver.set_page_load_timeout(30)
        driver.get(url)
        time.sleep(2)

        source_lower = (driver.page_source or "").lower()
        if any(m in source_lower for m in CAPTCHA_MARKERS):
            shot = payload.get("screenshotPath")
            if shot:
                Path(shot).parent.mkdir(parents=True, exist_ok=True)
                driver.save_screenshot(shot)
            return {
                "ok": False,
                "blocked": "CAPTCHA_DETECTED",
                "error": "تم رصد تحقق بشري/CAPTCHA في الصفحة — توقف الوكيل تلقائياً لكي تكمل التحقق بنفسك.",
                "title": driver.title,
                "url": driver.current_url,
                "screenshot": shot or "",
            }

        extracted = []
        for step in payload.get("steps") or []:
            act = str(step.get("action", ""))
            sel = str(step.get("selector", ""))
            val = str(step.get("value", ""))
            if act == "fill" and sel:
                el = driver.find_element(By.CSS_SELECTOR, sel)
                el.clear()
                el.send_keys(val)
            elif act == "click" and sel:
                driver.find_element(By.CSS_SELECTOR, sel).click()
                time.sleep(1.5)
            elif act == "extract":
                els = driver.find_elements(By.CSS_SELECTOR, sel) if sel else [driver.find_element(By.TAG_NAME, "body")]
                extracted.append("\n".join(e.text for e in els[:10])[:2000])

        shot = payload.get("screenshotPath")
        if shot:
            Path(shot).parent.mkdir(parents=True, exist_ok=True)
            driver.save_screenshot(shot)

        body_preview = driver.find_element(By.TAG_NAME, "body").text[:1500]
        return {
            "ok": True,
            "title": driver.title,
            "url": driver.current_url,
            "extracted": extracted,
            "preview": body_preview,
            "screenshot": shot or "",
        }
    finally:
        if driver is not None:
            try:
                driver.quit()
            except Exception:
                pass


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "missing args"}, ensure_ascii=False))
        sys.exit(1)
    mode = sys.argv[1]
    payload = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    if mode == "gui":
        res = handle_gui(payload)
    elif mode == "web":
        res = handle_web(payload)
    else:
        res = {"ok": False, "error": f"unknown mode {mode}"}
    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
