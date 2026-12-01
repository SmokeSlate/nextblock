"""Capture and check the signed-in WickCentral iPhone simulator screens.

Run on the Mac after installing the simulator build:
    python3 native/visual-tests/iphone.py <simulator-udid>

Screenshots contain account data. They stay in the ignored artifacts directory.
"""

import json
import os
import re
import struct
import subprocess
import sys
import time
from pathlib import Path


UDID = sys.argv[1] if len(sys.argv) > 1 else ""
if not UDID:
    raise SystemExit("Pass the booted iPhone simulator UDID.")

IDB = "/opt/homebrew/bin/idb"
OUT = Path(__file__).parent / "artifacts"
OUT.mkdir(exist_ok=True)
ENV = dict(os.environ, IDB_COMPANION_PATH="/opt/homebrew/bin/idb_companion")
failures = []


def run(*args):
    return subprocess.run(args, check=True, text=True, capture_output=True, timeout=45, env=ENV).stdout


def tree():
    return json.loads(run(IDB, "ui", "describe-all", "--udid", UDID))


def screen_size(nodes):
    return next(item["frame"] for item in nodes if item.get("role") == "AXApplication")


def tap(x, y):
    run(IDB, "ui", "tap", "--udid", UDID, str(round(x)), str(round(y)))
    time.sleep(0.8)


def tap_label(label, roles=("AXButton",)):
    nodes = tree()
    height = screen_size(nodes)["height"]
    matches = [item for item in nodes if item.get("AXLabel") == label and item.get("role") in roles
               and 0 < item.get("frame", {}).get("y", height) < height - (15 if label in ("Close", "Cancel") else 85)]
    if not matches:
        raise AssertionError("No visible button: " + label)
    frame = matches[0]["frame"]
    tap(frame["x"] + frame["width"] / 2, frame["y"] + frame["height"] / 2)


def swipe_up():
    run(IDB, "ui", "swipe", "--udid", UDID, "195", "680", "195", "310", "--duration", "0.4")
    time.sleep(0.5)


def scroll_to_top():
    for _ in range(8):
        run(IDB, "ui", "swipe", "--udid", UDID, "195", "300", "195", "690", "--duration", "0.25")
    time.sleep(0.5)


def tap_after_scrolling(label):
    for _ in range(15):
        nodes = tree()
        height = screen_size(nodes)["height"]
        if any(item.get("AXLabel") == label and item.get("role") == "AXButton"
               and 0 < item.get("frame", {}).get("y", height) < height - 105 for item in nodes):
            time.sleep(1)
            tap_label(label)
            return
        swipe_up()
    raise AssertionError("Could not scroll to " + label)


def wait_for_label(label):
    for _ in range(20):
        nodes = tree()
        height = screen_size(nodes)["height"]
        if any(item.get("AXLabel") == label and 0 < item.get("frame", {}).get("y", height) < height
               for item in nodes):
            return
        time.sleep(0.5)
    raise AssertionError("Screen did not open: " + label)


def tab(index):
    nodes = tree()
    size = screen_size(nodes)
    tap(size["width"] * (index + 0.5) / 5, size["height"] - 44)


def check(condition, state, detail):
    if not condition:
        failures.append(f"{state}: {detail}")


def capture(state, expected=(), modal=False):
    time.sleep(0.5)
    nodes = tree()
    size = screen_size(nodes)
    labels = {item.get("AXLabel") for item in nodes if item.get("AXLabel")}
    if not modal:
        check("Tab Bar" in labels, state, "tab bar missing")
    check("Connect your school account" not in labels, state, "app is signed out")
    for label in expected:
        check(label in labels, state, f"missing {label!r}")
    for item in nodes:
        frame = item.get("frame") or {}
        if item.get("role") == "AXButton" and item.get("AXLabel") in expected and frame:
            check(frame["x"] >= 0 and frame["x"] + frame["width"] <= size["width"] + 1,
                  state, f"{item['AXLabel']} button is horizontally clipped")
    if state in ("today-day", "lunch-day"):
        check(not any(label in labels for label in ("Su", "Sun", "Sa", "Sat")), state, "weekend is visible in the day strip")
        for item in nodes:
            if item.get("AXLabel") in ("Su", "Mo", "Tu", "We", "Th", "Fr", "Sa", "Mon", "Tue", "Wed", "Thu", "Fri"):
                frame = item.get("frame") or {}
                if 180 <= frame.get("y", 0) <= 500:
                    check(frame.get("height", 0) <= 22, state, f"weekday {item['AXLabel']} wraps")
    if state == "work-todo":
        sections = [item for item in nodes if item.get("AXLabel") == "From your learning systems"]
        check(bool(sections) and sections[0].get("frame", {}).get("y", 999) < 360,
              state, "summary pushes assignments too far down")
        for label in ("Missing", "Today", "Tomorrow", "This week"):
            captions = [item for item in nodes if item.get("AXLabel") == label and item.get("role") == "AXStaticText"]
            check(bool(captions) and captions[0].get("frame", {}).get("height", 999) <= 24,
                  state, f"{label} summary caption wraps")
    if state.endswith("-week") and state.startswith(("today", "lunch")):
        check(not any(re.fullmatch(r"(?:Sat|Sun) \d{1,2}", label or "") for label in labels),
              state, "weekend card is visible on the phone")
        for item in nodes:
            if re.fullmatch(r"(?:Mon|Tue|Wed|Thu|Fri) \d{1,2}", item.get("AXLabel") or ""):
                frame = item.get("frame") or {}
                check(frame.get("x", -1) >= 0 and frame.get("x", 0) + frame.get("width", 999) <= size["width"] + 1,
                      state, f"{item['AXLabel']} week card is horizontally clipped")
    if state.endswith("-month"):
        check("SAT" not in labels and "SUN" not in labels, state, "weekend column is visible on the phone")
        for label in ("MON", "TUE", "WED", "THU", "FRI"):
            headings = [item for item in nodes if item.get("AXLabel") == label]
            check(bool(headings), state, f"{label} calendar heading missing")
            for heading in headings:
                frame = heading.get("frame") or {}
                check(frame.get("x", -1) >= 0 and frame.get("x", 0) + frame.get("width", 999) <= size["width"] + 1,
                      state, f"{label} calendar heading is horizontally clipped")
    if state == "lunch-return-day":
        check("MON" not in labels, state, "Lunch stayed in month view after returning to the tab")
    run("xcrun", "simctl", "io", UDID, "screenshot", str(OUT / f"{state}.png"))
    print(f"captured {state}")


