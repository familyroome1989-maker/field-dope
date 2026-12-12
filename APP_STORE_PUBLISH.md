# Publish Field DOPE on the App Store from Windows

The iPhone app is the same Field DOPE card as the website. A cloud Mac builds it. You do not need a Mac on your desk.

Bundle ID: `com.fielddope.app`

Team ID: `LTNRKA8D72`. It is already set as `DEVELOPMENT_TEAM` in the Xcode project, in the export options, and in both cloud Mac workflows.

You need an Apple Developer Program membership. Apple can open these public pages without a Cursor sign-in:

- https://familyroome1989-maker.github.io/field-dope/privacy.html
- https://familyroome1989-maker.github.io/field-dope/support.html

They are published by `.github/workflows/pages.yml` on every push to `main`. In the GitHub repo, set Settings, then Pages, then Build and deployment, to GitHub Actions once. After the first green Pages run, those two addresses stay up.

## 1. Register the app at Apple

1. Open [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) and add an App ID with the bundle ID `com.fielddope.app`. Enable no extra capabilities.
2. Open [App Store Connect](https://appstoreconnect.apple.com/apps) and create a new iOS app. Name it Field DOPE. Use the bundle ID from the step above. SKU can be `field-dope`.
3. On the app’s App Information page, set the privacy policy URL and the support URL to the two links above.
4. In App Privacy, say the app does not track. If you turn on live weather, declare coarse location used for app functionality and sent to the weather service. The card, safe, and notes stay on the device.

## 2. Create an App Store Connect API key

1. In App Store Connect, open Users and Access, then Integrations, then App Store Connect API.
2. Generate a key with the Admin role so the first cloud build can create the distribution certificate. Download the `.p8` file once and store it somewhere safe. Note the Key ID and the Issuer ID.

That key is what the cloud Mac uses to sign and upload. You do not export a signing certificate from a Mac, and you never open Xcode.

## 3. Build with Codemagic

1. Sign in at [codemagic.io](https://codemagic.io) and add this Git repository. Codemagic reads `codemagic.yaml`.
2. Open the Field DOPE iOS workflow. Under Distribution, connect the App Store Connect API key from step 2 and turn on automatic code signing for `com.fielddope.app`.
3. Start the workflow. It runs `npm ci`, `npm run build`, `npx cap sync ios`, signs the archive, and uploads the IPA to TestFlight.

## 4. Or build with GitHub Actions

1. Push this repo to GitHub.
2. In the repository settings, add these Actions secrets. Keep the `.p8` file and these three values out of the repo:
   - `APP_STORE_CONNECT_KEY_ID` — the Key ID
   - `APP_STORE_CONNECT_ISSUER_ID` — the Issuer ID
   - `APP_STORE_CONNECT_API_KEY` — the full contents of the `.p8` file

The Team ID is already `LTNRKA8D72` in the workflow. Do not put the API key in the repository. No other secret is required.
3. On GitHub, open Actions, choose iOS App Store, and run the workflow. GitHub's Mac runner signs with `xcodebuild -allowProvisioningUpdates` and the API key, then `xcrun altool` uploads the IPA to TestFlight.

The first upload can take a few minutes to appear. Automatic signing creates the distribution certificate and the App Store profile from the API key. The Apple ID that owns the team must have already agreed to the latest license at [developer.apple.com/account](https://developer.apple.com/account).

## 5. TestFlight, then public review

1. In App Store Connect, open TestFlight. When the build finishes processing, add yourself as an internal tester and install it from the TestFlight app on an iPhone.
2. Check a known load, live weather, the pocket-card share sheet, and Hunting versus At the Range.
3. Fill in the version page: screenshots, description, age rating, and the review contact. Answer the export question as using no custom encryption. The app already sets that flag.
4. Submit for review. After approval, release the version. The public App Store listing uses the same bundle ID.

Later updates are the same cloud build. Raise the build number if Apple rejects a duplicate upload. Codemagic and the export options can manage the build number on the archive.
