"""
Checks ringing reminders on a real Android system (the emulator in GitHub Actions).

  1. the test reminder rings while the app is open: notification shown, ringtone playing on the alarm stream,
     in-app pop-up shown; closing the pop-up stops the sound
  2. a medicine reminder rings after the app's process was killed in the background
  3. "Taken" on the notification stops the ringing, and the app records the dose when opened again
  4. a reminder set with an exact (non alarm-clock) alarm also rings with the app killed

Run with a debug build installed (its web view can be driven through Chrome DevTools).
Writes screenshots and logs into device-test/ and a summary into $GITHUB_STEP_SUMMARY.
"""
import json, os, re, subprocess, sys, time, urllib.request, xml.etree.ElementTree as ET
import websocket  # pip install websocket-client

PKG = 'io.github.duddet01.dailytracker'
OUT = 'device-test'
os.makedirs(OUT, exist_ok=True)
results = []


def adb(*args, check=False):
    r = subprocess.run(['adb', *args], capture_output=True, text=True)
    if check and r.returncode:
        raise RuntimeError(f'adb {args}: {r.stderr}')
    return r.stdout


def shell(cmd):
    return adb('shell', cmd)


def shot(name):
    with open(f'{OUT}/{name}.png', 'wb') as f:
        f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True).stdout)


def record(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f' | {detail}' if detail else ''), flush=True)


def pid():
    return shell(f'pidof {PKG}').strip()


class Page:
    """Chrome DevTools connection to the app's web view."""

    def __init__(self):
        sock = None
        for _ in range(40):
            m = re.findall(r'@(webview_devtools_remote_\d+)', shell('cat /proc/net/unix'))
            p = pid()
            sock = next((s for s in m if p and s.endswith('_' + p)), None)
            if sock:
                break
            time.sleep(1)
        if not sock:
            raise RuntimeError('web view debugging socket not found')
        adb('forward', '--remove-all')
        adb('forward', 'tcp:9222', f'localabstract:{sock}', check=True)
        for _ in range(30):
            try:
                pages = json.load(urllib.request.urlopen('http://127.0.0.1:9222/json'))
                page = next(p for p in pages if p.get('type') == 'page')
                break
            except Exception:
                time.sleep(1)
        self.ws = websocket.create_connection(page['webSocketDebuggerUrl'], timeout=60, suppress_origin=True)
        self.n = 0

    def js(self, expr, wait=True):
        self.n += 1
        self.ws.send(json.dumps({'id': self.n, 'method': 'Runtime.evaluate',
                                 'params': {'expression': expr, 'awaitPromise': wait, 'returnByValue': True}}))
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get('id') == self.n:
                res = msg.get('result', {})
                if 'exceptionDetails' in res:
                    raise RuntimeError(json.dumps(res['exceptionDetails'])[:500])
                return res.get('result', {}).get('value')

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


def notif_dump():
    return shell('dumpsys notification --noredact')


def our_notifications():
    """Titles of the app's notifications that are showing now."""
    d = notif_dump()
    titles = []
    for block in d.split('NotificationRecord(')[1:]:
        if f'pkg={PKG}' not in block[:400]:
            continue
        m = re.search(r'android\.title=String \(([^)]*)\)', block)
        ch = re.search(r'channel=([\w.]+)', block) or re.search(r'mChannel=.*?mId=\'?([\w.]+)', block)
        titles.append((m.group(1) if m else '?', ch.group(1) if ch else '?'))
    return titles


def alarm_audio_playing():
    """True when the app's player is playing on the alarm stream right now."""
    for line in shell('dumpsys audio').splitlines():
        if 'AudioPlaybackConfiguration' in line and 'state:started' in line and 'usage=USAGE_ALARM' in line:
            return True
    return False


def diag(label):
    """Print what Android says about our alarms, sound and logs (artifacts can't always be fetched)."""
    print(f'----- {label} -----')
    for line in adb('logcat', '-d', '-s', 'DTRing:*', 'AndroidRuntime:E', 'MediaPlayer:*', 'MediaPlayerNative:*').splitlines()[-25:]:
        print('  log', line[:220])
    a = shell('dumpsys audio')
    for line in a.splitlines():
        if 'usage=' in line.lower() and ('alarm' in line.lower() or PKG[:10] in line or 'state:' in line):
            print('  audio', line.strip()[:220])
    al = shell('dumpsys alarm')
    print('  alarms pending for app:', al.count(PKG))
    adb('logcat', '-c')
    sys.stdout.flush()


def wait_for(fn, secs, step=1.0):
    end = time.time() + secs
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(step)
    return fn()


def launch():
    shell(f'am start -W -n {PKG}/.MainActivity')
    time.sleep(6)
    return Page()


def home_and_kill():
    shell('input keyevent KEYCODE_HOME')
    time.sleep(3)
    shell(f'am kill {PKG}')
    time.sleep(2)
    return not pid()


def tap_text(label):
    shell('uiautomator dump /sdcard/ui.xml')
    xml = shell('cat /sdcard/ui.xml')
    try:
        root = ET.fromstring(xml[xml.index('<'):])
    except Exception:
        return False
    for n in root.iter('node'):
        if (n.get('text') or '').strip().lower() == label.lower() or (n.get('content-desc') or '').strip().lower() == label.lower():
            x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds')))
            shell(f'input tap {(x1 + x2) // 2} {(y1 + y2) // 2}')
            return True
    return False