def page_color(state):
    png = OUT / f"{state}.png"
    bmp = OUT / f"{state}.bmp"
    run("sips", "-s", "format", "bmp", str(png), "--out", str(bmp))
    data = bmp.read_bytes()
    bmp.unlink()
    offset = struct.unpack_from("<I", data, 10)[0]
    width, height = struct.unpack_from("<ii", data, 18)
    bits = struct.unpack_from("<H", data, 28)[0]
    assert bits == 32
    y = min(1500, abs(height) - 1)
    row = y if height < 0 else height - 1 - y
    pixel = offset + (row * width + 20) * 4
    blue, green, red = data[pixel:pixel + 3]
    return red, green, blue


tab(0)
tap_label("Day")
capture("today-day", ("YOUR DAY", "Day", "Week", "Month"))
tap_label("Mon", ("AXStaticText",))
capture("today-school-day", ("YOUR DAY",))
tap_label("Choose date")
wait_for_label("Choose a day")
capture("choose-date", ("Choose a day", "Show schedule", "Cancel"), modal=True)
tap_label("Cancel")
for mode in ("Week", "Month"):
    tap_label(mode)
    capture("today-" + mode.lower(), ("Day", "Week", "Month"))
tap_label("Day")

tab(1)
scroll_to_top()
capture("work-todo", ("Your work", "Missing", "Today", "Tomorrow", "This week"))
for label, name in (("Next 7 days", "work-week"), ("Completed", "work-completed"),
                    ("Everything", "work-everything"), ("To do", "work-todo-return")):
    tap_label(label)
    capture(name, ("Your work",))
tap_after_scrolling("Add task")
wait_for_label("New task")
capture("new-task", ("New task", "Cancel"), modal=True)
tap_label("Cancel")
scroll_to_top()
tap_after_scrolling("Details")
wait_for_label("INSTRUCTIONS")
capture("assignment-details", ("INSTRUCTIONS", "YOUR WORK", "Close"), modal=True)
if any(item.get("AXLabel") == "Close" for item in tree()):
    tap_label("Close")

tab(2)
scroll_to_top()
capture("classes", ("Classes", "This term"))
tap_after_scrolling("More ⋯")
capture("class-actions", ("Hide course", "Remove from WickCentral"), modal=True)
tap_label("Cancel")

tab(3)
scroll_to_top()
tap_label("Day")
capture("lunch-day", ("Lunch", "Day", "Week", "Month"))
tap_label("Mon", ("AXStaticText",))
capture("lunch-menu", ("Lunch", "NORTH CAMPUS"))
for mode in ("Week", "Month"):
    tap_label(mode)
    capture("lunch-" + mode.lower(), ("Lunch", "Day", "Week", "Month"))
tab(0)
tab(3)
capture("lunch-return-day", ("Lunch", "Day", "Week", "Month"))

tab(4)
scroll_to_top()
capture("settings", ("Settings", "Appearance"))
tap_label("Evergreen")
tap_label("Dark")
capture("settings-dark", ("Settings", "Appearance"))
for color in ("Ocean", "Ember"):
    tap_label(color)
    capture("settings-" + color.lower() + "-dark", ("Settings", "Appearance"))
colors = [page_color(state) for state in ("settings-dark", "settings-ocean-dark", "settings-ember-dark")]
check(len(set(colors)) == 3, "settings-themes", f"dark backgrounds did not change: {colors}")
tap_label("Evergreen")
tab(0)
capture("today-dark", ("YOUR DAY",))
tab(4)
tap_label("System")
tap_after_scrolling("Check for updates")
wait_for_label("Check again")
capture("app-updates", ("App updates", "Check again", "Close"), modal=True)
tap_label("Close")
for label, name in (("Clubs", "clubs"), ("Class chat", "chat"), ("Alerts inbox", "alerts")):
    tap_after_scrolling(label)
    title = {"Clubs": "Find your people", "Class chat": "Class chat", "Alerts inbox": "Alerts"}[label]
    wait_for_label("Close")
    capture(name, (title, "Close"), modal=True)
    tap_label("Close")

if failures:
    raise SystemExit("Visual checks failed:\n" + "\n".join(failures))
print("All mobile screen checks passed. Screenshots are in", OUT)
