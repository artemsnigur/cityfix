# CityFix

An Android app for reporting problems in the street: a pothole, a broken lamp, a water
leak. Citizens send a photo and a location, the city works on the report, and both sides
see what happens next.

| | | |
|---|---|---|
| ![A citizen's list of reports](docs/images/my-incidents.jpg) | ![The form for a new report, with photo and map](docs/images/report-form.jpg) | ![Details of a report with its history and messages](docs/images/incident-detail.jpg) |
| A citizen's reports | A new report | Photos, history and messages |

Made with Kotlin, Jetpack Compose and Firebase, in English and Portuguese, by
[Musa Baba Akanya](https://github.com/Musababa123-code) (screens and navigation) and
[Artem Snigur](https://github.com/artemsnigur) (data, sync, notifications, relay), for the
Mobile Architectures course at ISEC, Coimbra.

## What it does

- **Works offline.** A report made without a connection is saved on the phone and sent,
  with its photos, when the connection is back.
- **Avoids duplicates.** If someone has already reported the same problem within 10 metres,
  the new photos are added to that report and both people follow it.
- **Follows each report** from open to closed, with a history of every step. A citizen can
  reopen it within five days if the problem is not solved.
- **Protects the author.** Visitors without an account see public reports only, without the
  author and with a location rounded to about 1 km.
- **Watches for bumps.** If the user agrees, the phone notices a strong jolt and offers to
  report the road.
- **Tells citizens when help is near**: they get a message when a city worker is within
  20 metres of their report.

![The city's list of all reports, in landscape](docs/images/operator-panel-landscape.jpg)

## Try it

You need Android Studio, or the Android SDK and JDK 17 or newer.

```bash
./gradlew installDebug
```

Without any setup the app runs in **demo mode**: everything works in memory, with sample
reports. The password of all accounts is `password`.

| Account | Role |
|---|---|
| `rui@example.com` | citizen with reports |
| `marta@example.com` | citizen waiting for approval |
| `ana@cm-coimbra.pt` | city worker |

<details>
<summary>Run it with your own Firebase project</summary>

1. Create a Firebase project with an Android app `com.example.cityfixmaas`, email and
   password sign-in, and Cloud Firestore.
2. Put its `google-services.json` in `app/`. The next build uses Firebase.
3. Publish the access rules: `firebase deploy --only firestore:rules`.
4. Deploy [server/relay/Code.gs](server/relay/Code.gs) as a Google Apps Script web app, set
   `PROJECT_ID` in it, and add its address to `local.properties` as `relayUrl=...`.

</details>

## How it is built

```mermaid
flowchart LR
    UI["Screens and ViewModels"] --> R["Repository interfaces"]
    R --> F["Firebase"]
    R --> M["Memory (demo mode)"]
    F --> DB[("Firestore")]
    W["Upload in the background"] --> DB
    W -- videos --> S["Relay (Apps Script)"]
    F -- "sign-in codes, push" --> S
```

**The relay** replaces Cloud Functions and Cloud Storage, which are not in Firebase's free
plan. It is a small Google Apps Script that sends notifications, emails the six-digit
sign-in code and stores videos.

**Access rules** in [firestore.rules](firestore.rules) decide on the server who may read and
change what: phone numbers and addresses are visible only to their owner and to the city,
and a report can only move forward one allowed step at a time.

More detail: [technical report](docs/TECHNICAL_REPORT.md).

## Tests

```bash
./gradlew testDebugUnitTest                      # form checks and report life cycle
cd firestore-tests && npm install && npm test    # access rules, in the Firestore emulator
```

The second command needs the [Firebase CLI](https://firebase.google.com/docs/cli) and Java 25,
which its current version requires.

## Known limits

- Reports are closed after five days by the phones of the people involved, because the free
  plan has no timer on the server.
- The sign-in code is checked by the app and the relay, but the access rules do not know
  about it.
- The stricter access rules were added after the course. They are tested in the emulator,
  not yet with the app on a live Firebase project.

## Licence

MIT, see [LICENSE](LICENSE).
