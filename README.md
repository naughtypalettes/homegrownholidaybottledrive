# Homegrown Holiday Bottle Drive

The public bottle drive page for Homegrown Arts & Media Collective, plus the donor sign-up app behind it. Every refund funds mental health supports for independent artists in Alberta.

It's a standalone static site: plain HTML, CSS and JS with no build step. A Google Sheet stores the sign-ups, and a small Apps Script attached to that Sheet sends the emails from Gmail.

| File | What it is |
| --- | --- |
| `index.html` | The landing page and booking form, built from the approved mockup. |
| `my-pickup.html` | My pickup: donors look up their sign-up with code + email to skip a week, edit details, change email preferences or stop pickups. |
| `team.html` | Pickup team page, behind a sign-in: each Thursday's route, mark Collected / Bags not out, all sign-ups, CSV export. Not linked from the public pages. |
| `css/hg.css` | The mockup's styles and animations (unchanged), plus additions for the form, the confirmation screen and My pickup. |
| `js/config.js` | The Apps Script URL and the header/footer links. You only edit this once. |
| `js/site.js` | Shared code: loads the Settings, fills placeholders, works out pickup dates, motion toggle, Share button. |
| `js/book.js` / `js/my-pickup.js` / `js/team.js` | The booking form, My pickup and the pickup team page. |
| `apps-script/` | The backend that lives inside the Google Sheet. |
| `CLAUDE.md` | The original build brief. |

## Preview

Open `index.html` in a browser. While `appsScriptUrl` in `js/config.js` is blank, the site runs in **preview mode**: the form shows a sample confirmation and My pickup shows sample data. Nothing is saved and no email is sent, and both screens say so.

## Going live (about 20 minutes)

1. **Create the Sheet.** Make a new Google Sheet in the Homegrown account that should own sign-ups and send the emails. Call it something like *Bottle Drive 2026*.
2. **Add the script.** In the Sheet, open **Extensions → Apps Script**. Replace `Code.gs` with `apps-script/Code.gs` from this repo. Then open **Project Settings**, tick *Show "appsscript.json"*, and replace that file with `apps-script/appsscript.json`. Save.
3. **Create the tabs.** Reload the Sheet. A **Bottle drive** menu appears. Choose **Set up tabs** and approve the permissions. This creates *Signups*, *Pickups*, *Newsletter*, *Settings* and *Team* (with you as the first team member).
4. **Fill in Settings.** At minimum, set `bags_out_time`, `cutoff_day`/`cutoff_time`, `contact_email` and `site_url`. Then use **Bottle drive → Send a test confirmation email to me** to check the email.
5. **Deploy.** In Apps Script, go to **Deploy → New deployment → Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**. Copy the web app URL.
6. **Connect the site.** Paste that URL into `appsScriptUrl` in `js/config.js`, and set the header and footer links there.
7. **Publish.** Upload the whole folder (`index.html`, `my-pickup.html`, `team.html`, `assets/`, `css/`, `js/`) to the web host, for example as `/bottle-drive/` on Homegrown's domain. All paths are relative, so any folder works. You don't need to upload `apps-script/`.

When you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version**. That keeps the same URL.

**Upgrading after the Dec 1 team feedback:** paste in the new `Code.gs`, run **Bottle drive → Set up tabs** once, then deploy a new version. Set up tabs adds the new Settings rows (`moved_dates`, `holiday_cutoff_day`, `monthly_dates`, `not_accepted`) and the `monthly_after` columns, fills in the confirmed values wherever a Settings row is still blank, and replaces the old placeholder zone list. It never overwrites a value you typed.

**Upgrading an existing Sheet to the team page:** paste in the new `Code.gs`, run **Bottle drive → Set up tabs** once (it adds the *Team* tab and the new `email_sent_at` column in *Pickups*, and touches nothing else), then deploy a new version as above.

## Updating placeholders (no code changes)

Everything shown on the page as `[BRACKETS]` is a row in the Sheet's **Settings** tab, and each row has a note saying what it does. The site picks up edits within about a minute.

