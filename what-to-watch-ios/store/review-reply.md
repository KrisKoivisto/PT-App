# App Review reply: Guideline 2.1, Information Needed (version 1.0)

Same text goes in two places: the reply in Resolution Center, and the Notes field under App Review Information.
The Notes field is filled by `asc.py store` (REVIEW_NOTES). The screen recording is attached to the reply by hand (a file can't go through the API).
No contact details, phone or email in this file. Those live only in App Store Connect.

1. **Screen recording.** Attached to this reply. Recorded on a physical iPhone running the latest iOS, starting at app launch. It shows: open the app, pick the streaming services, browse a category, open a title, rate a title, add one to Watch later, open Settings and the Your taste card, and tap Share. The app has no account registration, login or account deletion, no user-generated content, and no paid content.

2. **Purpose.** "What Should I Watch?" helps people who pay for several streaming services find something to watch tonight. The user ticks the services they have. The app shows only titles available on those services, flags titles that cost extra (rent or buy), and learns their taste from ratings they give. Audience: adults and teens who watch movies and TV. Problem: too many apps, no single place to see what is actually included in what you already pay for. Value: less scrolling, no surprise rentals.

3. **Access.** No sign-in, no account, no demo credentials needed. Open the app and it works. Everything the reviewer needs is on the first screens. Optional: a free Movie of the Night key can be pasted in Settings to turn on Leaving soon and Top lists. The app works fully without it.

4. **External services.**
   - TMDB (The Movie Database): titles, posters, plots, cast, genres, ratings, and streaming availability (availability data is from JustWatch, delivered through TMDB).
   - Movie of the Night (optional, only if the user pastes their own free key): Leaving soon dates, Top lists and direct links into streaming apps.
   - iCloud key-value storage (Apple): saves the user's own list, ratings and settings under their own Apple ID. No account to create.
   - Netlify (our web host): serves the Support page, Privacy page and the page a friend opens when someone shares a title.
   - Not used: advertising, analytics or tracking SDKs, sign-in or authentication services, payment services, AI services.

5. **Regions.** The app works in every region. Settings has a Country picker (default United States). Which streaming services carry a title differs by country, so results differ by country. The features and screens are the same everywhere. TMDB data covers most countries. Where Movie of the Night has no data for a country, the Leaving soon and Top lists features show nothing, and the rest of the app is unchanged.

6. **Third-party material.** Not a regulated industry. Posters, backdrops, cast photos, plots and streaming-service logos come from TMDB under its API terms. The app shows the required credit in Settings and in the App Store description: "This product uses the TMDB API but is not endorsed or certified by TMDB." and "Streaming availability data from JustWatch via TMDB." Content rights are declared as third-party in App Store Connect. The app plays no video and hosts no copyrighted media. It only lists titles and links out to the streaming apps.

7. **In-app purchases.** None. The app is free, with no IAP, no subscription, no ads.
