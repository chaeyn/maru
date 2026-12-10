# 0070 — Desktop app icon

Status: accepted.

Settings → General → Language and appearance offers Color, Outline, and Dark
outline on macOS. Each choice shows the actual bundled artwork. Dark outline
is available as a separate choice regardless of the app theme. Use the desktop
appearance preference to remember the choice on this Mac and apply it to the
Dock when the main window loads or the selection changes. Existing preferences
default to Color.

The main process accepts only bundled icon IDs from the main window. Color is
also the package icon on all platforms. Finder and installed shortcuts keep
the package icon. The app does not change the bundle or sync the preference
with Maru Server.

Every icon uses the macOS rounded-square shape: an 824 px continuous-corner
body on a 1024 px canvas with a thin inner outline and a soft shadow. The frame
is drawn by `scripts/app-icons.mjs` from one definition, so only the artwork in
`apps/desktop/build/app-icons/art/` differs between icons. The icons stay PNG,
because `app.dock.setIcon` cannot use an Icon Composer `.icon` file.

Check all choices in the settings UI, including keyboard selection and
restoration after relaunch. Verify the packaged icon formats. The script tests
check that the committed PNGs match the generator and that each body is opaque
inside the frame.

## Newest sender on the Dock icon

While any main or team chat has unread replies, the Dock icon shows the
character of the bot that sent the newest one in the bottom-right corner, on
top of the chosen icon. The app badge keeps the count from `app.setBadgeCount`
(unread replies plus pending approvals), so the corner disc carries only the
face.

The main process picks the face from the roster: the unread chat with the
newest `lastAt`, and the bot named by the last `notice` event for that chat.
A team reply's notice names the member that wrote it, so a team chat shows
that member; before any notice arrives it shows the coordinator. A face
change waits one second so a burst of messages redraws the Dock once. When
nothing is unread the main process puts the chosen icon back at once, and it
does the same on quit.

The main process cannot draw the character, so it sends the bot id to the
main window. The window draws the sidebar's character SVG and the chosen icon
PNG into a 1024 px canvas and returns a PNG data URL with the bot and icon it
drew. The main process sets it with `app.dock.setIcon` only while that bot is
still the face and that icon is still chosen, and only from the main window's
main frame. When the main window is closed the badge still counts, and the
face is drawn when a window opens again. No Maru Server protocol change is
needed: `notice` already carries the bot.

macOS notification banners show the bot's name as the title and the app icon
as the sender icon. They do not carry the avatar as a content image yet,
because the main process has no drawn avatar when a notice arrives.

Unit tests cover the face choice, the one-second wait, the clear, the check
that a drawn face still matches, and the composed SVG layout. The real Dock
look needs a Mac.
