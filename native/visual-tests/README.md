# iPhone visual checks

`iphone.py` walks through the signed-in iPhone app with Meta idb, checks visible controls and layouts through the accessibility tree, and captures screenshots for each state. It covers Today day, week, month, and date picker; Work filters, task editor, and assignment details; Classes and course actions; Lunch day, week, and month; Settings, updates, dark mode, and the extra tools.

On a Mac with a booted iPhone simulator, install the current app build, then run:

```sh
python3 native/visual-tests/iphone.py <simulator-udid>
```

The script expects a signed-in account with at least one assignment and class. It uses `/opt/homebrew/bin/idb` and `/opt/homebrew/bin/idb_companion`. Screenshots go to `native/visual-tests/artifacts/`, which is ignored by Git because they may contain account data.

For the disconnected screen, install and launch the app on a clean iPhone simulator, then run:

```sh
python3 native/visual-tests/iphone_connect.py <clean-simulator-udid>
```
