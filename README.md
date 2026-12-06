# What to Watch

A phone app that does two things:

1. **Tells you where something is streaming.** Search a title, an actor, or what it's about ("bank heist", "nurse who killed patients"), or browse a category. True crime splits into subcategories like Love gone wrong, Heists & robberies, and Con artists & scams. Every poster shows the services streaming it, with a green ring on the ones you have. Tap a poster for every way to watch it and the cast. Tap an actor for everything they're in.
2. **Keeps your list.** Every poster has four one-tap buttons: ✓ Seen it, Gotta watch, Maybe, ✕ Pass. Gotta watch and Maybe are the two bookmarks (one or the other). Tap one and the poster leaves the Find screen and everything moves up (Undo puts it back); categories top themselves up as you clear them. My list shows Bookmarked, Seen and Passed. On the detail screen you rate what you've seen from -10 (worst thing ever) to +10 (perfection), 0 in the middle, with quick reasons that fit the kind of show (what stood out above 0, what didn't work below). Old Loved it / Liked it / Not for me ratings carry over as about +8 / +5 / -5 until you slide them. My list › Seen shows your rating under each poster.

It doesn't log in to any streaming service.

**Service logos** under the search bar filter by where it streams: tap Netflix for Netflix only, tap Max too for either, tap All to clear. **Sort & filter** (the icon in the search bar) starts on Top rated, from the past year, on Netflix, Prime Video, HBO Max, Hulu, Disney+, Apple TV, Peacock and Paramount+ (Reset goes back to that). For shows, "past year" means it aired an episode in the past year, so long-runners like Dateline and 48 Hours count. Searching a name always finds it: release date and rating only narrow categories and topics. It sorts by Popular now, Top rated, Newest or Oldest, and filters by where it streams (anywhere, your services, or specific ones), minimum rating, and release date. It applies to categories (as TMDB queries) and search; More like this keeps its best-match order but honors the filters. A toggle switches between All, Movies, Shows and Limited series (TMDB's own Miniseries label). **More like this** on any title finds others about the same things: it weighs the tags TMDB has for the story (rare, central ones like "nurse" + "serial killer" count most; settings, moods and production tags count little), requires at least two shared story tags and a shared genre, keeps true stories with true stories, and shows the shared tags under each poster. TMDB's own "similar" list was too loose to use (it put The Devil Wears Prada next to The Good Nurse). **Have you seen?** (the first category) starts with new seasons of shows you've seen: ✓ means you've watched the new season, ✕ skips it, and either way the show stays on your Seen list (shows you rated below 0, and talk or news shows, are left out). When you mark a show seen and its newest season came out in the last six months, the app asks whether you've seen that season too, and remembers how far you got. Shows marked seen before this count as caught up on everything older than six months. Under that, picks built from your ratings: it runs the same tag matching against each title you rated, so something close to a +9 ranks high, a +2 pulls a little, and anything close to what you rated below 0 gets pushed down (a genre you only rated low gets pushed back a bit too). Each poster says which of your ratings it came from, e.g. "Like MINDHUNTER (+9)".

**Open it:** https://kriskoivisto.github.io/PT-App/ (or [try it with sample data](https://kriskoivisto.github.io/PT-App/?demo))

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

`npm start` serves it at http://localhost:3000. `npm test` runs the tests against a fake TMDB. Pushing to the branch runs the tests and publishes `public/` to GitHub Pages.

Streaming availability data comes from JustWatch via TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

## The iPhone + iPad app (Dec 6, 2026)

`whattowatch-ios/` is a small app shell (Capacitor, same pattern as Pain Killer) that opens the live site full screen, so What to Watch can sit on the phone and iPad as a real app instead of a home screen bookmark. It is an iPhone + iPad app with all four iPad orientations. Site updates show up in the app by themselves; the shell only needs a new build when the shell itself changes, or every 90 days when TestFlight builds expire.

- **iPad check** (`.github/workflows/ipad-check.yml`): builds the shell on a rented Mac, fails unless it is a real iPhone + iPad app, opens it on an iPad simulator and saves a screenshot. No Apple account needed.
- **TestFlight** (`.github/workflows/whattowatch-ios.yml`): builds and uploads to Apple. Needs the three Apple keys as repository secrets (`ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY`) and an App Store Connect app record for `com.kriskoivisto.whattowatch`.
- In a resized iPad window the shell tells the page how far the window buttons reach (`--wc-l`), and the header and the sheet close button move clear of them.
- TMDB sign-in and IMDb links open in Safari; the app picks the sign-in up when you come back.
