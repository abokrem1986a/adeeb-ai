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
    from playwright.sync_api import sync_playwright

    url = str(payload.get("url", "")).strip()
    if not url.startswith(("http://", "https://")):
        return {"ok": False, "error": "رابط غير صالح"}

    keep_session = bool(payload.get("keepSession", False))
    user_data_dir = str(payload.get("userDataDir", ""))
    headless = bool(payload.get("headless", False))
    shot = payload.get("screenshotPath")

    with sync_playwright() as p:
        browser = None
        context = None
        try:
            if keep_session and user_data_dir:
                Path(user_data_dir).mkdir(parents=True, exist_ok=True)
                context = p.chromium.launch_persistent_context(
                    user_data_dir=user_data_dir,
                    channel="chrome",
                    headless=headless,
                )
                page = context.pages[0] if context.pages else context.new_page()
            else:
                try:
                    browser = p.chromium.launch(channel="chrome", headless=headless)
                except Exception:
                    browser = p.chromium.launch(channel="msedge", headless=headless)
                context = browser.new_context()
                page = context.new_page()

            popups = []
            page.on("popup", lambda pop: popups.append(pop.url))
            page.set_default_timeout(25000)
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_timeout(1200)

            content_lower = (page.content() or "").lower()
            if any(m in content_lower for m in CAPTCHA_MARKERS):
                if shot:
                    Path(shot).parent.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=shot)
                return {
                    "ok": False,
                    "blocked": "CAPTCHA_DETECTED",
                    "error": "تم رصد تحقق بشري/CAPTCHA في الصفحة — توقف الوكيل تلقائياً لكي تكمل التحقق بنفسك.",
                    "title": page.title(),
                    "url": page.url,
                    "screenshot": shot or "",
                }

            extracted = []
            links = []
            for step in payload.get("steps") or []:
                act = str(step.get("action", "")).lower()
                sel = str(step.get("selector", ""))
                val = str(step.get("value", ""))
                if act == "goto" and val:
                    page.goto(val, wait_until="domcontentloaded")
                    page.wait_for_timeout(1000)
                elif act == "fill" and sel:
                    page.locator(sel).first.fill(val)
                elif act == "click" and sel:
                    page.locator(sel).first.click()
                    page.wait_for_timeout(1000)
                elif act == "click_text" and (val or sel):
                    target_txt = val or sel
                    page.get_by_text(target_txt, exact=False).first.click()
                    page.wait_for_timeout(1200)
                elif act == "press" and (val or sel):
                    key_name = val or sel
                    if sel and val:
                        page.locator(sel).first.press(val)
                    else:
                        page.keyboard.press(key_name)
                    page.wait_for_timeout(800)
                elif act == "scroll":
                    dy = int(val) if val.lstrip("-").isdigit() else 700
                    page.evaluate(f"window.scrollBy(0, {dy})")
                    page.wait_for_timeout(600)
                elif act == "wait":
                    ms = min(int(val) if val.isdigit() else 1500, 10000)
                    page.wait_for_timeout(ms)
                elif act == "select" and sel:
                    page.locator(sel).first.select_option(val)
                elif act == "extract_links":
                    found_links = page.evaluate(
                        "() => Array.from(document.querySelectorAll('a[href]')).slice(0, 20).map(a => ({text: (a.innerText||'').trim().slice(0,80), href: a.href})).filter(x => x.text || x.href)"
                    )
                    links.extend(found_links[:15])
                elif act == "extract":
                    if sel:
                        texts = page.locator(sel).all_inner_texts()
                        extracted.append("\n".join(texts[:15])[:2000])
                    else:
                        extracted.append(page.inner_text("body")[:2000])

            if shot:
                Path(shot).parent.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=shot)

            preview = ""
            try:
                preview = page.inner_text("body")[:1500]
            except Exception:
                pass

            return {
                "ok": True,
                "engine": "playwright",
                "title": page.title(),
                "url": page.url,
                "popups": popups,
                "extracted": extracted,
                "links": links,
                "preview": preview,
                "screenshot": shot or "",
            }
        finally:
            try:
                if context is not None:
                    context.close()
                if browser is not None:
                    browser.close()
            except Exception:
                pass