def main():
    shell(f'pm grant {PKG} android.permission.POST_NOTIFICATIONS')
    shell('cmd media_session volume --stream 4 --set 6')      # alarm volume up
    shell('settings put global heads_up_notifications_enabled 1')
    page = launch()
    print('app version check:', page.js("typeof Native === 'object' && Native.on"))

    # a profile and one medicine due in about 2 minutes
    due = page.js("""(() => {
      const d = new Date(Date.now() + 120000); d.setSeconds(0, 0);
      const tm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      S.profile = { name: 'Test', gender: 'male', age: 25, height: 175, weight: 70, target: 68, activity: 1.2, goal: 'maintain', pace: 'moderate', wake: '07:00', bed: '23:00', sleepGoal: 8, diet: 'any' };
      S.meds = [{ id: 'm1', name: 'Vitamin D', dose: '1 tablet', times: [tm], created: addDays(today(), -1) }];
      S.settings.remMeds = true; S.settings.remWater = false; S.settings.remBed = false; S.settings.sound = true;
      S.settings.ring.tone = 'bells'; S.settings.ring.keep = true; S.settings.ring.vibrate = true;
      if (typeof wizardClose === 'function') wizardClose();
      save(); renderAll();
      return { tm, at: d.getTime(), key: 'm1@' + tm, day: today() };
    })()""")
    print('medicine due at', due, flush=True)
    time.sleep(3)
    st = page.js("(Capacitor.Plugins.Ringtone || Capacitor.registerPlugin('Ringtone')).status()")
    print('status:', st)
    record('reminders handed to Android', st and st.get('scheduled', 0) >= 2, f"scheduled={st and st.get('scheduled')} exact={st and st.get('exact')}")

    # 1. test reminder with the app open
    adb('logcat', '-c')
    page.js("Native.test()")
    time.sleep(11)
    diag('after the test reminder (app open)')
    shot('1-test-open')
    n = our_notifications()
    record('test: notification shown', any('Test reminder' in t for t, _ in n), str(n))
    record('test: ringtone playing on the alarm stream', alarm_audio_playing())
    record('test: in-app pop-up shown', page.js("!document.querySelector('#alarm').classList.contains('hidden')"))
    page.js("closeAlarm(false)")
    time.sleep(2)
    record('test: closing the pop-up stops the sound', not alarm_audio_playing())
    record('test: and clears the notification', not any('Test reminder' in t for t, _ in our_notifications()))
    page.close()

    # 2. medicine reminder with the app killed
    killed = home_and_kill()
    record('app process killed in the background', killed)
    wait = due['at'] / 1000 - time.time() + 8
    print(f'waiting {wait:.0f} s for the medicine reminder')
    time.sleep(max(0, wait))
    shot('2-med-killed')
    diag('medicine reminder with the app killed')
    n = our_notifications()
    record('killed: medicine notification shown', any('Vitamin D' in t for t, _ in n), str(n))
    record('killed: ringtone playing on the alarm stream', alarm_audio_playing())
    with open(f'{OUT}/notification-dump.txt', 'w') as f:
        f.write(notif_dump())

    # 3. "Taken" on the notification
    shell('cmd statusbar expand-notifications')
    time.sleep(2)
    shot('3-shade')
    tapped = tap_text('Taken')
    if not tapped:                                 # the buttons may be hidden until the notification is expanded
        shell('uiautomator dump /sdcard/ui.xml')
        with open(f'{OUT}/ui.xml', 'w') as f:
            f.write(shell('cat /sdcard/ui.xml'))
    record('notification has a Taken button', tapped)
    time.sleep(3)
    shell('cmd statusbar collapse')
    record('Taken stops the sound', not alarm_audio_playing())
    record('Taken clears the notification', not any('Vitamin D' in t for t, _ in our_notifications()))
    page = launch()
    time.sleep(3)
    taken = page.js(f"!!(S.days[{json.dumps(due['day'])}] && S.days[{json.dumps(due['day'])}].meds[{json.dumps(due['key'])}])")
    record('the app recorded the dose as taken', taken)
    st = page.js("(Capacitor.Plugins.Ringtone || Capacitor.registerPlugin('Ringtone')).status()")
    hist = [h.get('m', '') for h in (st or {}).get('history', [])]
    print('history:', hist[-6:], '| next:', (st or {}).get('next'), flush=True)
    record('activity log shows the medicine rang and Taken', any('Rang' in h and 'Vitamin D' in h for h in hist) and any('Taken' in h for h in hist))
    shot('4-after-taken')

    # 4. an exact (non alarm-clock) reminder with the app killed
    page.js("""(Capacitor.Plugins.Ringtone || Capacitor.registerPlugin('Ringtone')).addAlarm({ alarm: { id: 999002, at: Date.now() + 25000, title: '💧 Time to drink water', body: 'Have a glass of water now.', kind: 'water', tab: 'water', keys: [], day: today() } })""")
    page.close()
    home_and_kill()
    time.sleep(32)
    shot('5-water-killed')
    diag('water reminder with the app killed')
    record('killed: water reminder shown', any('drink water' in t for t, _ in our_notifications()), str(our_notifications()))
    record('killed: water reminder rings', alarm_audio_playing())

    with open(f'{OUT}/logcat.txt', 'w') as f:
        f.write(adb('logcat', '-d', '-t', '3000'))

    summary = '\n'.join(f"| {'✅' if ok else '❌'} | {name} | {detail[:120]} |" for name, ok, detail in results)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f:
            f.write('## Ringing reminders on the emulator\n\n| | Check | Detail |\n|---|---|---|\n' + summary + '\n')
    failed = [n for n, ok, _ in results if not ok]
    print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print('ERROR', e)
        try:
            shot('error')
            with open(f'{OUT}/logcat.txt', 'w') as f:
                f.write(adb('logcat', '-d', '-t', '3000'))
        except Exception:
            pass
        sys.exit(2)