- Leave a value **blank** and the page keeps showing the `[PLACEHOLDER]`.
- Enter a single **`-`** to hide a placeholder that turned out to need no extra text (for example `prep_rules` if there are no prep rules).
- `raised`, `households` and `businesses`: update these after each depot run. The 20-block progress bar fills from `raised` ÷ `goal`.
- `skip_dates`: Thursdays with no pickup at all. Pickup schedules and first-pickup dates adjust automatically.
- `moved_dates`: Thursdays moved to another day, as `original > new`. Set to `2026-12-24 > 2026-12-28, 2026-12-31 > 2027-01-04` (Christmas Eve and New Year's Eve move to the Monday after).
- `cutoff_day` / `cutoff_time` / `holiday_cutoff_day`: sign-ups close Tuesday at 6 pm for that Thursday. For a moved holiday pickup they close Monday at 6 pm in the week of the original Thursday (Mon Dec 21 for Dec 28, Mon Dec 28 for Jan 4).
- `end_date`: the last weekly pickup, Thu Jan 28, 2027.
- `monthly_dates`: pickup days after the drive for donors who ticked "Keep going after January, once a month" (column `monthly_after` in Signups). Blank until the team picks them. Once filled in, those days show on the team page and in those donors' My pickup.
- `partners`: one venue per line, `Name | logo URL | website`. The logo grid stays hidden until 3 venues are listed.
- `zones`: the Calgary "Area of the city" menu options (Downtown/Beltline, SW, SE, NW, NE). Red Deer is one area: Red Deer donors don't see the menu and are saved with zone `Red Deer`.

## How a sign-up works

1. The donor fills in the form. It checks every required field and both consents, and won't submit until the pickup-emails consent is ticked.
2. The script checks everything again and creates a code like `HG-7KQ4`. Codes never use the look-alike characters 0/O or 1/I/L.
3. A row is added to **Signups** with status `registered`. Each consent is stored in its own column with its own timestamp, and newsletter opt-ins are also added to the **Newsletter** tab.
4. The confirmation email goes out (code, first Thursday, "bags out by [TIME], marked Homegrown"), and the status changes to `confirmed`.
5. The donor sees the confirmation screen, which links to My pickup.

**First pickup:** this is the first pickup day, from Thu Dec 10, 2026, that is still before its sign-up cutoff (Tuesday 6 pm, or Monday 6 pm for the two moved holiday weeks). After the cutoff for Thu Jan 28, 2027, the form says the drive has wrapped.

## Pickup team page (`team.html`)

Drivers and the core team use `team.html` (for example `https://…/bottle-drive/team.html`). It isn't linked from the public pages and is marked `noindex`.

**Who can sign in.** Anyone with an active row in the Sheet's **Team** tab (`email`, `name`, `role`, `active`). **Set up tabs** adds you as the first member. Roles:
- `driver`: sees the route and logs pickups.
- `team`: also sees **All sign-ups**, exports them, and can mark a Thursday as counted.

Set `active` to `no` to lock someone out straight away.

**Signing in.** Enter your email to get a 6-digit code by email. The code works for 10 minutes, and after 5 wrong tries you need a new one. A session lasts 6 hours from the last thing you did. The page gives the same answer whether or not an email is on the team, so nobody can use it to find out who is.

**Route.** Choose a Thursday (it opens on today's, or the most recent one within 3 days). Filter by city, area and "still to do / done / skipped". Each stop shows the address, name, expected bags, where they're left, the driver note and an *Open in Maps* link. On the day or later:
- **Collected** + bag count: logs a row in **Pickups** and sends the donor a **thank-you email** with their next Thursday.
- **Bags not out:** logs it and sends a **rebook email**. Weekly donors are told "we'll try again next Thursday". *Just once* donors are moved to the next Thursday automatically, and the email says so.
- **Change / Clear this stop** fixes a mistake. Each address gets at most one email per Thursday, so a correction never sends a second one.

The donor's status in **Signups** follows their latest pickup (`collected`, `bags_not_out`, `counted`), and My pickup shows it under "Past pickups".

**After the depot run**, a `team` member presses **Mark this Thursday counted**. Every collected stop that day becomes `counted` and no email goes out.

**CSV exports** (route or sign-ups) contain donor addresses. Delete them after the campaign, along with the Sheet data.

You can also still work directly in the Sheet. Rows you add to **Pickups** by hand show up on the page and in My pickup, but they don't send emails.

**Test the emails.** Use **Bottle drive → Send test thank-you and rebook emails to me**.

## Limits and clean-up

**After the campaign:** **Bottle drive → Delete personal data** blanks every name, email, address and driver note in Signups, except donors still on monthly pickups (run it again once they stop). It keeps codes, zones and bag counts for totals. Newsletter opt-ins are kept because those donors consented separately.

**Email limits:** Apps Script can send about 100 emails a day from a free Gmail account, or 1,500 a day from Google Workspace. Every sign-up, collected stop and missed stop sends one email, so a busy Thursday on a free account can hit the limit. If it does, the sign-up or pickup is still saved: a sign-up stays `registered` and the donor is told to keep their code, and the team page says the email didn't send. Use a Workspace account if the drive grows past about 80 stops a week.
