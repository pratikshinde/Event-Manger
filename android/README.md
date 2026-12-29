# Venue Designer for Android (test build)

The app is the website shown full screen. The website and the video processing run on your PC, so the phone must be
on the same Wi-Fi and the PC must be on.

**Only on a network you trust.** The connection is plain http: passwords and videos are not encrypted on the way.

## Test it

1. On the PC, build the website once: `npm install` and `npm run build` in `poc/viewer`.
2. On the PC: `cd server`, then `.\start-for-phone.ps1`. It prints the address and an invite code. If Windows asks
   whether Node.js may accept connections, allow it for private networks.
3. Copy `app/build/outputs/apk/debug/app-debug.apk` to the phone (USB cable or your own cloud drive), open it, and
   allow installing from that source when Android asks.
4. Open **Venue Designer** and type the address from step 2.
5. Tap **Projects**, create a company account with the invite code, then **New design** and **Upload video**.
   Uploading needs the sign-in.

The back button offers to close the app or change the PC address.

## Build the APK

Open this folder in Android Studio and choose **Build > Build APK(s)**. There is no Gradle wrapper in the folder; it
was built with Gradle 9.3.1, Android Gradle Plugin 8.12.0 and SDK 36.

## Not done

- Not yet tried on a real phone.
- "Save design" and "Save video" do not download anything inside the app. Save to **Projects** instead.
- A debug build for testing, not signed for the Play Store.
- The website's screens were made for a laptop; only the main ones have been adjusted for a phone.
