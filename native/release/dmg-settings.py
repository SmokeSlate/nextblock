import os

files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
icon = os.path.join(defines["app"], "Contents", "Resources", "AppIcon.icns")
format = "UDZO"
window_rect = ((100, 100), (1000, 620))
default_view = "icon-view"
show_toolbar = False
show_status_bar = False
show_pathbar = False
show_sidebar = False
icon_size = 128
text_size = 14
icon_locations = {os.path.basename(defines["app"]): (250, 332), "Applications": (750, 332)}
