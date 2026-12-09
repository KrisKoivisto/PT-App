# What to Watch

> Renamed **Have You Seen...** in the app. The repo, Netlify site, iOS bundle id and the "What to Watch · …" TMDB lists keep the old name on purpose.

A phone app that does two things:

1. **Tells you where something is streaming.** Search a title, an actor, or what it's about ("bank heist", "nurse who killed patients"), or browse a category. True crime splits into subcategories like Love gone wrong, Heists & robberies, and Con artists & scams. Every poster shows the logos of the services streaming it; the ones you don't have are faded. Tap a poster for every way to watch it and the cast. Tap an actor for everything they're in.
2. **Keeps your list.** Every poster has four one-tap buttons: ✓ Seen it, Gotta watch, Maybe, ✕ Pass. Gotta watch and Maybe are the two bookmarks (one or the other). Tap one and the poster leaves the Find screen and everything moves up (Undo puts it back); categories top themselves up as you clear them. After ✓ or ✕ on a poster (or a My list row) a slider covers it for one second: touch it and it waits while you slide (the count starts where your thumb lands, 7px a point, -10 to +10), let go and the rating saves, then the poster goes. Untouched, or touched without sliding, it's a plain mark. Rating after ✕ means you've seen it, so it lands on Seen with that rating instead of Passed. My list shows Gotta watch, Maybe, Seen and Passed as rows: a small poster, the title, where it streams, and on Seen your rating on the right (sorted high to low, low to high, or most recent). On the detail screen you rate what you've seen from -10 (worst thing ever) to +10 (perfection), 0 in the middle, with quick reasons that fit the kind of show (what stood out above 0, what didn't work below). Old Loved it / Liked it / Not for me ratings carry over as about +8 / +5 / -5 until you slide them. My list › Seen shows your rating under each poster.

It doesn't log in to any streaming service.

**Service logos** under the search bar, eight in one row, filter by where it streams. Gray means off. With all of them on, tap Netflix for Netflix only, tap Max too for either, tap a lit one to turn it off; turning off the last one lights them all again.

**The category is the heading** under the logos. Tap it for every category in one two-column list. True crime opens its 17 kinds first; any category with kinds gets a second dropdown beside the heading.

The app opens on **Have you seen?** once you've rated something, and on True crime until then.

**The look:** light, with the TV color bars as the brand. The bars are the app icon, sit beside the name, and underline the tab you're on. Opening the app flashes the bars full screen for under a second, like a TV coming on (skipped when the phone is set to reduce motion).

**Sort & filter** (the icon in the search bar) starts on Top rated, from the past year, on Netflix, Prime Video, HBO Max, Hulu, Disney+, Apple TV, Peacock and Paramount+ (Reset goes back to that). For shows, "past year" means it aired an episode in the past year, so long-runners like Dateline and 48 Hours count. Searching a name always finds it: release date and rating only narrow categories and topics. It sorts by Popular now, Top rated, Newest or Oldest, and filters by where it streams (anywhere, your services, or specific ones), minimum rating, and release date. It applies to categories (as TMDB queries) and search; More like this keeps its best-match order but honors the filters. Its first row, Type, switches between All, Movies, Shows and Limited series (TMDB's own Miniseries label). **More like this** on any title finds others about the same things: it weighs the tags TMDB has for the story (rare, central ones like "nurse" + "serial killer" count most; settings, moods and production tags count little), requires at least two shared story tags and a shared genre, keeps true stories with true stories, and shows the shared tags under each poster. TMDB's own "similar" list was too loose to use (it put The Devil Wears Prada next to The Good Nurse). **Have you seen?** (the first category) starts with new seasons of shows you've seen: ✓ means you've watched the new season, ✕ skips it, and either way the show stays on your Seen list (shows you rated below 0, and talk or news shows, are left out). When you mark a show seen and its newest season came out in the last six months, the app asks whether you've seen that season too, and remembers how far you got. Shows marked seen before this count as caught up on everything older than six months. Under that, picks built from your ratings: it runs the same tag matching against each title you rated, so something close to a +9 ranks high, a +2 pulls a little, and anything close to what you rated below 0 gets pushed down (a genre you only rated low gets pushed back a bit too). Each poster says which of your ratings it came from, e.g. "Like MINDHUNTER (+9)".

**Open it:** [What to Watch](https://what-to-watch-kk.netlify.app/) (or [try it with sample data](https://what-to-watch-kk.netlify.app/?demo)). The old GitHub Pages address still opens for now, with a banner that copies your list over.

## Getting started

1. Open the link on your phone and add it to your home screen (iPhone: Safari, Share, Add to Home Screen).
2. Tick the streaming services you have in Settings.

A TMDB key (TMDB is the movie database it looks things up in) is built in at `public/lib/config.js`, so nothing needs pasting. iPhones keep Safari, home screen apps and in-app browsers in separate storage, so a key saved in one wasn't seen by the others. If TMDB ever stops accepting the built-in key, the app says so and Settings takes a new one.

## Where your data lives

On your device, and, once you sign in with TMDB (Settings → Sync your phone and computer), in five private lists on your own TMDB account: "What to Watch · Bookmarked" (Gotta watch), "· Maybe", "· Seen" (how it was, reasons and note in each item's comment), "· Passed", and "· Settings" (your services and filters, in its description). Sign in on each device and they all show the same list. Changes go up a moment after each tap and come down whenever you open or return to the app; changes made offline wait and go later. There's no server of ours; the app talks straight to TMDB.

## How it's built

Plain HTML, CSS and JavaScript in `public/`, no build step and no dependencies.

- `public/app.js`: the screens
- `public/lib/api.js`: everything the app does, run in the browser
- `public/lib/browse.js`: categories, true crime subcategories, search
- `public/lib/similar.js`: More like this
- `public/lib/foryou.js`: picks from your ratings
- `public/lib/seasons.js`: new seasons of shows you've seen
- `public/lib/filters.js`: Sort & filter
- `public/lib/sync.js`: sync through your TMDB account
- `public/lib/titles.js`, `mine.js`, `reasons.js`: title data, your marks, reason lists
- `public/lib/tmdb.js`: TMDB client with caching
- `public/lib/demo.js`: made-up catalog for sample mode

TMDB has no true crime genre, so those categories use TMDB keywords. A subcategory is "tagged true crime AND tagged heist" (and so on), plus "based on a true story" crime titles and documentaries with those tags. Keyword ids were checked on themoviedb.org.

`npm start` serves it at http://localhost:3000. `npm test` runs the tests against a fake TMDB. Pushing to the live branch runs the tests and publishes `public/` to Netlify (`what-to-watch-kk`, settings in `netlify.toml`). GitHub Pages still publishes the old address until everyone has moved.

Streaming availability data comes from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

## iPhone + iPad app

`what-to-watch-ios/` is a small app shell (Capacitor) that opens the live Netlify site full screen, so site updates show up in the app on their own. Same shell and same two buttons as Garage and Job Packets:

- **iPhone + iPad check** (`.github/workflows/ipad-check.yml`): a rented Mac builds it, opens it on an iPhone and an iPad simulator and saves screenshots. Runs by itself when a `claude/` branch changes the shell.
- **What to Watch iPhone + iPad app to TestFlight** (`.github/workflows/what-to-watch-ios.yml`): Run workflow, and the rented Mac builds and uploads it. Needs the App Store Connect app record for `com.kriskoivisto.whattowatch` and the `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_KEY` secrets. The same build installs on Apple silicon Macs through TestFlight.

Only run TestFlight for a new icon, name or permission. Everything else ships through Netlify.
