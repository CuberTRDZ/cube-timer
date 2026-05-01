# CubeTimer Online Setup

The app now supports shared username/password accounts with Firebase Auth and Firestore.

## Firebase setup

1. Create a Firebase project.
2. In Authentication, enable **Email/Password**.
3. Create a Firestore database.
4. Copy your web app config into `firebase-config.js`.
5. Publish the Firestore rules from `firestore.rules`.
6. Host the folder on GitHub Pages or Firebase Hosting.

Usernames are converted behind the scenes into app-only emails like `username@cubetimer.local`; users only see username + password.

## GitHub Pages

If you publish on GitHub Pages, add the GitHub Pages domain to Firebase Authentication authorized domains.

The leaderboard is stored in:

- `cubeTimerUsers/{uid}` for private profile and solve data
- `cubeTimerLeaderboard/{uid}` for public leaderboard records
