# Habit Blob

A dark, floating habit tracker with a small creature that eats your ratings.

- Tap the water to add a habit, tap a bubble to rate today from 1 to 5, double-tap to pop it, hold to rename it.
- Drag the creature anywhere, or tap it to say hi.
- Swipe to the month view. The small speaker at the bottom mutes the sounds. Tap a day to see or fix its ratings. A popped habit leaves that day's log but stays in every earlier day.
- Days reset at 4am in your phone's time zone.

Install on iPhone: open the site in Safari, tap Share, then Add to Home Screen.

Habits and ratings are stored only on your phone. Use **Back up** in the month view to save a copy.

`.github/workflows/reminders.yml` sends the 10pm and 12am notifications using the `REMINDER_CODE` secret made in the app. GitHub pauses scheduled workflows after 60 days without repository activity; turn it back on from the Actions tab.