def handle_uia(payload: dict) -> dict:
    """Windows UI Automation via .NET System.Windows.Automation."""
    import os
    import subprocess

    op = str(payload.get("op", "inspect"))
    win_title = str(payload.get("windowTitle", "")).strip()
    ctrl_name = str(payload.get("controlName", "")).strip()
    text_val = str(payload.get("text", ""))

    ps_script = r"""
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    $op = $env:ADEEB_UIA_OP
    $winTitle = $env:ADEEB_UIA_WIN
    $ctrlName = $env:ADEEB_UIA_CTRL
    $textVal = $env:ADEEB_UIA_TEXT

    $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    $targetWin = $null
    $winList = @()
    foreach ($w in $wins) {
      $n = $w.Current.Name
      if ($n) { $winList += $n }
      if ($winTitle -and $n -and ($n.ToLower().Contains($winTitle.ToLower()))) {
        $targetWin = $w
        break
      }
    }
    if ($op -eq 'list_windows') {
      @{ ok=$true; windows=@($winList | Select-Object -First 25) } | ConvertTo-Json -Compress
      exit 0
    }
    if (-not $targetWin) {
      @{ ok=$false; error="لم يتم العثور على نافذة: $winTitle" } | ConvertTo-Json -Compress
      exit 1
    }
    $allCtrls = $targetWin.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    if ($op -eq 'inspect') {
      $items = @()
      foreach ($c in $allCtrls) {
        if ($items.Count -ge 40) { break }
        $cn = $c.Current.Name
        if ($cn) { $items += @{ name=$cn; type=$c.Current.ControlType.ProgrammaticName; id=$c.Current.AutomationId } }
      }
      @{ ok=$true; window=$targetWin.Current.Name; controls=$items } | ConvertTo-Json -Depth 4 -Compress
      exit 0
    }
    $matched = $null
    foreach ($c in $allCtrls) {
      if ($c.Current.Name -and $c.Current.Name.ToLower().Contains($ctrlName.ToLower())) { $matched = $c; break }
      if ($c.Current.AutomationId -and $c.Current.AutomationId.ToLower() -eq $ctrlName.ToLower()) { $matched = $c; break }
    }
    if (-not $matched) {
      @{ ok=$false; error="لم يتم العثور على العنصر: $ctrlName" } | ConvertTo-Json -Compress
      exit 1
    }
    if ($op -eq 'click') {
      $p = $null
      if ($matched.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) {
        $p.Invoke()
        @{ ok=$true; clicked=$matched.Current.Name } | ConvertTo-Json -Compress
        exit 0
      }
      @{ ok=$false; error="العنصر لا يدعم InvokePattern" } | ConvertTo-Json -Compress
      exit 1
    }
    if ($op -eq 'set_text') {
      $vp = $null
      if ($matched.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
        $vp.SetValue($textVal)
        @{ ok=$true; set=$matched.Current.Name } | ConvertTo-Json -Compress
        exit 0
      }
      @{ ok=$false; error="العنصر لا يدعم ValuePattern" } | ConvertTo-Json -Compress
      exit 1
    }
    @{ ok=$false; error="عملية UIA غير معروفة" } | ConvertTo-Json -Compress
    exit 1
    """
    env = os.environ.copy()
    env["ADEEB_UIA_OP"] = op
    env["ADEEB_UIA_WIN"] = win_title
    env["ADEEB_UIA_CTRL"] = ctrl_name
    env["ADEEB_UIA_TEXT"] = text_val
    proc = subprocess.run(
        ["powershell.exe", "-NoProfile", "-Command", ps_script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
        timeout=20,
    )
    out = (proc.stdout or "").strip()
    try:
        return json.loads(out)
    except Exception:
        return {"ok": False, "error": proc.stderr or out or "UIA failed"}


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "missing args"}, ensure_ascii=False))
        sys.exit(1)
    mode = sys.argv[1]
    payload = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8-sig"))
    if mode == "gui":
        res = handle_gui(payload)
    elif mode == "web":
        res = handle_web(payload)
    elif mode == "uia":
        res = handle_uia(payload)
    else:
        res = {"ok": False, "error": f"unknown mode {mode}"}
    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
