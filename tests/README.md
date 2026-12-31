# Testing the private panel

Use Node 22 or later for `node --test tests/pause.test.cjs`. The browser suites require Python with Playwright, its Chromium and WebKit builds, and FFmpeg with H.264 and AAC support.

```sh
python tests/browser.py
WEBKIT=1 python tests/browser.py
```

Set BROWSER_EXECUTABLE to a local engine executable if needed. Each suite uses a fresh profile, temporary generated files, a fictional date and simulated authentication, chart and Firestore APIs. The test intercepts requests and serves the checkout from memory. Unexpected network requests fail the suite. No credentials, production data or deployment are needed.

## Review before publishing

- Check the signed-in dashboard and the two launch buttons on an iPhone. Set a separate test passphrase. Confirm that a fresh page requires unlocking and that Take a breath opens the calendar directly after unlock.
- Check the Photos and Files pickers, portrait and landscape controls, VoiceOver labels, silent mode, backgrounding, a full six-minute recording and a longer recording. Verify playback stops on exit and that Files can save and restore a backup.
- Try a small fictional calendar before any personal import. Check that an unrecorded date breaks a streak, old dashboard records survive and a screen confirmation never edits the calendar.
- Verify the deployed host and third-party scripts again if hosting or the dashboard changes. Keep the panel sandboxed without allow-same-origin. The dashboard can see the current plan checkbox and encrypted storage, but receives no file names, selected moods, passphrase, calendar or confirmation history. A compromised host could replace the interface. Use a trusted device and keep the passphrase and originals safe.

The private panel uses a separate IndexedDB store per signed-in account. A new day’s cloud score covers only the nine nonprivate tasks. Previously stored screen values are retained in old cloud totals. The on-device checklist also counts the current screen plan. A confirmation is a separate answer on the same night and earns at most one point. The night changes at 5 AM Eastern and can be corrected from Nights.

## Full-page mode on mobile

Use `?tools=full` on the dashboard to bypass the embedded panel. The same mode starts automatically if the frame fails to initialize. Test after blocking only the embedded document. Open Calendar, unlock, review a fictional date, return to the dashboard and use the red button. Check that the same date appears and that the unlocked private view cannot be restored by opening its URL directly.

The normal dashboard still uses a sandbox. The alternate page runs in the same tab with local assets only, blocks network connections through its content security policy, and uses the original encrypted IndexedDB store. A one-time sessionStorage entry selects the signed-in account, profile first name and requested tool. It is consumed on arrival and rejected after one minute. It contains no credentials, passphrase, private entries or media. The passphrase is still required. The screen plan checkbox lives inside the unlocked tools in this mode.
