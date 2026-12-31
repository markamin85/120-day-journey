"""Offline integration tests. All network requests are intercepted.
Run with Python Playwright and FFmpeg installed. Set WEBKIT=1 to test WebKit.
Fixtures, encrypted backups and browser profiles are temporary.
"""

from playwright.sync_api import sync_playwright, expect
from pathlib import Path
from datetime import datetime
import os, json, sys

from tempfile import TemporaryDirectory
import subprocess

workspace = TemporaryDirectory()
path = Path(workspace.name)
fixtures = path / "fixtures"
fixtures.mkdir()
repo = Path(__file__).resolve().parents[1]
suite = sys.argv[1] if len(sys.argv) > 1 else "all"
suites = [
    "shared",
    "nights",
    "libraryflow",
    "files",
    "quota",
    "extra",
    "phone",
    "direct",
]
if suite == "all":
    for name in suites:
        subprocess.run(
            [sys.executable, str(Path(__file__).resolve()), name], check=True
        )
    sys.exit()
if suite not in suites:
    raise ValueError("Choose a browser suite")
if suite in ["files", "quota", "extra"]:

    def media(*args):
        subprocess.run(
            ["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "lavfi", *args],
            cwd=fixtures,
            check=True,
        )

    for seconds in [360, 361]:
        media(
            "-i",
            f"color=c=teal:s=128x96:r=2:d={seconds}",
            "-an",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            f"boundary-{seconds}.mp4",
        )
    media("-i", "anullsrc=r=44100:cl=mono", "-t", "2", "-c:a", "aac", "blank.m4a")
    media("-i", "color=c=teal:s=128x96", "-frames:v", "1", "sample.png")
    (fixtures / "unsupported.mp4").write_text("invalid")
days = [
    dict(
        date=f"2001-01-{i:02}",
        status="slip" if i in [2, 3] else "sober",
        count=2 if i == 2 else None if i == 3 else 0,
    )
    for i in range(1, 32)
    if i != 19
]
calendar = dict(
    version=1,
    calendarTimeZone="America/New_York",
    days=days,
    reminders=[dict(id="sample-01", text="Sample <b>text</b> & line two.")],
)
(fixtures / "fictional.json").write_text(json.dumps(calendar))

p = sync_playwright().start()
engine = p.webkit if os.getenv("WEBKIT") else p.chromium
browser = engine.launch(executable_path=os.getenv("BROWSER_EXECUTABLE"))
base = "https://dashboard.test/120-day-journey/"
cloud_stub = """
export const initializeApp=()=>({}), getFirestore=()=>({}), doc=(...args)=>args,
 serverTimestamp=()=>null, collection=(...args)=>args, query=(...args)=>args, orderBy=()=>{}, documentId=()=>{}, startAt=()=>{}, endBefore=()=>{}, runTransaction=async()=>{},
 getDoc=async()=>({exists:()=>true,data:()=>window.legacy}),
 setDoc=async(ref,data,options)=>{window.saves.push({data,options});},
 onSnapshot=(ref,cb)=>{queueMicrotask(()=>cb({exists:()=>true,data:()=>({startDate:'2001-01-01'}),metadata:{fromCache:false},forEach:()=>{}}));return ()=>{};},
 getAuth=()=>({currentUser:{uid:'fictional',displayName:'Alex Example',email:'demo@example.invalid'}}), GoogleAuthProvider=class {}, signInWithPopup=async()=>{},
 onAuthStateChanged=(auth,cb)=>queueMicrotask(()=>cb(auth.currentUser));
"""
ctx = browser.new_context(
    viewport={"width": 390, "height": 844},
    device_scale_factor=2,
    has_touch=True,
    is_mobile=True,
    timezone_id="America/New_York",
    accept_downloads=True,
)
ctx.add_init_script(
    """window.legacy={checklist:{morningPrayer:true,screensCar:false}};window.saves=[];"""
)
unexpected = []
errors = []
calls = []


def route(r):
    url = r.request.url
    if url.startswith(("blob:null/", "blob:https://dashboard.test/")):
        r.continue_()
        return
    calls.append((url, r.request.method))
    if url.startswith(base):
        dst = repo / (url[len(base) :].split("?")[0] or "index.html")
        if dst.is_file():
            r.fulfill(
                path=dst,
                headers={
                    "Cache-Control": "no-store",
                    "Access-Control-Allow-Origin": "*",
                },
            )
            return
    elif url.startswith("https://www.gstatic.com/firebasejs/"):
        r.fulfill(
            body=cloud_stub,
            content_type="text/javascript",
            headers={"Access-Control-Allow-Origin": "*"},
        )
        return
    elif url.startswith("https://cdn.jsdelivr.net/npm/chart.js"):
        r.fulfill(
            body="window.Chart=class {constructor(el,config){this.data=config.data;}update(){}};",
            content_type="text/javascript",
        )
        return
    unexpected.append(url)
    r.abort()


ctx.route("**/*", route)
page = ctx.new_page()
page.set_default_timeout(16000)
page.on("pageerror", lambda error: errors.append(error.message))


def clock(iso):
    page.clock.set_fixed_time(datetime.fromisoformat(iso))


clock("2001-01-31T22:30:00-05:00")
page.goto(base)
f = page.frame_locator("#privateTools iframe")


def b(t):
    if t == "Take a breath":
        return page.get_by_role("button", name=t, exact=True)
    return f.get_by_role("button", name=t, exact=True)


def t(s):
    return f.get_by_text(s, exact=True)


def hit(s):
    b(s).click()


def fld(s):
    return f.get_by_label(s, exact=True)


def body():
    return f.locator("body").inner_text()


def wait(t):
    expect(b(t)).to_be_visible(timeout=13000)
    if t == "Take a breath":
        expect(page.locator("html")).not_to_have_class("private-open")


def fillpass(name="Passphrase"):
    fld(name).fill("an example only 123")


def setup():
    hit("Set up private tools")
    fillpass()
    fillpass("Repeat passphrase")
    hit("Create private storage")
    wait("Lock private tools")


def unlock():
    wait("Unlock private tools")
    hit("Unlock private tools")
    fillpass()
    hit("Unlock")


def back():
    hit("Back")


def close():
    hit("Close")
    wait("Take a breath")


yes = "Yes"
no = "No"


def loadcalendar(file="fictional.json"):
    hit("My Calendar")
    hit("Import JSON")
    fld("Choose JSON").set_input_files(fixtures / file)


def finish():
    assert not errors, errors
    assert not unexpected, unexpected
    browser.close()
    p.stop()


def stats(nums):
    expect(f.locator(".metric b")).to_have_text([str(i) for i in nums])


def todaycheck():
    expect(page.locator("#morningPrayer")).to_be_checked()


def day(date):
    f.locator('[aria-label^="' + date + ',"]').click()


def valid():
    assert not unexpected, unexpected
    assert not errors, errors
    assert not page.evaluate("window.saves.length"), "unexpected saves"


def stored():
    return page.evaluate(
        """async()=>{const db=await new Promise(r=>{const req=indexedDB.open("journey-private-v1-fictional");req.onsuccess=()=>r(req.result)});
      let t=db.transaction("vault").objectStore("vault");
      let req=t.getAll();let all=await new Promise(r=>{req.onsuccess=()=>r(req.result)});
      db.close();return Promise.all(all.map(async x=>[x.rev||null,(await new Blob([x.body||x]).text()).includes("Sample")]))}"""
    )


def phone():
    # Exercise real touch input through the short toolbar and the expanded frame.
    wait("Set up private tools")
    for label in [
        "Take a breath",
        "My Calendar",
        "Import",
        "Library",
        "Nights",
        "Privacy",
    ]:
        b(label).tap()
        expect(fld("Passphrase")).to_be_visible()
        expect(page.locator("html")).to_have_class("private-open")
        bounds = page.locator("#privateTools iframe").bounding_box()
        assert bounds["width"] >= 389 and bounds["height"] >= 843, bounds
        b("Close").tap()
        wait("Take a breath")
    setup()
    loadcalendar()
    hit("Confirm import")
    stats([28, 12, 15, 0])
    close()
    before = stored()
    print("PASS mobile toolbar and red button touch targets")

    # A slow storage open used to leave the entire interface silently waiting.
    page.add_init_script(
        """if (window === window.top && !sessionStorage.getItem('tested')) {
        sessionStorage.setItem('tested','yes');
        const real = window.indexedDB;
        Object.defineProperty(window, 'indexedDB', {configurable:true, value:{open(){return {}}}});
        window.resumeStorage=()=>{Object.defineProperty(window,'indexedDB',{value:real})};
    }"""
    )
    page.reload()
    wait("Open private tools")
    b("My Calendar").tap()
    expect(t("Opening private storage…")).to_be_visible()
    b("Close").tap()
    wait("Take a breath")
    b("Take a breath").tap()
    expect(b("Yes")).to_be_visible()
    expect(b("No")).to_be_visible()
    wait("Retry storage")
    page.evaluate("window.resumeStorage()")
    b("Retry storage").tap()
    fillpass()
    b("Unlock").tap()
    stats([28, 12, 15, 0])
    close()
    assert before == stored()
    valid()
    print("PASS storage stall, early exit, retry and unchanged encrypted calendar")

    # No Google sign-in module. Never read a vault before the account is known.
    google = "https://www.gstatic.com/firebasejs/**"
    page.route(google, lambda route: route.abort())
    page.reload()
    wait("My Calendar")
    b("My Calendar").tap()
    wait("Reload dashboard")
    b("Back to dashboard").tap()
    wait("Take a breath")
    b("Take a breath").tap()
    b("No").tap()
    expect(t("Stand up.")).to_be_visible()
    b("Yes").tap()
    expect(t("Lock your phone now.")).to_be_visible()
    close()
    assert before == stored()
    page.unroute(google)
    print("PASS blocked sign-in scripts leave red button and toolbar responsive")

    # An unavailable embedded asset should enable same-tab navigation.
    missing = "**/pause/calendar.js*"
    page.route(missing, lambda route: route.abort())
    page.reload()
    expect(page.locator("#directTools")).to_be_visible(timeout=8000)
    page.unroute(missing)
    page.locator("#directTools [data-target=calendar]").tap()
    page.wait_for_url(base + "tools.html*")
    expect(page.get_by_label("Passphrase", exact=True)).to_be_visible()
    assert before == stored()
    valid()
    print("PASS partial panel load, same-tab calendar and preserved data")


def direct():
    def tap(label):
        page.get_by_role("button", name=label, exact=True).tap()

    def unlock_page():
        page.wait_for_url(base + "tools.html*")
        page.get_by_label("Passphrase", exact=True).fill("an example only 123")
        tap("Unlock")
        assert (
            page.evaluate("sessionStorage.getItem('journey-tools-launch-v1')") is None
        )
        assert page.locator("iframe").count() == 0

    setup()
    loadcalendar()
    hit("Confirm import")
    stats([28, 12, 15, 0])
    close()
    before = stored()

    # Reproduce the original silent failure. No frame and no message port.
    blocked = "**/pause/index.html*"
    page.route(blocked, lambda r: r.abort())
    page.reload()
    row = page.locator("#directTools")
    expect(row).to_be_visible(timeout=8000)
    for w, h in [(320, 568), (390, 844)]:
        page.set_viewport_size({"width": w, "height": h})
        assert row.evaluate("e=>e.scrollWidth<=e.clientWidth")
    start = len(calls)
    tap("My Calendar")
    unlock_page()
    expect(page.locator(".metric b")).to_have_text(["28", "12", "15", "0"])
    assert before == stored()
    assert all(
        url.startswith(base) and method == "GET" for url, method in calls[start:]
    )
    assert not any("fictional" in url for url, _ in calls)
    page.locator('[aria-label^="2001-01-19,"]').tap()
    tap("Save as sober")
    expect(page.locator(".metric b")).to_have_text(["29", "28", "28", "0"])
    tap("Close")
    tap("Back to dashboard")
    expect(row).to_be_visible()
    print(
        "PASS blocked frame, same encrypted calendar, no external requests and no credit for viewing"
    )

    tap("Take a breath")
    unlock_page()
    expect(page.get_by_text("Alex, take control.", exact=True)).to_be_visible()
    expect(page.locator(".metric b")).to_have_text(["29", "28", "28", "0"])
    tap("Expand calendar")
    tap("Return to Take a breath")
    tap("No")
    tap("Skip")
    tap("Yes")
    expect(page.get_by_text("Lock your phone now.", exact=True)).to_be_visible()
    tap("Close")
    expect(page.locator("#planCheck")).to_be_checked()
    tap("Nights")
    expect(page.get_by_text("2001-01-31 · pending", exact=True)).to_be_visible()
    tap("Close")
    for action in ["Library", "Import", "Privacy"]:
        tap(action)
        expect(page.locator("#view")).to_be_visible()
        if action == "Import":
            tap("Back")
        tap("Close")
    tap("Back to dashboard")
    expect(row).to_be_visible()
    page.unroute(blocked)
    page.goto(base)
    unlock()
    wait("Lock private tools")
    expect(page.locator("#screensCar")).to_be_checked()
    hit("My Calendar")
    stats([29, 28, 28, 0])
    close()
    print("PASS full-page choices, navigation, pending plan and edits shared both ways")

    # Direct navigation without a fresh launch must not select a store.
    page.goto(base + "tools.html")
    expect(page.locator("#opening p")).to_contain_text("Return to the dashboard")
    expect(page.get_by_label("Passphrase", exact=True)).to_have_count(0)
    assert "2001-01" not in page.locator("body").inner_text()
    valid()
    print("PASS consumed launch cannot be replayed")


def shared():
    todaycheck()
    setup()
    before = stored()
    hit("My Calendar")
    stats([0, 0, 0, 0])
    close()
    assert before == stored()
    hit("Take a breath")
    hit(no)
    expect(t("Stand up.")).to_be_visible()
    hit(no)
    expect(t("Call someone you trust.")).to_be_visible()
    close()
    loadcalendar()
    hit("Confirm import")
    stats([28, 12, 15, 0])
    assert "at least 3 falls" in body()
    day("2001-01-19")
    hit("Save as sober")
    stats([29, 28, 28, 0])
    close()
    hit("Take a breath")
    stats([29, 28, 28, 0])
    hit("Expand calendar")
    stats([29, 28, 28, 0])
    day("2001-01-19")
    hit("Clear date")
    hit("Confirm removal")
    stats([28, 12, 15, 0])
    hit("Return to Take a breath")
    stats([28, 12, 15, 0])
    close()
    valid()
    page.reload()
    unlock()
    wait("Lock private tools")
    hit("Take a breath")
    stats([28, 12, 15, 0])
    close()
    before = stored()
    assert all(not v for _, v in before)
    loadcalendar()
    expect(t("Nothing to change.")).to_be_visible()
    back()
    close()
    assert before == stored()
    raw = json.loads((fixtures / "fictional.json").read_text())
    raw["days"][0].update(status="slip", count=3)
    raw["reminders"][0]["text"] = "Replaced text"
    (fixtures / "conflict.json").write_text(json.dumps(raw))
    loadcalendar("conflict.json")
    expect(f.locator(".review")).to_contain_text("2 conflicts")
    hit("Confirm import")
    stats([28, 12, 15, 0])
    close()
    assert before == stored()
    loadcalendar("conflict.json")
    fld("Replace 2001-01-01").check()
    hit("Confirm import")
    stats([27, 12, 15, 0])
    close()
    hit("Take a breath")
    hit(no)
    hit("Skip")
    expect(f.locator(".reading")).to_contain_text("<b>text</b>")
    assert not f.locator(".reading b").count()
    hit("Calendar")
    hit("Return to Take a breath")
    expect(f.locator(".reading")).to_contain_text("<b>text</b>")
    hit(no)
    expect(t("Stand up.")).to_be_visible()
    close()
    valid()
    print(
        "PASS shared views, reload, edits, unknown, empty, support, repeat, conflicts, skip + inert text"
    )


def nights():
    setup()
    todaycheck()
    hit("Take a breath")
    clock("2001-02-01T01:00:00-05:00")
    hit(yes)
    expect(t("Lock your phone now.")).to_be_visible()
    close()
    expect(page.locator("#screensCar")).to_be_checked()
    hit("Take a breath")
    hit(yes)
    close()
    hit("Nights")
    expect(t("0 points")).to_be_visible()
    expect(b("2001-01-31 · pending")).to_have_count(1)
    close()
    page.reload()
    unlock()
    wait("Take a breath")
    hit("My Calendar")
    stats([0, 0, 0, 0])
    close()
    clock("2001-02-01T08:00:00-05:00")
    page.reload()
    unlock()
    wait("Later")
    hit("Later")
    wait("Take a breath")
    page.reload()
    unlock()
    wait("Take a breath")
    hit("Nights")
    hit("2001-01-31 · unknown")
    fld("Stayed out of bed").select_option("yes")
    hit("Save night")
    expect(t("1 point")).to_be_visible()
    hit("2001-01-31 · yes")
    fld("Stayed out of bed").select_option("no")
    hit("Save night")
    expect(t("0 points")).to_be_visible()
    hit("2001-01-31 · no")
    fld("Night beginning").fill("2001-01-30")
    fld("Stayed out of bed").select_option("yes")
    hit("Save night")
    wait("2001-01-30 · yes")
    close()
    hit("My Calendar")
    stats([0, 0, 0, 1])
    close()
    expect(page.locator("#screensCar")).not_to_be_checked()
    page.locator("#screensCar").click()
    expect(page.locator("#screensCar")).to_be_checked()
    page.locator("#screensCar").click()
    expect(page.locator("#screensCar")).not_to_be_checked()
    page.locator("#screensCar").click()
    expect(page.locator("#screensCar")).to_be_checked()
    hit("Take a breath")
    hit(yes)
    close()
    clock("2001-02-02T08:00:00-05:00")
    page.reload()
    unlock()
    hit("Yes")
    wait("Take a breath")
    hit("Nights")
    expect(t("2 points")).to_be_visible()
    close()
    valid()
    todaycheck()
    page.locator("#nightTeeth").click()
    writes = page.evaluate("window.saves")
    assert len(writes) == 1 and writes[0]["options"]["merge"]
    record = writes[0]["data"]
    assert (
        "screensCar" not in record["checklist"]
        and record["completed"] == 2
        and record["total"] == 10
    ), record
    print(
        "PASS date roll, corrections, later, checkbox, duplicates, morning, existing checklist & cloud payload"
    )


def libraryflow():
    setup()
    for i in range(4):
        hit("Library")
        hit("Write or paste")
        fld("Title").fill("Sample " + str(i))
        fld("Your words").fill("Test note " + str(i))
        fld("Category").select_option(
            ["Journal", "Reminder", "Prayer", "NKJV passage"][i]
        )
        if i == 1:
            hit("Lonely")
        hit("Save item")
        wait("Import")
        close()
    hit("Take a breath")
    hit(no)
    hit("Lonely")
    texts = []
    for i in range(3):
        texts.append(f.locator(".reading").inner_text())
        if i == 0:
            assert texts[0] == "Test note 1"
        hit(no)
    assert len(set(texts)) == 3
    expect(t("Stand up.")).to_be_visible()
    hit(yes)
    expect(t("Lock your phone now.")).to_be_visible()
    close()
    hit("Privacy")
    with page.expect_download(timeout=6000) as dl:
        hit("Export backup")
    dl.value.save_as(path / "test.pause")
    assert b"Test note" not in (path / "test.pause").read_bytes()
    hit("Delete private data")
    hit("Erase all private records and media")
    wait("Set up private tools")
    hit("Set up private tools")
    hit("Restore a backup")
    fld("Encrypted backup").set_input_files(path / "test.pause")
    fillpass("Backup passphrase")
    hit("Review backup")
    hit("Replace my private data")
    wait("Take a breath")
    hit("Library")
    expect(f.locator(".list-item")).to_have_count(4)
    f.locator(".list-item").first.click()
    fld("Favorite").check()
    fld("Enabled").uncheck()
    hit("Save item")
    expect(f.locator(".list-item").first).to_contain_text("Disabled")
    f.locator(".list-item").first.click()
    hit("Delete item")
    hit("Confirm deletion")
    expect(f.locator(".list-item")).to_have_count(3)
    valid()
    print(
        "PASS library tags, favorite, enabled, delete, no repeats, three limit, backup + restore"
    )


def files():
    setup()
    hit("Import")
    fld("Photos and videos").set_input_files(
        [
            fixtures / "sample.png",
            fixtures / "boundary-360.mp4",
            fixtures / "boundary-361.mp4",
            fixtures / "unsupported.mp4",
            fixtures / "blank.m4a",
        ]
    )
    expect(t("Ready to save.")).to_be_visible()
    hit("Save item")
    wait("Play")
    hit("Play")
    expect(t("Ready to save.")).to_be_visible()
    hit("Save item")
    print("360 ok")
    expect(f.locator("main")).to_contain_text("exceeds 6 minutes")
    hit("Save item")
    expect(f.locator("#notice")).to_contain_text("exceeds 6 minutes")
    hit("Skip file")
    print("361 rejected")
    expect(f.locator("main")).to_contain_text("compatible MP4 copy (H.264")
    hit("Skip file")
    expect(f.locator("audio")).to_have_count(1)
    hit("Play")
    expect(t("Ready to save.")).to_be_visible()
    hit("Save item")
    expect(f.locator(".list-item")).to_have_count(3)
    valid()
    close()
    print("PASS unsupported and audio, photo, multi-select")
    hit("Library")
    f.locator(".list-item").filter(has_text="Video").click()
    hit("Bored")
    hit("Save item")
    wait("Import")
    close()
    hit("Take a breath")
    hit(no)
    hit("Bored")
    wait("Play")
    assert f.locator("video").evaluate("e=>e.paused")
    hit("Play")
    expect(b(yes)).to_be_in_viewport()
    expect(b(no)).to_be_in_viewport()
    frame = page.frames[-1]
    frame.evaluate('window.priorVideo=document.querySelector("video")')
    hit(no)
    assert frame.evaluate("priorVideo.paused && !priorVideo.hasAttribute('src')")
    hit(yes)
    close()
    hit("Take a breath")
    hit(no)
    hit("Bored")
    hit("Play")
    frame.evaluate('window.priorVideo=document.querySelector("video")')
    hit(yes)
    assert frame.evaluate("priorVideo.paused && !priorVideo.hasAttribute('src')")
    close()
    valid()
    print("PASS saved video, tap to play and stops")


def quota():
    setup()
    page.evaluate(
        'Object.defineProperty(navigator,"storage",{configurable:true,value:{estimate:async()=>({quota:1,usage:1})}});true'
    )
    hit("Import")
    fld("Photos and videos").set_input_files(fixtures / "sample.png")
    expect(t("Ready to save.")).to_be_visible()
    hit("Save item")
    expect(f.locator("#notice")).to_contain_text("Not enough storage")
    page.evaluate("delete navigator.storage")
    hit("Save item")
    expect(f.locator(".list-item")).to_have_count(1)
    close()
    page.evaluate(
        "window.original=IDBObjectStore.prototype.put; IDBObjectStore.prototype.put=function(){this.transaction.abort()};true"
    )
    hit("Take a breath")
    hit(yes)
    wait("Retry")
    page.evaluate("IDBObjectStore.prototype.put=window.original;true")
    hit("Retry")
    page.wait_for_timeout(150)
    close()
    hit("Nights")
    wait("2001-01-31 · pending")
    valid()
    print("PASS quota, aborted transaction and retry")


def extra():
    setup()
    assert page.frames[-1].evaluate("window.origin") == "null"
    assert not page.evaluate(
        "document.querySelector('iframe').sandbox.contains('allow-same-origin')"
    )
    for w, h in [(320, 568), (390, 844), (1250, 900)]:
        page.set_viewport_size({"width": w, "height": h})
        toolbar = f.locator("nav")
        assert toolbar.evaluate("e=>e.scrollWidth<=e.clientWidth")
        box = b("My Calendar").bounding_box()
        assert box["x"] + box["width"] > w - 45 and box["y"] < 24
        assert b("Take a breath").bounding_box()["y"] > box["y"] + box["height"]
    hit("Take a breath")
    for w, h in [(320, 568), (375, 667), (390, 844), (844, 390)]:
        page.set_viewport_size({"width": w, "height": h})
        expect(b(yes)).to_be_in_viewport(ratio=1)
        expect(b(no)).to_be_in_viewport(ratio=1)
        assert f.locator("body").evaluate("e=>e.scrollWidth<=e.clientWidth")
    print("PASS compact and landscape")
    page.set_viewport_size({"width": 390, "height": 844})
    expect(t("Alex, take control.")).to_be_visible()
    expect(t("Look at the calendar.")).to_be_visible()
    expect(t("Screens away?")).to_be_visible()
    assert "charging spot" not in body().lower()
    hit("Edit night date")
    expect(fld("Night beginning")).to_have_value("2001-01-31")
    hit("Save")
    wait("Edit night date")
    hit(yes)
    expect(page.locator("#screensCar")).to_be_checked()
    clock("2001-02-01T08:20:00-05:00")
    page.frames[-1].evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    hit("No")
    wait("Take a breath")
    hit("Nights")
    wait("2001-01-31 · no")
    close()
    print("PASS overnight wake, no confirmation and no automatic credit")
    hit("Privacy")
    fld("First name").fill("Pat")
    fld("Message above the calendar").fill("Sample private reminder <b>text</b>.")
    hit("Save reminder")
    expect(t("Reminder saved.")).to_be_visible()
    close()
    assert all(not visible for _, visible in stored())
    page.reload()
    unlock()
    wait("Take a breath")
    hit("Take a breath")
    expect(t("Pat, take control.")).to_be_visible()
    expect(t("Sample private reminder <b>text</b>.")).to_be_visible()
    assert not f.locator(".lead b").count()
    close()
    print("PASS private name and reminder after reload")
    hit("Import")
    (fixtures / "sample.txt").write_bytes(b"Fictional\r\n <img src=fake>")
    fld("Files, voice memos or plain text").set_input_files(fixtures / "sample.txt")
    hit("Save item")
    wait("Import")
    f.locator(".list-item").first.click()
    expect(f.locator("textarea")).to_have_value("Fictional\n <img src=fake>")
    hit("Save item")
    wait("Import")
    close()
    hit("Import")
    fld("Photos and videos").set_input_files(fixtures / "unsupported.mp4")
    fld("Use a compatible MP4 copy").set_input_files(fixtures / "boundary-360.mp4")
    hit("Play")
    expect(t("Ready to save.")).to_be_visible()
    hit("Bored")
    hit("Save item")
    wait("Import")
    close()
    hit("Take a breath")
    hit(no)
    hit("Bored")
    hit("Play")
    frame = page.frames[-1]
    assert not frame.locator("video").evaluate("e=>e.paused")
    frame.evaluate(
        """() => {Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));}"""
    )
    assert frame.locator("video").evaluate("e=>e.paused")
    frame.evaluate("delete document.hidden")
    close()
    print("PASS local text import, manual fallback, tap playback, hide")
    hit("Privacy")
    with page.expect_download(timeout=10000) as dl:
        hit("Export backup")
    dl.value.save_as(path / "archive.pause")
    hit("Delete private data")
    hit("Erase all private records and media")
    hit("Set up private tools")
    hit("Restore a backup")
    fld("Encrypted backup").set_input_files(path / "archive.pause")
    fillpass("Backup passphrase")
    hit("Review backup")
    hit("Replace my private data")
    wait("Take a breath")
    hit("Take a breath")
    hit(no)
    hit("Bored")
    hit("Play")
    assert not frame.locator("video").evaluate("e=>e.paused")
    close()
    print("PASS encrypted media round trip")
    assert not page.evaluate("window.saves.length")


try:
    globals()[suite]()
    finish()
finally:
    workspace.cleanup()
