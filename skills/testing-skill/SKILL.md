---
name: testing-skill
description: Verify the artwork station's local HTTP, SQLite, file, atlas split and source alignment boundaries.
---

# Artwork Station testing

For a mirror update, verify the listed file hashes before testing behavior. Exercise local fallback separately from linked mode so the sibling checkout cannot hide a missing bundled rule.

Run focused checks using the launch interpreter. Set `STATION_TEST_ROOT` to an existing isolated project Cache run before executing the maintained tests.

| Purpose | Level | Test owner | Runner |
| --- | --- | --- | --- |
| Inspect live local HTTP upload, version retention, classification, placement and atlas export | 2 | [test_station.py](tests/test_station.py) | `python -B -m unittest discover -s skills/testing-skill/tests` |
| Recover a deleted folder after reopen while preserving descendants and pinned versions | 2 | [test_station.py](tests/test_station.py) | Same runner |
| Reopen delivered PNG and PSD files, verify source binding and compare native layers | 2 | [test_station.py](tests/test_station.py) | Same runner |
| Exercise current upstream rules and isolated standalone fallback | 2 | [test_station.py](tests/test_station.py) | Same runner and `bin/artwork_station.py align` |
| Verify the original presentation bundle and live stylesheet refresh | 2 | [test_station.py](tests/test_station.py) | Same runner |
| Confirm rendered library and split editor interactions | 2 | Built-in browser and the affected site | Start `serve` using an isolated `--library` |

Use the supported Simplified Chinese UI at desktop and narrow widths. Open the collection directly and exercise opening a folder, returning to the collection, and real file intake. Compare the folder cards, canvas, and preview with the matching original source view. Keep fixtures, browser captures, dependency test caches and receipts in the test run. Leave the user's local library outside verification writes.

Verify that the collection background context menu offers only folder creation. Check the folder canvas context menu and a retained material or atlas card for the appropriate intake, grouping, and split controls.

Delete a folder through its card menu in an isolated library, verify that the card disappears, and restore it through the deletion notice.

Inspect the painted confirm button in the compact folder dialog at desktop and narrow widths. Exercise both clicking the button and pressing Enter. Check that a duplicate name leaves the dialog open with visible feedback.

Include a fresh atlas detail with no split history and the alignment dialog when its optional guidance section is absent.
