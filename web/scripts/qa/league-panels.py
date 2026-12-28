"""Run against a local Vite dev server with Python Playwright and Chrome installed.

python scripts/qa/league-panels.py 5188
"""

import re
import sys
from urllib.request import urlopen

from playwright.sync_api import sync_playwright


# The isolated page replaces the React entry only inside its own browser context.
# Use Vite's own dependency URLs so the panels and the fixture share one React.
port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
base = f"http://127.0.0.1:{port}/"
with urlopen(base + "src/main.tsx", timeout=10) as source:
    entry = source.read().decode()


def dependency(name):
    return re.search(r'"(/node_modules/\.vite/deps/' + name + r'\.js[^"]*)"', entry).group(1)


fixture = """
import React from 'REACT_DEP';
import Client from 'CLIENT_DEP';
import '/src/ui/styles/tokens.css';
import '/src/ui/styles/base.css';
import '/src/ui/styles/components.css';
import {TrainerPanel} from '/src/world/ui/TrainerPanel.tsx';
import {PartnerCenterModal} from '/src/world/ui/PartnerCenterModal.tsx';
import {writeSaveRecord, appSave} from '/src/app/appSave.ts';
import {refreshGameState, getGameSnapshot} from '/src/app/gameState.ts';
appSave.schedule = () => {};
appSave.flush = async () => {};
writeSaveRecord('game', {xp:6000, companions:{foundation:3,echo:3,moss:3,kite:3,tide:3,swift:3}});
refreshGameState();
const App = location.search.includes('trainer') ? TrainerPanel : PartnerCenterModal;
window.calls = [];
const root = Client.createRoot(document.querySelector('#root'));
window.tearDown = () => root.unmount();
root.render(React.createElement(App, {
  onClose: window.tearDown,
  onPartnerChange: (id, action) => window.calls.push([id, action]),
  game: getGameSnapshot(),
  onBeat: (beat, impact, finish) => {
    setTimeout(() => { impact(); setTimeout(finish, 40); }, 40);
  }
}));
""".replace("REACT_DEP", dependency("react")).replace("CLIENT_DEP", dependency("react-dom_client"))


def check(page, mode):
    page.set_viewport_size({"width": 1280, "height": 720})
    page.goto(base + "?" + mode)
    if mode == "trainer":
        page.locator(".trn-card button").first.click()
    else:
        page.locator(f"[data-page={mode}]").click()
        if mode == "gym":
            page.locator(".gym-card button:enabled").first.click()
            page.locator(".gym-intro__start").click()
        else:
            page.get_by_text("开始匹配", exact=True).click()
            page.get_by_text("进入对战", exact=True).click()

    key = page.locator(".challenge-fusion")
    key.wait_for()
    page.wait_for_function("window.calls.length > 0")
    assert page.evaluate("window.calls") == [["foundation", "cheer"]]
    cue = key.locator(".fusion-crest[data-partner-id=foundation]")
    cue.locator(".partner-cue__hand").wait_for()
    cue.locator(".partner-cue__paw").wait_for()
    assert cue.get_attribute("data-partner-action") == "cheer"
    assert "共鸣技" in key.inner_text() and "合体" not in key.inner_text()
    assert key.is_disabled()
    for turn in range(1, 4):
        page.locator("[data-skill=shelter]").click()
        page.wait_for_function("turn => window.calls.length === turn + 1", arg=turn)
        assert page.evaluate("window.calls.at(-1)") == ["foundation", "guard"]
        assert cue.get_attribute("data-partner-action") == "guard"
    page.wait_for_function("document.querySelector('.challenge-fusion:enabled') !== null")
    for width, height in [(1280, 720), (844, 390), (390, 844), (568, 320)]:
        page.set_viewport_size({"width": width, "height": height})
        key.scroll_into_view_if_needed()
        visible = key.evaluate("""e => {
          const r = e.getBoundingClientRect();
          return e.scrollWidth <= e.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth + 1 &&
            r.top >= 0 && r.bottom <= innerHeight + 1 &&
            [.18,.5,.82].every(x => e.contains(document.elementFromPoint(r.left+x*r.width, r.top+.5*r.height)));
        }""")
        assert visible, (mode, width, height)
    key.press("Enter")
    page.wait_for_function("window.calls.some(([id, action]) => id === 'foundation' && action === 'highFive')")
    page.wait_for_function("""() => !document.querySelector('.challenge-fusion') ||
        (document.querySelector('.challenge-fusion:disabled') &&
         document.activeElement.matches('button[data-skill=pulse]:enabled'))""")

    # Unmount mid-battle, go back to the partner center, or play to settlement.
    if mode == "trainer":
        page.evaluate("tearDown()")
    elif mode == "gym":
        page.keyboard.press("Escape")
        page.locator("[data-page=gym]").wait_for()
    else:
        for _ in range(80):
            if not key.count():
                break
            page.locator("[data-skill=pulse]").click()
        page.locator(".prk-panel summary").wait_for()
    page.wait_for_function("window.calls.at(-1)?.[0] === null")
    calls = page.evaluate("window.calls")
    # Repeated casts by the same creature should produce exactly one response
    # per turn. A remount or a stale callback must never double-release it.
    assert calls[:5] == [["foundation", "cheer"]] + [["foundation", "guard"]] * 3 + [["foundation", "highFive"]]
    assert sum(partner is None for partner, _ in calls) == 1
    assert calls[-1][1] in ("highFive", "cheer")
    if mode != "pvp":
        assert len(calls) == 6
    print("PASS", mode, "cast, keyboard focus, four viewport sizes, transitions", calls)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--mute-audio"])
    try:
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(10000)
        page.route("**/src/main.tsx*", lambda route: route.fulfill(content_type="application/javascript", body=fixture))
        for mode in ("trainer", "gym", "pvp"):
            check(page, mode)
        assert not errors, errors
    finally:
        browser.close()
